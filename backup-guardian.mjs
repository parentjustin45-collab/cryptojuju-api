/* Standalone backup job; never runs inside research API. No DB restore/write to production. */
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,stat,open} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {authorize,uploadSmall,hash,json,BUCKET_ID} from './backup-b2.mjs';
const exec=promisify(execFile),need=(v,m)=>{if(!v)throw Error(m)};
const PART=16*1048576,MAX=8*1024**3;

// Retry only a numbered, immutable part. Never restart or duplicate a finished archive.
export async function uploadVerifiedPart(s,fileId,partNumber,body,{sleep=ms=>new Promise(r=>setTimeout(r,ms)),random=Math.random,diagnostic=x=>console.log('CJ_BACKUP_PART '+JSON.stringify(x))}={}){
 const sha1=hash('sha1',body),maxAttempts=6;
 let u;
 for(let attempt=1;attempt<=maxAttempts;attempt++){
  let stage='GET_URL';
  try{
   if(!u)u=await s.api('b2_get_upload_part_url',{fileId});
   stage='UPLOAD';
   const r=await json(s.fetchImpl,u.uploadUrl,{method:'POST',headers:{Authorization:u.authorizationToken,'Content-Length':String(body.length),'X-Bz-Part-Number':String(partNumber),'X-Bz-Content-Sha1':sha1},body});
   need(r.fileId===fileId&&r.partNumber===partNumber&&r.contentLength===body.length&&r.contentSha1===sha1,'BACKUP_PART_RECEIPT');
   return sha1;
  }catch(e){
   const match=/^B2_HTTP_(\d{3})$/.exec(e?.message??'');
   const status=match?Number(match[1]):null;
   const code=status!==null?'HTTP_'+status:e?.message==='BACKUP_PART_RECEIPT'?'RECEIPT_MISMATCH':e?.message==='B2_UNTRUSTED_URL'?'UNTRUSTED_URL':e?.name==='TimeoutError'||e?.name==='AbortError'?'TIMEOUT':e instanceof TypeError?'NETWORK':'UNKNOWN';
   const retryable=[408,429,500,502,503,504].includes(status)||(stage==='UPLOAD'&&status===401)||code==='TIMEOUT'||code==='NETWORK';
   const retryAfter=Number.isFinite(e?.retryAfterMs)?e.retryAfterMs:0;
   const retry=retryable&&attempt<maxAttempts&&retryAfter<=60000;
   const delay=retry?Math.max(retryAfter,1000*2**(attempt-1)+Math.floor(random()*500)):0;
   diagnostic({partNumber,attempt,stage,code,retry,delayMs:delay});
   if(!retry)throw Error('BACKUP_PART_'+code);
   // 429 upload throttling can reuse the target; other retryable failures refresh it.
   if(!(stage==='UPLOAD'&&status===429))u=undefined;
   await sleep(delay);
  }
 }
 throw Error('BACKUP_PART_FAILED');
}

async function fingerprint(path){const h=createHash('sha256');for await(const b of createReadStream(path))h.update(b);return h.digest('hex');}
export async function uploadArchive(s,path,name){
 const size=(await stat(path)).size;need(size>0&&size<=MAX,'BACKUP_SIZE_LIMIT');
 const sha256=await fingerprint(path);
 if(size<=PART){const f=await open(path,'r');try{const r=await uploadSmall(s,name,await f.readFile());need(r.sha256===sha256&&r.encryption==='SSE-B2','BACKUP_SMALL_RECEIPT');return {...r,parts:1};}finally{await f.close();}}
 need(Number.isSafeInteger(s.minimumPartSize)&&s.minimumPartSize<=PART,'BACKUP_PART_SIZE');
 const started=await s.api('b2_start_large_file',{bucketId:BUCKET_ID,fileName:name,contentType:'application/octet-stream',fileInfo:{sha256},serverSideEncryption:{mode:'SSE-B2',algorithm:'AES256'}});
 need(started.bucketId===BUCKET_ID&&started.fileName===name&&typeof started.fileId==='string'&&started.serverSideEncryption?.mode==='SSE-B2','BACKUP_START_RECEIPT');
 const fileId=started.fileId;let finished=false,f;
 try{
  f=await open(path,'r');const partSha1Array=[],check=createHash('sha256');let offset=0;
  while(offset<size){
   const n=Math.min(PART,size-offset),buf=Buffer.allocUnsafe(n);
   let p=0;while(p<n){const r=await f.read(buf,p,n-p,offset+p);need(r.bytesRead>0,'BACKUP_READ_TRUNCATED');p+=r.bytesRead;}
   const sha1=await uploadVerifiedPart(s,fileId,partSha1Array.length+1,buf);
   partSha1Array.push(sha1);check.update(buf);offset+=n;
  }
  need(check.digest('hex')===sha256,'BACKUP_LOCAL_SHA_CHANGED');
  const end=await s.api('b2_finish_large_file',{fileId,partSha1Array});
  need(end.fileId===fileId&&end.bucketId===BUCKET_ID&&end.fileName===name&&end.contentLength===size&&end.fileInfo?.sha256===sha256&&end.serverSideEncryption?.mode==='SSE-B2','BACKUP_FINISH_RECEIPT');
  finished=true;return {name,bytes:size,sha256,fileId,parts:partSha1Array.length,encryption:'SSE-B2',retention:end.fileRetention?.value?.mode??null};
 }finally{if(f)await f.close();if(!finished)try{await s.api('b2_cancel_large_file',{fileId});}catch{/* no destructive call on completed object */}}
}
export async function createDump(path,env=process.env){
 need(typeof env.DATABASE_URL==='string'&&/^postgres(ql)?:\/\//.test(env.DATABASE_URL),'BACKUP_DB_CONFIG');
 // Explicit libpq fields: a URI in PGDATABASE is not reliably expanded.
 // Credentials are inherited only by the child, never passed in arguments.
 let u;try{u=new URL(env.DATABASE_URL);}catch{throw Error('BACKUP_DB_URL');}
 need(u.hostname&&u.username&&u.password&&u.pathname.length>1&&!u.hash,'BACKUP_DB_URL');
 need([...u.searchParams.keys()].every(k=>k==='sslmode'),'BACKUP_DB_OPTIONS');
 const ssl=u.searchParams.get('sslmode')??'prefer';
 need(['disable','allow','prefer','require','verify-ca','verify-full'].includes(ssl),'BACKUP_DB_SSLMODE');
 const childEnv={PATH:env.PATH,HOME:env.HOME,LANG:'C',PGHOST:u.hostname,PGPORT:u.port||'5432',PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGDATABASE:decodeURIComponent(u.pathname.slice(1)),PGSSLMODE:ssl,PGCONNECT_TIMEOUT:'15',PGAPPNAME:'cj_backup_guardian',PGOPTIONS:'-c default_transaction_read_only=on'};
 const run=async(bin,args,timeout)=>{try{return await exec(bin,args,{env:childEnv,timeout,maxBuffer:4*1048576});}catch{throw Error('BACKUP_'+bin.toUpperCase()+'_FAILED');}};
 const ver=await run('pg_dump',['--version'],10000);
 need(/PostgreSQL\) 18\./.test(ver.stdout),'BACKUP_PG18_REQUIRED');
 const stamp=new Date().toISOString();
 await run('pg_dump',['--format=custom','--compress=1','--no-password','--lock-wait-timeout=10s','--file='+path],45*60*1000);
 const toc=await run('pg_restore',['--list',path],60000);
 need(toc.stdout.includes('TABLE DATA'),'BACKUP_TOC_EMPTY');
 return {snapshotStartedUtc:stamp,pgMajor:18,archiveListVerified:true};
}
export async function uploadStream(s,stream,name,completed){
 need(Number.isSafeInteger(s.minimumPartSize)&&s.minimumPartSize<=PART,'BACKUP_PART_SIZE');
 let fileId,finished=false;
 async function startLarge(){
 const started=await s.api('b2_start_large_file',{bucketId:BUCKET_ID,fileName:name,contentType:'application/octet-stream',serverSideEncryption:{mode:'SSE-B2',algorithm:'AES256'}});
 fileId=started.fileId;
  need(started.bucketId===BUCKET_ID&&started.fileName===name&&typeof fileId==='string'&&started.serverSideEncryption?.mode==='SSE-B2','BACKUP_START_RECEIPT');
 }
 try{
  const hashes=[],digest=createHash('sha256');let size=0,used=0,buf=Buffer.allocUnsafe(PART);
  async function send(body){
   const sha1=await uploadVerifiedPart(s,fileId,hashes.length+1,body);
   hashes.push(sha1);
  }
  for await(const chunk of stream){
   size+=chunk.length;need(size<=MAX,'BACKUP_SIZE_LIMIT');digest.update(chunk);
   for(let offset=0;offset<chunk.length;){
    if(used===PART){if(!fileId)await startLarge();await send(buf);used=0;}
    const n=Math.min(PART-used,chunk.length-offset);chunk.copy(buf,used,offset,offset+n);used+=n;offset+=n;
   }
  }
  await completed;need(size>0,'BACKUP_EMPTY');
  const sha256=digest.digest('hex');
  if(!fileId){const r=await uploadSmall(s,name,buf.subarray(0,used));need(r.sha256===sha256&&r.encryption==='SSE-B2','BACKUP_SMALL_RECEIPT');return {...r,parts:1};}
  if(used)await send(buf.subarray(0,used));
  const end=await s.api('b2_finish_large_file',{fileId,partSha1Array:hashes});
  need(end.fileId===fileId&&end.bucketId===BUCKET_ID&&end.fileName===name&&end.contentLength===size&&end.serverSideEncryption?.mode==='SSE-B2','BACKUP_FINISH_RECEIPT');
  finished=true;return {name,bytes:size,sha256,fileId,parts:hashes.length,encryption:'SSE-B2',retention:end.fileRetention?.value?.mode??null};
 }finally{if(!finished&&typeof fileId==='string')try{await s.api('b2_cancel_large_file',{fileId});}catch{}}
}
export async function runBackup(env=process.env){
 need(env.CJ_BACKUP_FULL_ENABLED==='1'&&env.CJ_BACKUP_RETENTION_CONFIRMED==='1','BACKUP_NOT_APPROVED');
 const s=await authorize(env);
 need(typeof env.DATABASE_URL==='string'&&/^postgres(ql)?:\/\//.test(env.DATABASE_URL),'BACKUP_DB_CONFIG');
 // Explicit libpq fields: a URI in PGDATABASE is not reliably expanded.
 // Credentials are inherited only by the child, never passed in arguments.
 let u;try{u=new URL(env.DATABASE_URL);}catch{throw Error('BACKUP_DB_URL');}
 need(u.hostname&&u.username&&u.password&&u.pathname.length>1&&!u.hash,'BACKUP_DB_URL');
 need([...u.searchParams.keys()].every(k=>k==='sslmode'),'BACKUP_DB_OPTIONS');
 const ssl=u.searchParams.get('sslmode')??'prefer';
 need(['disable','allow','prefer','require','verify-ca','verify-full'].includes(ssl),'BACKUP_DB_SSLMODE');
 const childEnv={PATH:env.PATH,HOME:env.HOME,LANG:'C',PGHOST:u.hostname,PGPORT:u.port||'5432',PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGDATABASE:decodeURIComponent(u.pathname.slice(1)),PGSSLMODE:ssl,PGCONNECT_TIMEOUT:'15',PGAPPNAME:'cj_backup_guardian',PGOPTIONS:'-c default_transaction_read_only=on'};
 const run=async(bin,args,timeout)=>{try{return await exec(bin,args,{env:childEnv,timeout,maxBuffer:4*1048576});}catch{throw Error('BACKUP_'+bin.toUpperCase()+'_FAILED');}};
 const ver=await run('pg_dump',['--version'],10000);
 need(/PostgreSQL\) 18\./.test(ver.stdout),'BACKUP_PG18_REQUIRED');
 const stamp=new Date().toISOString();
 const name='cryptojuju/postgresql/'+stamp.slice(0,10)+'/'+randomUUID()+'.dump';
 const child=spawn('pg_dump',['--format=custom','--compress=1','--no-password','--lock-wait-timeout=10s'],{env:childEnv,stdio:['ignore','pipe','ignore']});
 const completed=new Promise((resolve,reject)=>{child.once('error',()=>reject(Error('BACKUP_PG_DUMP_FAILED')));child.once('close',code=>code===0?resolve():reject(Error('BACKUP_PG_DUMP_FAILED')));});
 completed.catch(()=>{});
 const timer=setTimeout(()=>child.kill('SIGKILL'),45*60*1000);
 try{
  const receipt=await uploadStream(s,child.stdout,name,completed);
  const manifest={protocol:'CJ_BACKUP_GUARDIAN_V2',snapshotStartedUtc:stamp,pgMajor:18,archive:receipt,completedUtc:new Date().toISOString(),archiveListVerified:false,restoreVerified:false,scope:'entire configured PostgreSQL database, not cluster globals or Render secrets',clientSideEncrypted:false};
  await uploadSmall(s,name+'.manifest.json',Buffer.from(JSON.stringify(manifest)),'application/json');
  return {status:'BACKUP_UPLOAD_VERIFIED',bytes:receipt.bytes,sha256:receipt.sha256,object:name,parts:receipt.parts,archiveListVerified:false,restoreVerified:false};
 }finally{clearTimeout(timer);if(child.exitCode===null)child.kill('SIGKILL');await completed.catch(()=>{});}
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
 try{console.log('CJ_BACKUP_FULL '+JSON.stringify(await runBackup()));}
 catch(e){console.error('CJ_BACKUP_FULL '+JSON.stringify({status:'BLOCKED',code:/^(BACKUP|B2)_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'BACKUP_FAILED'}));process.exitCode=1;}
}

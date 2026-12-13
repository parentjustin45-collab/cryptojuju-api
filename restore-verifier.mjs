import {createHash} from 'node:crypto';
import {createWriteStream,statfsSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {execFileSync} from 'node:child_process';
const object='cryptojuju/postgresql/2026-12-13/a1fc2415-9d1b-4da7-a38e-d335f4096fa0.dump';
const expected='94c7301287d70b01e1e3181b65bb488829d68ca7fece85a1c890b156e6278fc4';
const size=2235590160;
function need(x){if(!x)throw Error('verification failed');}
async function main(){
 const disk=statfsSync('/restore');need(disk.bavail*disk.bsize>=12*1024**3);console.log('PASS disk preflight');
 const id=process.env.B2_RESTORE_KEY_ID,key=process.env.B2_RESTORE_APPLICATION_KEY;
 need(id&&key);
 const auth=await fetch('https://api.backblazeb2.com/b2api/v4/b2_authorize_account',{headers:{Authorization:'Basic '+Buffer.from(id+':'+key).toString('base64')},redirect:'error'});
 need(auth.ok);const a=await auth.json(),s=a.apiInfo.storageApi;
 need(s.capabilities.includes('readFiles')&&!s.capabilities.some(x=>/^(write|delete|bypass)/.test(x)));
 const url=new URL(s.downloadUrl);need(url.protocol==='https:'&&url.hostname.endsWith('.backblazeb2.com'));
 const r=await fetch(url.origin+'/file/cryptojuju-charts-backup/'+object,{headers:{Authorization:a.authorizationToken},redirect:'error',signal:AbortSignal.timeout(1800000)});
 need(r.ok&&r.body);
 const h=createHash('sha256');let n=0;
 await pipeline(r.body,new Transform({transform(c,e,cb){n+=c.length;if(n>size)return cb(Error('size'));h.update(c);cb(null,c);}}),createWriteStream('/restore/archive.dump',{flags:'wx',mode:0o600}));
 need(n===size&&h.digest('hex')===expected);console.log('PASS archive size and SHA256');
 const env={PATH:process.env.PATH,HOME:'/restore',PGHOST:'/restore/socket',PGUSER:'postgres',PGDATABASE:'restore_check'};
 const run=(bin,args)=>execFileSync(bin,args,{env,timeout:3600000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']}).toString();
 const toc=run('pg_restore',['--list','/restore/archive.dump']);need(toc.includes('TABLE DATA'));console.log('PASS archive TOC');
 run('createdb',['--maintenance-db=postgres','restore_check']);run('pg_restore',['--exit-on-error','--no-owner','--no-privileges','--dbname=restore_check','/restore/archive.dump']);
 console.log('PASS full isolated restore');
 const tables=run('psql',['-X','-v','ON_ERROR_STOP=1','-At','-c',"SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')"]);need(Number(tables)>0);console.log('RESTORED_TABLES '+tables.trim());
 const counts=run('psql',['-X','-v','ON_ERROR_STOP=1','-At','-c',"SELECT format('SELECT %L, count(*) FROM %I.%I;', schemaname||'.'||tablename,schemaname,tablename) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')"]);
 for(const sql of counts.trim().split('\n'))if(sql)console.log('TABLE_COUNT '+run('psql',['-X','-v','ON_ERROR_STOP=1','-At','-c',sql]).trim());
}
main().catch(()=>{console.error('RESTORE_VERIFICATION_FAILED');process.exitCode=1;});

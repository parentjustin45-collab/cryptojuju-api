import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {uploadArchive,runBackup} from './backup-guardian.mjs';
import {BUCKET_ID,hash} from './backup-b2.mjs';
test('full dump cannot start without explicit enablement and retention confirmation',async()=>{await assert.rejects(runBackup({}),/BACKUP_NOT_APPROVED/);});
test('multipart verifies every part and complete archive receipt',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cj-test-')),p=join(dir,'synthetic.dump'),data=Buffer.alloc(17*1048576,7),name='cryptojuju/postgresql/test.dump',parts=[];
 let start,finished=false,cancelled=false;
 const session={minimumPartSize:5000000,bucketId:BUCKET_ID,api:async(op,b)=>{
  if(op==='b2_start_large_file'){start=b;assert.equal(b.fileInfo.sha256,hash('sha256',data));return {bucketId:BUCKET_ID,fileName:name,fileId:'synthetic',serverSideEncryption:{mode:'SSE-B2'}};}
  if(op==='b2_get_upload_part_url')return {uploadUrl:'https://pod-001.backblazeb2.com/upload',authorizationToken:'test-token'};
  if(op==='b2_finish_large_file'){assert.deepEqual(b.partSha1Array,parts.map(x=>x.sha1));finished=true;return {fileId:'synthetic',bucketId:BUCKET_ID,fileName:name,contentLength:data.length,fileInfo:start.fileInfo,serverSideEncryption:{mode:'SSE-B2'}};}
  if(op==='b2_cancel_large_file'){cancelled=true;return {};}throw Error('unexpected operation');
 },fetchImpl:async(url,opts)=>{const sha1=hash('sha1',opts.body),partNumber=Number(opts.headers['X-Bz-Part-Number']);assert.equal(sha1,opts.headers['X-Bz-Content-Sha1']);parts.push({sha1,partNumber});return {ok:true,json:async()=>({fileId:'synthetic',partNumber,contentLength:opts.body.length,contentSha1:sha1})};}};
 try{await writeFile(p,data);const r=await uploadArchive(session,p,name);assert.equal(r.sha256,hash('sha256',data));assert.equal(r.parts,2);assert.ok(finished&&!cancelled);assert.equal(r.encryption,'SSE-B2');}
 finally{await rm(dir,{recursive:true,force:true});}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {uploadArchive,uploadStream,uploadVerifiedPart,runBackup} from './backup-guardian.mjs';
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

import {Readable} from 'node:stream';
function partFixture(statuses){
 const calls=[],delays=[],diagnostics=[];let i=0,urls=0;
 const session={api:async(op)=>{assert.equal(op,'b2_get_upload_part_url');urls++;return {uploadUrl:'https://pod-001.backblazeb2.com/upload',authorizationToken:'secret-fixture'};},
 fetchImpl:async(url,o)=>{calls.push({part:o.headers['X-Bz-Part-Number'],sha:o.headers['X-Bz-Content-Sha1']});const status=statuses[i++]??200;if(status!==200)return {ok:false,status,headers:{get:()=>status===429?'3':null}};return {ok:true,json:async()=>({fileId:'f',partNumber:2,contentLength:o.body.length,contentSha1:hash('sha1',o.body)})};}};
 return {session,calls,delays,diagnostics,get urls(){return urls;},options:{sleep:async n=>delays.push(n),random:()=>0,diagnostic:x=>diagnostics.push(x)}};
}
test('transient 503 and 429 recover same numbered part with backoff',async()=>{
 const m=partFixture([503,429,200]),body=Buffer.from('synthetic');assert.equal(await uploadVerifiedPart(m.session,'f',2,body,m.options),hash('sha1',body));assert.deepEqual(m.delays,[1000,3000]);assert.equal(m.urls,2);assert.ok(m.calls.every(c=>c.part==='2'&&c.sha===hash('sha1',body)));assert.ok(!JSON.stringify(m.diagnostics).includes('secret-fixture'));
});
test('permanent HTTP errors stop immediately',async()=>{const m=partFixture([403]);await assert.rejects(uploadVerifiedPart(m.session,'f',2,Buffer.from('x'),m.options),/BACKUP_PART_HTTP_403/);assert.equal(m.calls.length,1);assert.equal(m.delays.length,0);});
test('retry exhaustion is bounded and diagnostic preserves status',async()=>{const m=partFixture(Array(6).fill(503));await assert.rejects(uploadVerifiedPart(m.session,'f',2,Buffer.from('x'),m.options),/BACKUP_PART_HTTP_503/);assert.equal(m.calls.length,6);assert.deepEqual(m.delays,[1000,2000,4000,8000,16000]);assert.equal(m.diagnostics.at(-1).retry,false);});
test('invalid receipt fails closed without retry',async()=>{const m=partFixture([200]);await assert.rejects(uploadVerifiedPart(m.session,'f',3,Buffer.from('x'),m.options),/BACKUP_PART_RECEIPT_MISMATCH/);assert.equal(m.calls.length,1);});
test('streamed archive verifies ordered parts, byte count and digest without temp file',async()=>{
 const data=Buffer.alloc(17*1048576,11),name='cryptojuju/postgresql/stream-test.dump',parts=[];let completed=false,cancelled=false;
 const s={minimumPartSize:5000000,api:async(op,b)=>{
 if(op==='b2_start_large_file')return {bucketId:BUCKET_ID,fileName:name,fileId:'f',serverSideEncryption:{mode:'SSE-B2'}};
 if(op==='b2_get_upload_part_url')return {uploadUrl:'https://pod-001.backblazeb2.com/upload',authorizationToken:'test'};
 if(op==='b2_finish_large_file'){assert.ok(completed);assert.deepEqual(b.partSha1Array,parts);return {fileId:'f',bucketId:BUCKET_ID,fileName:name,contentLength:data.length,serverSideEncryption:{mode:'SSE-B2'}};}
 if(op==='b2_cancel_large_file'){cancelled=true;return {};}throw Error('unexpected');
 },fetchImpl:async(url,o)=>{const sha1=hash('sha1',o.body);parts.push(sha1);return {ok:true,json:async()=>({fileId:'f',partNumber:Number(o.headers['X-Bz-Part-Number']),contentLength:o.body.length,contentSha1:sha1})};}};
 const stream=Readable.from([data.subarray(0,123),data.subarray(123)]);const done=new Promise(resolve=>stream.once('end',()=>{completed=true;resolve();}));
 const r=await uploadStream(s,stream,name,done);assert.equal(r.bytes,data.length);assert.equal(r.sha256,hash('sha256',data));assert.equal(r.parts,2);assert.equal(cancelled,false);
});

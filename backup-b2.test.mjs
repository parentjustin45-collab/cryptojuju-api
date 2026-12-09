import test from 'node:test';
import assert from 'node:assert/strict';
import {authorize,runProbe,BUCKET,BUCKET_ID,ENDPOINT,hash} from './backup-b2.mjs';
const env={B2_KEY_ID:'dummy-id',B2_APPLICATION_KEY:'dummy-secret',B2_BUCKET_NAME:BUCKET,B2_ENDPOINT:ENDPOINT};
function mock({bucket=BUCKET_ID,capabilities=['writeFiles'],corrupt=false,uploadUrl='https://pod-000-1007-13.backblaze.com/b2api/v4/b2_upload_file/test'}={}){
 let uploads=0;
 const fetchImpl=async(url,opts)=>{
  assert.equal(opts.redirect,'error');
  const response=x=>({ok:true,json:async()=>x});
  if(url.includes('b2_authorize_account')){
   assert.equal(opts.headers.Authorization,'Basic '+Buffer.from('dummy-id:dummy-secret').toString('base64'));
   return response({authorizationToken:'token',apiInfo:{storageApi:{apiUrl:'https://api001.backblazeb2.com',s3ApiUrl:ENDPOINT,allowed:{buckets:[{id:bucket,name:BUCKET}],capabilities,namePrefix:null}}}});
  }
  if(url.includes('b2_get_upload_url'))return response({uploadUrl,authorizationToken:'upload-token'});
  uploads++;assert.equal(opts.headers['X-Bz-Content-Sha1'],hash('sha1',opts.body));assert.equal(opts.headers['X-Bz-Server-Side-Encryption'],'AES256');
  assert.equal(JSON.parse(opts.body).containsDatabaseData,false);
  return response({bucketId:BUCKET_ID,fileName:decodeURIComponent(opts.headers['X-Bz-File-Name']),fileId:'synthetic-id',contentLength:opts.body.length,contentSha1:corrupt?'bad':hash('sha1',opts.body),serverSideEncryption:{mode:'SSE-B2'}});
 };
 return {fetchImpl,get uploads(){return uploads;}};
}
test('probe verifies payload and returns no credentials',async()=>{const m=mock(),r=await runProbe(env,m.fetchImpl);assert.equal(m.uploads,1);assert.equal(r.status,'B2_WRITE_PROBE_VERIFIED');assert.equal(r.encryption,'SSE-B2');assert.equal(r.readCapability,false);assert.equal(r.restoreVerified,false);assert.ok(!JSON.stringify(r).includes('dummy-secret'));});
test('reject wrong bucket, broad privileged key and wrong endpoint before upload',async()=>{for(const m of [mock({bucket:'wrong'}),mock({capabilities:['writeFiles','bypassGovernance']})]){await assert.rejects(runProbe(env,m.fetchImpl),/B2_KEY_/);assert.equal(m.uploads,0);}await assert.rejects(authorize({...env,B2_ENDPOINT:'https://evil.example'},()=>{throw Error('network');}),/B2_DESTINATION_MISMATCH/);});
test('reject corrupted upload receipt',async()=>{await assert.rejects(runProbe(env,mock({corrupt:true}).fetchImpl),/B2_UPLOAD_RECEIPT/);});

test('official upload host accepted but non-upload paths and untrusted domains rejected',async()=>{for(const uploadUrl of ['https://pod-001.backblaze.com/other','https://pod-001.backblaze.com.evil.example/b2api/v4/b2_upload_file/test','http://pod-001.backblaze.com/b2api/v4/b2_upload_file/test']){const m=mock({uploadUrl});await assert.rejects(runProbe(env,m.fetchImpl),/B2_UPLOAD_UNTRUSTED_URL/);assert.equal(m.uploads,0);}});

/* Native B2 v4. Exact approved bucket; no secret, auth token or response body logging. */
import {createHash,randomUUID} from 'node:crypto';
export const BUCKET='cryptojuju-charts-backup',BUCKET_ID='650cb376fceb5f08a723051e',ENDPOINT='https://s3.ca-east-006.backblazeb2.com';
export const hash=(algo,b)=>createHash(algo).update(b).digest('hex');
const need=(v,m)=>{if(!v)throw Error(m)};
function safeUrl(value){const u=new URL(value);const native=u.hostname.endsWith('.backblazeb2.com');const uploadPod=/^pod-[a-z0-9-]+\.backblaze\.com$/.test(u.hostname)&&/^\/b2api\/v[1-9][0-9]*\/b2_upload_(file|part)(?:\/|$)/.test(u.pathname);need(u.protocol==='https:'&&(native||uploadPod)&&!u.username&&!u.password&&!u.port,'B2_UNTRUSTED_URL');return u.href;}
export async function json(fetchImpl,url,options){const r=await fetchImpl(safeUrl(url),{...options,redirect:'error',signal:AbortSignal.timeout(120000)});if(!r.ok){const e=Error('B2_HTTP_'+r.status);const h=r.headers?.get?.('retry-after');if(typeof h==='string'&&/^\d{1,8}$/.test(h))e.retryAfterMs=Number(h)*1000;else if(typeof h==='string'){const t=Date.parse(h);if(Number.isFinite(t))e.retryAfterMs=Math.max(0,t-Date.now());}throw e;}return r.json();}
export async function authorize(env=process.env,fetchImpl=fetch){
 need(env.B2_BUCKET_NAME===BUCKET&&env.B2_ENDPOINT?.replace(/\/$/,'')===ENDPOINT,'B2_DESTINATION_MISMATCH');
 need(typeof env.B2_KEY_ID==='string'&&env.B2_KEY_ID.length>0&&typeof env.B2_APPLICATION_KEY==='string'&&env.B2_APPLICATION_KEY.length>0,'B2_KEYS_MISSING');
 const r=await json(fetchImpl,'https://api.backblazeb2.com/b2api/v4/b2_authorize_account',{headers:{Authorization:'Basic '+Buffer.from(env.B2_KEY_ID+':'+env.B2_APPLICATION_KEY).toString('base64')}}).catch(e=>{throw Error(/^B2_HTTP_\d+$/.test(e.message)?e.message.replace('B2_HTTP_','B2_AUTH_HTTP_'):'B2_AUTH_FAILED');});
 const a=r.apiInfo?.storageApi,c=a?.allowed?.capabilities,b=a?.allowed?.buckets;
 need(Array.isArray(b)&&b.length===1&&b[0].id===BUCKET_ID&&b[0].name===BUCKET,'B2_KEY_SCOPE');
 const deny=['writeKeys','deleteKeys','writeBuckets','deleteBuckets','bypassGovernance','writeBucketRetentions','writeBucketEncryption'];
 // Only capability names from the authorization response, never any secrets,
 // bucket identifiers, prefixes, URLs, response bodies or authorization tokens.
 const capabilities=Array.isArray(c)?c.filter(x=>typeof x==='string'&&/^[a-z][a-zA-Z]{0,63}$/.test(x)).slice(0,64):[];
 const diagnostic={status:'B2_PERMISSION_DIAGNOSTIC',capabilities,writeFiles:capabilities.includes('writeFiles'),deniedCapabilities:capabilities.filter(x=>deny.includes(x)),validCapabilityList:Array.isArray(c)&&capabilities.length===c.length};
 console.log('CJ_BACKUP_PERMISSIONS '+JSON.stringify(diagnostic));
 need(diagnostic.validCapabilityList&&diagnostic.writeFiles&&diagnostic.deniedCapabilities.length===0,'B2_KEY_PRIVILEGE');
 need(a.s3ApiUrl?.replace(/\/$/,'')===ENDPOINT&&typeof r.authorizationToken==='string'&&r.authorizationToken.length>0,'B2_REGION_MISMATCH');
 const prefix=a.allowed.namePrefix??'';need('cryptojuju/'.startsWith(prefix),'B2_PREFIX_SCOPE');
 const api=async(op,body)=>json(fetchImpl,safeUrl(a.apiUrl).replace(/\/$/,'')+'/b2api/v4/'+op,{method:'POST',headers:{Authorization:r.authorizationToken,'Content-Type':'application/json'},body:JSON.stringify(body)});
 return {api,fetchImpl,bucketId:BUCKET_ID,capabilities:c,minimumPartSize:a.absoluteMinimumPartSize};
}
export async function uploadSmall(session,name,body,contentType='application/octet-stream'){
 need(name.startsWith('cryptojuju/')&&Buffer.isBuffer(body)&&body.length<=16*1048576,'B2_SMALL_SCOPE');
 const u=await session.api('b2_get_upload_url',{bucketId:session.bucketId}).catch(e=>{throw Error(/^B2_HTTP_\d+$/.test(e.message)?e.message.replace('B2_HTTP_','B2_UPLOAD_URL_HTTP_'):'B2_UPLOAD_URL_FAILED');}),sha1=hash('sha1',body),sha256=hash('sha256',body);
 const r=await json(session.fetchImpl,u.uploadUrl,{method:'POST',headers:{Authorization:u.authorizationToken,'Content-Type':contentType,'Content-Length':String(body.length),'X-Bz-File-Name':encodeURIComponent(name),'X-Bz-Content-Sha1':sha1,'X-Bz-Info-sha256':sha256,'X-Bz-Server-Side-Encryption':'AES256'},body}).catch(e=>{throw Error(/^B2_HTTP_\d+$/.test(e.message)?e.message.replace('B2_HTTP_','B2_UPLOAD_HTTP_'):e.message==='B2_UNTRUSTED_URL'?'B2_UPLOAD_UNTRUSTED_URL':'B2_UPLOAD_FAILED');});
 need(r.bucketId===BUCKET_ID&&r.fileName===name&&r.contentLength===body.length&&r.contentSha1===sha1&&typeof r.fileId==='string','B2_UPLOAD_RECEIPT');
 return {name,bytes:body.length,sha256,sha1,fileId:r.fileId,encryption:r.serverSideEncryption?.mode??null,retention:r.fileRetention?.value?.mode??null};
}
export async function runProbe(env=process.env,fetchImpl=fetch){
 const s=await authorize(env,fetchImpl);
 const name='cryptojuju/probes/'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID()+'.json';
 const body=Buffer.from(JSON.stringify({protocol:'CJ_BACKUP_CONNECTION_V1',purpose:'synthetic connection test',containsDatabaseData:false}));
 const receipt=await uploadSmall(s,name,body,'application/json');
 return {status:'B2_WRITE_PROBE_VERIFIED',bucket:BUCKET,endpoint:ENDPOINT,bytes:receipt.bytes,sha256:receipt.sha256,object:receipt.name,encryption:receipt.encryption,retention:receipt.retention,readCapability:s.capabilities.includes('readFiles'),deleteCapability:s.capabilities.includes('deleteFiles'),noDatabaseData:true,restoreVerified:false};
}

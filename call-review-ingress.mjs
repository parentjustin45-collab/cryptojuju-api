// Narrow service-to-service intake only; no SQL or research data exposed.
import {createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {validateReview,VERSION,INDICATORS} from './call-review-contract.mjs';
const PATH='/internal/beta/call-review';
const BUILD='273babf30d1fc4b8e5b04871eeb90f78ccc2403a4c36fb1c60d407bd7e3d165c';
const digest=x=>createHash('sha256').update(x).digest();
const sha=x=>digest(x).toString('hex');
const actorOk=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,31}$/.test(x)&&!x.startsWith('probe_');
const tokenOk=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const schema=await readFile(new URL('./call-review-schema.sql',import.meta.url),'utf8');
export async function initializeReviewStore(pool){await pool.query(schema);}
export async function persistReview(db,actor,record){
 const canonical=JSON.stringify(record),hash=sha(canonical);
 const inserted=await db.query('INSERT INTO cj_human_call_reviews(id,actor_id,payload,payload_sha256) VALUES($1,$2,$3::jsonb,$4) ON CONFLICT(id) DO NOTHING RETURNING id',[record.id,actor,canonical,hash]);
 const q=await db.query('SELECT actor_id,payload,trim(payload_sha256) AS sha,status,received_at FROM cj_human_call_reviews WHERE id=$1',[record.id]);
 if(q.rowCount!==1)throw Error('REVIEW_READBACK_MISSING');
 const r=q.rows[0];
 if(r.actor_id!==actor||r.sha!==hash)return {conflict:true};
 // jsonb reorders keys; canonicalize with the same contract, then verify the exact hash.
 const actual=validateReview(r.payload,Math.max(Date.now(),record.createdAt));
 if(sha(JSON.stringify(actual))!==hash)throw Error('REVIEW_READBACK_HASH');
 if(!['PENDING_REVIEW','VERIFIED','REJECTED'].includes(r.status))throw Error('REVIEW_READBACK_STATUS');
 return {id:record.id,payloadSha256:hash,status:r.status,receivedAt:new Date(r.received_at).toISOString(),duplicate:inserted.rowCount===0,stored:true};
}
export async function storeReview(pool,actor,record){
 const db=await pool.connect();
 try{await db.query('BEGIN');const result=await persistReview(db,actor,record);await db.query('COMMIT');return result;}
 catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
}
export async function probeReviewStore(pool,now=Date.now()){
 await initializeReviewStore(pool);
 const db=await pool.connect(),id=randomUUID(),t=Math.floor(now/900000)*900-900;
 const record=validateReview({protocol:VERSION,id,buildSha256:BUILD,exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'15m',indicator:'vector',indicatorVersion:INDICATORS.vector,direction:'LONG',rating:'excellent',original:{time:t,open:100,high:102,low:99,close:101,volume:1},desired:null,createdAt:now,comment:''},now);
 try{
  await db.query('BEGIN');const first=await persistReview(db,'probe_rollback',record),second=await persistReview(db,'probe_rollback',record);
  if(!first.stored||first.duplicate||!second.duplicate||first.payloadSha256!==second.payloadSha256)throw Error('REVIEW_PROBE_RECEIPT');
  await db.query('ROLLBACK');
  const q=await db.query('SELECT count(*)::int AS n FROM cj_human_call_reviews WHERE id=$1',[id]);if(q.rows[0]?.n!==0)throw Error('REVIEW_PROBE_NOT_ROLLED_BACK');
  return {status:'PASS',schemaReady:true,insertReadback:true,duplicateVerified:true,rollbackVerified:true,permanentTestRows:0};
 }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
}
export function createReviewIngress(express,legacy,{pool,secret,clock=Date.now,buildSha256=BUILD}={}){
 if(!pool||!tokenOk(secret))return {app:legacy,enabled:false};
 const app=express(),key=digest(secret);let active=0,minute=-1,count=0,ready=false;
 const reject=(res,status,code)=>res.status(status).set('Cache-Control','no-store').json({error:code});
 const authorize=(req,res,next)=>{
  if(req.originalUrl!==PATH||req.headers.origin||req.headers['sec-fetch-site'])return reject(res,403,'REVIEW_ORIGIN_BLOCKED');
  const supplied=req.headers.authorization;
  if(typeof supplied!=='string'||supplied.length!==71||!supplied.startsWith('Bearer ')||!timingSafeEqual(digest(supplied.slice(7)),key))return reject(res,401,'REVIEW_AUTH_REQUIRED');
  if(!req.is('application/json'))return reject(res,415,'REVIEW_JSON_REQUIRED');
  const slot=Math.floor(clock()/60000);if(slot!==minute){minute=slot;count=0;}
  if(++count>60||active>=2)return reject(res,429,'REVIEW_BUSY');
  if(!ready)return reject(res,503,'REVIEW_STORE_NOT_READY');next();
 };
 app.post(PATH,authorize,express.json({limit:'8kb',strict:true}),async(req,res)=>{
  let record,actor;
  try{if(!req.body||Object.keys(req.body).sort().join(',')!=='actor,record'||!actorOk(req.body.actor))throw Error('REVIEW_ACTOR');actor=req.body.actor;record=validateReview(req.body.record,clock());if(record.buildSha256!==buildSha256)throw Error('REVIEW_BUILD_UNKNOWN');}catch{return reject(res,400,'REVIEW_INVALID');}
  if(active>=2)return reject(res,429,'REVIEW_BUSY');
  active++;
  try{const stored=await storeReview(pool,actor,record);if(stored.conflict)return reject(res,409,'REVIEW_ID_CONFLICT');return res.status(stored.duplicate?200:201).set('Cache-Control','no-store').json(stored);}
  catch{return reject(res,503,'REVIEW_STORE_UNAVAILABLE');}finally{active--;}
 });
 app.all(PATH,(_req,res)=>reject(res,405,'REVIEW_METHOD_BLOCKED'));
 app.use((err,req,res,next)=>{if(req.path===PATH)return reject(res,err?.type==='entity.too.large'?413:400,'REVIEW_INVALID_BODY');next(err);});
 app.use(legacy);
 return {app,enabled:true,async prepare(){const proof=await probeReviewStore(pool,clock());ready=true;return proof;}};
}

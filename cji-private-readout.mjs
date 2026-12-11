import {authorize} from './atelier-private-health.mjs';
export const CJI_PATH='/internal/cji/health';
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const num=v=>{const n=Number(v);if(v==null||!Number.isSafeInteger(n)||n<0)throw Error('CJI_INVALID_COUNT');return n};
export async function readCji(pool,now=Date.now()){
 const db=await pool.connect();let tx=false,discard=false;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  await db.query("SET LOCAL statement_timeout='2000ms'");
  await db.query("SET LOCAL lock_timeout='500ms'");
  const identity=(await db.query("SELECT current_user AS role, pg_has_role(current_user,'cji_reader','USAGE') AS reader")).rows[0];
  if(identity.role!=='cji_readout_login'||identity.reader!==true)throw Error('CJI_ROLE_REQUIRED');
  const meta=(await db.query("SELECT pg_database_size(current_database()) AS bytes, to_regclass('cji.sources') IS NOT NULL AS sources, to_regclass('cji.collection_runs') IS NOT NULL AS runs, to_regclass('cji.event_versions') IS NOT NULL AS events, to_regclass('cji.observation_versions') IS NOT NULL AS observations")).rows[0];
  const tables=Object.fromEntries(['sources','runs','events','observations'].map(k=>[k,meta[k]===true]));
  let counts=null;
  if(Object.values(tables).every(Boolean)){
   const r=(await db.query("SELECT (SELECT count(*) FROM cji.sources) AS sources, (SELECT count(*) FROM cji.event_versions) AS event_versions, (SELECT count(*) FROM cji.observation_versions) AS observation_versions, (SELECT count(*) FROM cji.collection_runs WHERE status='error') AS failed_runs, (SELECT count(*) FROM cji.collection_runs WHERE status='success') AS successful_runs")).rows[0];
   counts=Object.fromEntries(Object.entries(r).map(([k,v])=>[k,num(v)]));
  }
  await db.query('COMMIT');tx=false;
  return {protocol:'CJI_PRIVATE_READOUT_V1',generatedAt:new Date(now).toISOString(),readOnly:true,dbBytes:num(meta.bytes),tables,counts};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true}throw e}finally{db.release(discard)}
}
export function createCjiIngress(express,legacy,{pool,secret,enabled=false,clock=Date.now,read=readCji}={}){
 if(!enabled||!pool||!hex(secret))return {app:legacy,enabled:false};
 const app=express();let active=false,minute=-1,requests=0;
 app.all(CJI_PATH,async(req,res)=>{
  res.set('Cache-Control','no-store').set('X-Content-Type-Options','nosniff');
  if(req.method!=='GET')return res.status(405).json({error:'CJI_METHOD'});
  if(req.originalUrl!==CJI_PATH||req.headers.origin||req.headers['sec-fetch-site']||!authorize(req.headers.authorization,secret))return res.status(401).json({error:'CJI_AUTH_REQUIRED'});
  const t=clock(),slot=Math.floor(t/60000);if(slot!==minute){minute=slot;requests=0}
  if(active||++requests>4)return res.status(429).json({error:'CJI_BUSY'});
  active=true;
  try{return res.json(await read(pool,t))}catch{return res.status(503).json({error:'CJI_READOUT_UNAVAILABLE'})}finally{active=false}
 });
 app.use(legacy);return {app,enabled:true};
}

/* Independent, private health readout. Existing immutable DB receipts only.
 * No log service, no arbitrary SQL, no raw annotations, no write access. */
import {createHash,timingSafeEqual} from 'node:crypto';
import {readRetrySnapshot} from './bitunix-retry-readout.mjs';
import {verifySaved,MANIFEST_SHA} from './v6-seven-training-campaign.mjs';
import {plans} from './bitunix-v5-training-campaign.mjs';
import {PROTOCOL as V6,SPECS} from './v6-seven-prototypes.mjs';
export const PATH='/internal/atelier/health';
const sha=s=>createHash('sha256').update(s).digest('hex');
const need=(x,m)=>{if(!x)throw Error(m)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const n=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;
const text=x=>typeof x==='string'&&/^[A-Za-z0-9_|.-]{1,100}$/.test(x)?x:null;
const pick=(x,keys)=>Object.fromEntries(keys.map(k=>[k,n(x?.[k])]));
const counts=x=>Object.fromEntries(Object.entries(x??{}).filter(([k,v])=>text(k)&&n(v)!==null));
const iso=x=>{const t=new Date(x).getTime();need(Number.isFinite(t),'HEALTH_TIMESTAMP');return new Date(t).toISOString();};
export function verified(row){
 need(row&&typeof row.report==='string'&&Buffer.byteLength(row.report)<=2*1048576&&hex(row.sha)&&sha(row.report)===row.sha,'HEALTH_RECEIPT_HASH');
 return JSON.parse(row.report);
}
export function summarizeForeman(row,now=Date.now()){
 const p=verified(row);need(p.version==='CJ_L6_FOREMAN_SHADOW_V1'&&p.mode==='OBSERVATION_ONLY'&&Array.isArray(p.queues)&&p.slot===iso(row.slot),'HEALTH_FOREMAN_SCOPE');
 const observedAt=iso(row.created_at),sampleAt=n(p.sample?.sampleMs),ageMs=sampleAt===null?null:now-sampleAt;
 return {reportSha256:row.sha,observedAt,sampleAt:sampleAt===null?null:new Date(sampleAt).toISOString(),fresh:ageMs!==null&&ageMs>=0&&ageMs<=900000,ageMs,
  queues:p.queues.map(q=>({id:text(q.id),present:q.present===true,enabled:q.enabled===true,...pick(q,['total','complete','pending','retry','blocked','expiredRunning','exhausted','due','verifiedBars','targetBars'])})),
  storage:pick(p.storage,['bytes','budgetBytes','thresholdBytes']),pressure:{status:text(p.pressure?.status),...pick(p.pressure,['memoryRatio','cpuRatio','cpuWindowMs'])},rssBytes:n(p.sample?.rssBytes),budget:{status:text(p.budget?.status),mode:text(p.budget?.mode),...pick(p.budget,['dailyReserved','dailyLimit','monthlyReservedMicros','monthlyBudgetMicros','availableReservations','catchupReservedMicros','catchupCreditGuardMicros'])},llm:pick(p.llm,['due']),validation:pick(p.validation,['completed','remaining']),structured:pick(p.structured,['due'])};
}
const INVENTORY='4a00d37028880836702c5af1a1563fafbb1069eab0da91dd60720fd126598889';
const POST='CJ_VECTOR_POST_ARCHIVE_SIGNATURES_V1',LEARN='CJ_TECHNICAL_LEARNING_V1';
export function summarizePost(rows){
 const cases=new Set(),pairs=new Set(),byStatus={};
 for(const row of rows){const p=verified(row);need(p.protocol===POST&&p.inventorySha256===INVENTORY&&p.pair===row.pair&&p.prefixParity===true&&p.policy?.exploratoryOnly===true&&!pairs.has(row.pair)&&Array.isArray(p.examples),'HEALTH_POST_SCOPE');pairs.add(row.pair);
  for(const e of p.examples){need(hex(e.reviewSha256)&&!cases.has(e.reviewSha256)&&text(e.status),'HEALTH_POST_CASE');cases.add(e.reviewSha256);byStatus[e.status]=(byStatus[e.status]??0)+1;}
 }
 need(pairs.size<=10&&cases.size<=75,'HEALTH_POST_COUNT');return {completedPairs:pairs.size,targetPairs:10,processedAnnotations:cases.size,targetAnnotations:75,complete:pairs.size===10&&cases.size===75,byStatus,signalMatched:Object.entries(byStatus).filter(([k])=>k.startsWith('MATCHED_HUMAN_')).reduce((a,[,v])=>a+v,0)};
}
export function summarizeLearning(row){const p=verified(row);need(p.protocol===LEARN&&p.indicator==='vector'&&p.evidenceSha256===row.evidence&&p.exploratoryOnly===true&&Array.isArray(p.hypotheses)&&typeof p.full==='boolean','HEALTH_LEARNING_SCOPE');return {reportSha256:row.sha,observedAt:iso(row.created_at),full:p.full,inputCount:n(p.inputCount),labels:counts(p.labels),excluded:counts(p.excluded),hypotheses:p.hypotheses.length,exploratoryOnly:true};}
export function summarizeV6(rows){
 const seen=new Set(), candidates=SPECS.map(s=>({id:s.id,agent:s.agent,side:s.side,feature:s.feature,results:[]}));
 for(const row of rows){
  const plan=plans.find(p=>p.symbol+'|'+p.timeframe===row.pair);
  need(plan&&!seen.has(row.pair),'HEALTH_V6_PAIR');seen.add(row.pair);
  const p=verifySaved(row,plan);
  p.comparisons.forEach((c,i)=>{
   const b=c.baseline.metrics,a=c.candidate.metrics;
   const metrics=[b.precisionPct,a.precisionPct,b.coveragePct,a.coveragePct,b.missed,a.missed];
   need(metrics.every(x=>x===null||n(x)!==null),'HEALTH_V6_METRIC');
   candidates[i].results.push({pair:row.pair,baselinePrecision:b.precisionPct,candidatePrecision:a.precisionPct,baselineCoverage:b.coveragePct,candidateCoverage:a.coveragePct,baselineMissed:b.missed,candidateMissed:a.missed});
  });
 }
 return {completedPairs:seen.size,targetPairs:25,completedComparisons:seen.size*7,targetComparisons:175,complete:seen.size===25,candidates,holdoutUsed:false,noPromotion:true};
}
export async function readHealth(pool,{now=Date.now(),commit=process.env.RENDER_GIT_COMMIT}={}){
 const db=await pool.connect();let tx=false,discard=false;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const exists=async table=>Boolean((await db.query('SELECT to_regclass($1) AS t',['public.'+table])).rows[0]?.t);
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  let foreman=null,postArchive=null,learning=null,v6=null;
  if(await exists('cj_l6_foreman_observations')){const r=await db.query('SELECT slot,created_at,trim(report_sha256) AS sha,report FROM cj_l6_foreman_observations ORDER BY slot DESC LIMIT 1');if(r.rowCount)foreman=summarizeForeman(r.rows[0],now);}
  if(await exists('cj_vector_post_archive_signatures')){const r=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_post_archive_signatures WHERE protocol=$1 AND inventory_sha=$2 ORDER BY pair LIMIT 11',[POST,INVENTORY]);postArchive=summarizePost(r.rows);}
  if(await exists('cj_technical_learning_reports')){const r=await db.query("SELECT created_at,trim(evidence_sha) AS evidence,trim(report_sha) AS sha,report FROM cj_technical_learning_reports WHERE protocol=$1 AND indicator='vector' ORDER BY created_at DESC LIMIT 1",[LEARN]);if(r.rowCount)learning=summarizeLearning(r.rows[0]);}
  if(await exists('cj_v6_training_reports')){const r=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_v6_training_reports WHERE protocol=$1 AND manifest_sha=$2 ORDER BY pair LIMIT 26',[V6,MANIFEST_SHA]);v6=summarizeV6(r.rows);}
  const bitunixRetries=await readRetrySnapshot(db);
  await db.query('COMMIT');tx=false;
  const body={protocol:'CJ_PRIVATE_HEALTH_V1',generatedAt:new Date(now).toISOString(),commit:typeof commit==='string'&&/^[a-f0-9]{40}$/.test(commit)?commit:null,dbBytes:n(Number(size.rows[0]?.bytes)),foreman,postArchive,learning,v6,bitunixRetries,coverage:{foreman:foreman?.fresh?'FRESH':foreman?'STALE':'UNAVAILABLE',postArchive:postArchive?'VERIFIED_RECEIPTS':'UNAVAILABLE',learning:learning?'VERIFIED_RECEIPT':'UNAVAILABLE'},noTrading:true,readOnly:true};
  return {...body,reportSha256:sha(JSON.stringify(body))};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}finally{db.release(discard);}
}
export function authorize(header,secret){
 if(!hex(secret)||typeof header!=='string'||header.length!==71||!header.startsWith('Bearer ')||!hex(header.slice(7)))return false;
 return timingSafeEqual(Buffer.from(sha(header.slice(7)),'hex'),Buffer.from(sha(secret),'hex'));
}
export function createHealthIngress(express,legacy,{pool,secret,clock=Date.now,read=readHealth}={}){
 if(!pool||!hex(secret))return {app:legacy,enabled:false};
 const app=express();let active=false,minute=-1,requests=0;
 app.get(PATH,async(req,res)=>{
  res.set('Cache-Control','no-store').set('X-Content-Type-Options','nosniff');
  if(req.originalUrl!==PATH||req.headers.origin||req.headers['sec-fetch-site']||!authorize(req.headers.authorization,secret))return res.status(401).json({error:'HEALTH_AUTH_REQUIRED'});
  const t=clock(),slot=Math.floor(t/60000);if(slot!==minute){minute=slot;requests=0;}
  if(active||++requests>6)return res.status(429).json({error:'HEALTH_BUSY'});
  active=true;
  try{return res.json(await read(pool,{now:t}));}catch{return res.status(503).json({error:'HEALTH_RECEIPT_UNAVAILABLE'});}finally{active=false;}
 });
 app.use(legacy);return {app,enabled:true};
}

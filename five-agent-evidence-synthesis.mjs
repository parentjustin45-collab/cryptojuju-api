/* Frozen evidence synthesis: no new replay, no tuning or live changes.
 * Historical pivots and human reviews are separate evidence classes.
 * Only existing immutable reports enter this research-only inventory. */
import {createHash} from 'node:crypto';
export const PROTOCOL='CJ_FIVE_AGENT_EVIDENCE_SYNTHESIS_V1';
const FOUR='CJ_FOUR_AGENT_HISTORICAL_PROFILES_V1',VECTOR='CJ_TECHNICAL_LEARNING_V1';
const VHASH='4e1263ca23fddabee255bc4f39b6460e9187b24d59e83fa7eed2437cf2dd6e92';
const AGENTS=['speed','frank','momfusion','cipher'];
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const median=x=>{const a=[...x].sort((a,b)=>a-b);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null;};
const safe=x=>typeof x==='string'&&/^[A-Za-z0-9_+.-]{1,100}$/.test(x);
const limits={minPerClass:10,minPairs:3,minSymbols:2,minTimeframes:2,minAbsStandardizedDifference:.5,requireSameSignAllObserved:true};
export const POLICY={exploratoryOnly:true,holdoutUsed:false,freshProspectiveAfterFreezeRequired:true,noPromotion:true,noTrading:true,paidCalls:0};
function verified(row){need(row&&hex(row.sha)&&typeof row.report==='string'&&Buffer.byteLength(row.report)<=4*1048576&&sha(row.report)===row.sha,'SYNTHESIS_SOURCE_HASH');return JSON.parse(row.report);}
export function createHistoricalAccumulator(){
 const pairs=new Set(),receipts=[],summary=Object.fromEntries(AGENTS.map(a=>[a,{pairs:0,groups:0,contrasts:0,v5Contrasts:0,events:{original:0,v5:0},byCategory:{original:{},v5:{}}}])),groups=new Map();
 return {add(row){
  const p=verified(row);need(p.protocol===FOUR&&p.pair===row.pair&&/^[A-Z0-9]+USDT\|(15m|30m|1h|4h|1d)$/.test(p.pair)&&!pairs.has(p.pair)&&p.holdoutUsed===false&&p.exploratoryOnly===true&&p.noPromotion===true&&p.noTrading===true&&p.labels==='RETROSPECTIVE_PIVOT_REFERENCE_NOT_HUMAN','SYNTHESIS_FOUR_SCOPE');
  pairs.add(p.pair);receipts.push({pair:p.pair,sha:row.sha});
  const [symbol,timeframe]=p.pair.split('|');
  for(const agent of AGENTS){
   const s=summary[agent],contrasts=p.contrasts?.[agent];need(Array.isArray(contrasts)&&p.profiles?.[agent]&&p.counts?.[agent],'SYNTHESIS_AGENT_SCOPE');
   s.pairs++;s.groups+=Object.keys(p.profiles[agent]).length;s.contrasts+=contrasts.length;
   for(const v of ['original','v5']){
    const c=p.counts[agent][v];need(Number.isInteger(c?.eligible)&&c.eligible>=0,'SYNTHESIS_EVENT_COUNT');s.events[v]+=c.eligible;
    for(const side of ['long','short'])for(const cat of ['on','early','late','redundant','outside']){
     const n=c.bySide?.[side]?.[cat]??0;need(Number.isInteger(n)&&n>=0,'SYNTHESIS_LABEL_COUNT');s.byCategory[v][cat]=(s.byCategory[v][cat]??0)+n;
    }
   }
   const seen=new Set();
   for(const x of contrasts){
    const [variant,side,tag,...rest]=String(x.stratum).split('|');
    need(!rest.length&&['original','v5'].includes(variant)&&['long','short'].includes(side)&&safe(tag)&&safe(x.feature)&&['early','late','redundant','outside'].includes(x.contrast)&&Number.isInteger(x.nOn)&&x.nOn>=10&&Number.isInteger(x.nContrast)&&x.nContrast>=10&&Number.isFinite(x.standardizedDifference),'SYNTHESIS_CONTRAST_SCOPE');
    const key=[agent,variant,side,tag,x.contrast,x.feature].join('|');need(!seen.has(key),'SYNTHESIS_DUPLICATE_CONTRAST');seen.add(key);
    if(variant!=='v5')continue;s.v5Contrasts++;
    const a=groups.get(key)??[];a.push({pair:p.pair,symbol,timeframe,effect:x.standardizedDifference,nOn:x.nOn,nContrast:x.nContrast});groups.set(key,a);
   }
  }
 },finish(){
  const candidates=Object.fromEntries(AGENTS.map(a=>[a,[]]));
  for(const [key,rows] of groups){
   const [agent,variant,side,tag,contrast,feature]=key.split('|'),d=Math.sign(rows[0].effect);
   if(rows.length<limits.minPairs||new Set(rows.map(x=>x.symbol)).size<limits.minSymbols||new Set(rows.map(x=>x.timeframe)).size<limits.minTimeframes||!d||!rows.every(x=>Math.sign(x.effect)===d&&Math.abs(x.effect)>=limits.minAbsStandardizedDifference))continue;
   const identity={protocol:PROTOCOL,agent,variant,side,tag,contrast,feature,direction:d};
   candidates[agent].push({...identity,id:sha(JSON.stringify(identity)),status:'DESCRIPTIVE_CANDIDATE_NOT_VALIDATED',pairCount:rows.length,symbolCount:new Set(rows.map(x=>x.symbol)).size,timeframeCount:new Set(rows.map(x=>x.timeframe)).size,medianEffect:median(rows.map(x=>x.effect)),evidence:rows.map(({pair,effect,nOn,nContrast})=>({pair,effect,nOn,nContrast}))});
  }
  for(const a of AGENTS)candidates[a].sort((x,y)=>y.pairCount-x.pairCount||Math.abs(y.medianEffect)-Math.abs(x.medianEffect)||x.id.localeCompare(y.id));
  return {pairs:pairs.size,receipts,summary,candidates,limits};
 }};
}
export function summarizeVector(row,examples){
 const p=verified(row);need(row.sha===VHASH&&p.protocol===VECTOR&&p.indicator==='vector'&&p.full===true&&p.inputCount===165&&p.exploratoryOnly===true&&p.noPromotion===true&&p.noTrading===true&&Array.isArray(p.comparisons)&&Array.isArray(p.hypotheses)&&Array.isArray(p.pairedTiming)&&Array.isArray(p.missingProfiles),'SYNTHESIS_VECTOR_SCOPE');
 const groups=new Map(),seen=new Set(),labels={},excluded={};
 for(const e of examples){
  need(hex(e.reviewSha256)&&!seen.has(e.reviewSha256)&&/^[A-Z0-9]+USDT$/.test(e.symbol)&&['15m','30m','1h','4h','1d'].includes(e.timeframe)&&['LONG','SHORT'].includes(e.direction),'SYNTHESIS_VECTOR_CASE');seen.add(e.reviewSha256);
  if(e.status!=='MATCHED_HUMAN_'+String(e.rating).toUpperCase()||!['excellent','wrong','late','early','move','missing'].includes(e.rating)){excluded[e.status]=(excluded[e.status]??0)+1;continue;}
  labels[e.rating]=(labels[e.rating]??0)+1;
  const k=[e.symbol,e.timeframe,e.direction].join('|'),g=groups.get(k)??{};g[e.rating]=(g[e.rating]??0)+1;groups.set(k,g);
 }
 const eq=(a,b)=>JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort());
 need(seen.size===165&&eq(labels,p.labels)&&eq(excluded,p.excluded),'SYNTHESIS_VECTOR_COUNTS');
 const strata=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([group,counts])=>({group,counts,eligibleContrasts:['wrong','late','early','move'].filter(k=>(counts.excellent??0)>=3&&(counts[k]??0)>=3)}));
 const eligible=strata.reduce((n,x)=>n+x.eligibleContrasts.length,0);
 return {reportSha256:row.sha,inputCount:165,admitted:Object.values(labels).reduce((a,b)=>a+b,0),labels,excluded,strata,eligibleContrasts:eligible,comparisons:p.comparisons.length,hypotheses:p.hypotheses.length,pairedTiming:p.pairedTiming.map(x=>({group:x.group,n:x.n,medianShiftBars:x.medianShiftBars})),missingProfiles:p.missingProfiles.map(x=>({group:x.group,n:x.n})),noForcedHypothesis:true,reason:eligible===0?'INSUFFICIENT_MATCHED_CLASS_COUNTS':p.comparisons.length===0?'FEATURE_COVERAGE_REVIEW_REQUIRED':'EXISTING_COMPARISONS_RETAINED'};
}
const tables={
 CJ_VECTOR_TECHNICAL_SIGNATURES_V1:'cj_vector_technical_signatures',
 CJ_VECTOR_REVIEW_EXPANSION_EXPLORATORY_V1:'cj_vector_review_expansion',
 CJ_VECTOR_POST_ARCHIVE_SIGNATURES_V1:'cj_vector_post_archive_signatures'
};
export async function runEvidenceSynthesis(pool,{approved=false}={}){
 if(!approved)return {status:'SYNTHESIS_DISABLED'};
 if(process.memoryUsage().rss>=200*1048576)return {status:'SYNTHESIS_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261214) AS acquired')).rows[0].acquired;if(!locked)return {status:'SYNTHESIS_BUSY'};
  await db.query('CREATE TABLE IF NOT EXISTS cj_five_agent_evidence_synthesis (protocol text NOT NULL,evidence_sha char(64) NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,evidence_sha))');
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const vr=await db.query("SELECT trim(report_sha) AS sha,report FROM cj_technical_learning_reports WHERE protocol=$1 AND indicator='vector' AND report_sha=$2",[VECTOR,VHASH]);need(vr.rowCount===1,'SYNTHESIS_VECTOR_RECEIPT');
  const v=verified(vr.rows[0]);need(Array.isArray(v.sourceReceipts)&&v.sourceReceipts.length===26,'SYNTHESIS_VECTOR_SOURCE_COUNT');
  const fq=await db.query('SELECT pair,trim(report_sha) AS sha FROM cj_four_agent_historical_profiles WHERE protocol=$1 ORDER BY pair',[FOUR]);
  need(fq.rowCount===25&&new Set(fq.rows.map(x=>x.pair)).size===25,'SYNTHESIS_FOUR_COUNT');
  const evidenceSha256=sha(JSON.stringify({protocol:PROTOCOL,vector:VHASH,four:fq.rows}));
  const existing=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_five_agent_evidence_synthesis WHERE protocol=$1 AND evidence_sha=$2',[PROTOCOL,evidenceSha256]);
  const brief=(p,status,reportSha256)=>({status,reportSha256,evidenceSha256,vector:{admitted:p.vector.admitted,reason:p.vector.reason,eligibleContrasts:p.vector.eligibleContrasts,hypotheses:p.vector.hypotheses},historicalPairs:p.historical.pairs,agents:Object.fromEntries(AGENTS.map(a=>[a,{...p.historical.summary[a],candidates:p.historical.candidates[a].length,top:p.historical.candidates[a].slice(0,2).map(({feature,side,tag,contrast,pairCount,medianEffect})=>({feature,side,tag,contrast,pairCount,medianEffect}))}])),...POLICY});
  if(existing.rowCount){const p=verified(existing.rows[0]);need(p.protocol===PROTOCOL&&p.evidenceSha256===evidenceSha256&&p.noPromotion===true,'SYNTHESIS_SAVED_SCOPE');await db.query('COMMIT');tx=false;return brief(p,'SYNTHESIS_ALREADY_VERIFIED',existing.rows[0].sha);}
  const acc=createHistoricalAccumulator();
  for(const r of fq.rows){
   const q=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_four_agent_historical_profiles WHERE protocol=$1 AND pair=$2',[FOUR,r.pair]);
   need(q.rowCount===1&&q.rows[0].sha===r.sha,'SYNTHESIS_FOUR_RECEIPT');acc.add(q.rows[0]);
  }
  const examples=[];
  for(const r of v.sourceReceipts){
   const table=tables[r.protocol];need(table&&hex(r.sha256),'SYNTHESIS_VECTOR_SOURCE_SCOPE');
   const q=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM '+table+' WHERE protocol=$1 AND pair=$2 AND report_sha=$3',[r.protocol,r.pair,r.sha256]);need(q.rowCount===1,'SYNTHESIS_VECTOR_SOURCE_RECEIPT');
   const p=verified(q.rows[0]);need(p.protocol===r.protocol&&p.pair===r.pair&&Array.isArray(p.examples),'SYNTHESIS_VECTOR_SOURCE_BODY');
   for(const e of p.examples)if(e.status!=='AFTER_VERIFIED_ARCHIVE'){const {reviewSha256,symbol,timeframe,direction,rating,status}=e;examples.push({reviewSha256,symbol,timeframe,direction,rating,status});}
  }
  const report={protocol:PROTOCOL,evidenceSha256,vector:summarizeVector(vr.rows[0],examples),historical:acc.finish(),...POLICY};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<4*1048576,'SYNTHESIS_REPORT_SIZE');
  await db.query('COMMIT');tx=false;
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(Number(size.rows[0].bytes)+Buffer.byteLength(body)*2<7000000000,'SYNTHESIS_STORAGE_GUARD');
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_five_agent_evidence_synthesis(protocol,evidence_sha,report_sha,report) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING evidence_sha',[PROTOCOL,evidenceSha256,digest,body]);need(ins.rowCount===1,'SYNTHESIS_INSERT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_five_agent_evidence_synthesis WHERE protocol=$1 AND evidence_sha=$2',[PROTOCOL,evidenceSha256]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'SYNTHESIS_READBACK');
  await db.query('COMMIT');tx=false;return brief(report,'SYNTHESIS_VERIFIED',digest);
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261214)')}catch{discard=true;}db.release(discard);}
}

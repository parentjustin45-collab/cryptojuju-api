/* Research-only causal technical signatures of admitted human Vector reviews.
 * Pinned snapshot; one pair per idle slot; no reserved bars or paid AI calls. */
import {createHash} from 'node:crypto';
import {plans,PROTOCOL as TRAINING,verifyReport} from './bitunix-v5-training-campaign.mjs';
import {PLAN as PILOT} from './bitunix-v5-training-pilot.mjs';
import {classify} from './vector-human-review-admission.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {createStreamingReplay} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-originals.mjs';
import {createExperimentalStream} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const PROTOCOL='CJ_VECTOR_TECHNICAL_SIGNATURES_V1';
export const ADMISSION='5ac6ad17fae666f65858c918a4e40b2d091dc8c6d00e118544889845059bc8a3';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const step={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
const key=x=>x.symbol+'|'+x.timeframe,finite=x=>Number.isFinite(x)?x:null;
const ratio=(a,b)=>b>0?finite(a/b):null;
export const LOOKBACK=5;
export function signature(b,x,v){
 const s=x.state,m=x.momentum,c=x.cipher,f=x.frank,range=b.high-b.low;
 const values={rsi14:m.rsi,stochRsi:m.stochRsi,momentumRank:m.momentumRank,momentumComposite:m.composite,
 ema21_55SpreadPct:100*(m.emaFast-m.emaSlow)/b.close,ema8_21SpreadPct:100*(s.ef-s.es)/b.close,
 vectorVolumeRatio:s.volumeRatio,vectorSpreadRatio:s.spreadRatio,rangeAtr:s.rangeAtr,bodyRatio:s.bodyRatio,
 bullStrength:s.bullStrength,bearStrength:s.bearStrength,vectorCommon:s.common,priorVectorDirection:s.priorDirection,
 vectorDirection:x.vector.direction,upperWickRatio:ratio(b.high-Math.max(b.open,b.close),range),
 lowerWickRatio:ratio(Math.min(b.open,b.close)-b.low,range),rangePct:100*range/b.close,
 candleReturnPct:100*(b.close-b.open)/b.open,speedVolumePct:x.speed.volumePercent,speedRangePct:x.speed.speedPercent,
 waveTrend1:c.wt1,waveTrend2:c.wt2,waveTrendGap:Number.isFinite(c.wt2)?c.wt1-c.wt2:null,
 frankOscillator:f.oscillator,frankStochK:f.k,frankStochD:f.d,frankRsi:s.fr,frankMomentum:s.fm};
 return {time:b.time,features:Object.fromEntries(Object.entries(values).map(([k,z])=>[k,finite(z)])),
 originalEvents:Object.fromEntries(Object.entries(x.events).map(([k,e])=>[k,e.map(({side,tag})=>({side,tag}))])),
 v5VectorEvents:v.events['vector|v5'].map(({side,tag})=>({side,tag}))};
}
export function assess(r,original,desired){
 const side=r.direction.toLowerCase(),has=z=>Boolean(z?.at(-1)?.originalEvents.vector.some(e=>e.side===side));
 const any=z=>Boolean(z?.at(-1)?.originalEvents.vector.length);
 if(r.rating==='missing')return !desired?'WINDOW_MISSING':any(desired)?'DESIRED_ALREADY_HAS_SIGNAL':'MATCHED_HUMAN_MISSING';
 if(!original)return 'WINDOW_MISSING';
 if(!has(original))return 'ORIGINAL_SIGNAL_MISMATCH';
 if(['early','late','move'].includes(r.rating)&&!desired)return 'WINDOW_MISSING';
 if(desired&&any(desired))return 'DESIRED_ALREADY_HAS_SIGNAL';
 return 'MATCHED_HUMAN_'+r.rating.toUpperCase();
}
export function extract(bars,config,reviews,{warmup=0,prefixBars=null}={}){
 const original=createStreamingReplay({...config,includeState:true}),v5=createExperimentalStream(config);
 const wants=new Set(reviews.flatMap(r=>[r.originalTime,r.desiredTime].filter(t=>t!==null).map(t=>t*1000)));
 const windows=new Map(),ring=[],baseHash=createHash('sha256'),v5Hash=createHash('sha256');
 let prefixOriginalSha256=null;
 if(prefixBars!==null)need(Number.isInteger(prefixBars)&&prefixBars>0&&prefixBars<=bars.length,'SIGNATURE_PREFIX_BOUNDS');
 for(let i=0;i<bars.length;i++){
  const b=bars[i],x=original.consume(b),v=v5.consume(b);
  for(const e of x.events.vector)baseHash.update(JSON.stringify(e)+'\n');
  for(const e of v.events['vector|v5'])v5Hash.update(JSON.stringify(e)+'\n');
  if(i+1===prefixBars)prefixOriginalSha256=baseHash.copy().digest('hex');
  ring.push(signature(b,x,v));if(ring.length>LOOKBACK+1)ring.shift();
  if(wants.has(b.time)&&i>=warmup&&ring.length===LOOKBACK+1)windows.set(b.time,ring.slice());
 }
 original.finish();v5.finish();
 const examples=reviews.map(r=>{
  const original=windows.get(r.originalTime*1000)??null,desired=windows.get(r.desiredTime*1000)??null;
  return {...r,status:assess(r,original,desired),original,desired};
 });
 return {examples,originalSha256:baseHash.digest('hex'),v5Sha256:v5Hash.digest('hex'),...(prefixBars===null?{}:{prefixOriginalSha256})};
}
export function summaries(examples){
 const bins={};
 for(const e of examples.filter(e=>e.status.startsWith('MATCHED_HUMAN_'))){
  for(const [role,w] of [['original',e.original],['desired',e.desired]]){
   if(!w)continue;
   const k=[e.rating,e.direction,role].join('|'),b=bins[k]??={count:0,features:{}};
   b.count++;
   for(const [f,v] of Object.entries(w.at(-1).features)){
    if(!Number.isFinite(v))continue;
    const a=b.features[f]??={n:0,sum:0,min:v,max:v};a.n++;a.sum+=v;a.min=Math.min(a.min,v);a.max=Math.max(a.max,v);
   }
  }
 }
 return Object.fromEntries(Object.entries(bins).map(([k,b])=>[k,{count:b.count,features:Object.fromEntries(Object.entries(b.features).map(([f,{n,sum,min,max}])=>[f,{n,mean:sum/n,min,max}]))}]));
}
export async function runVectorSignatures(pool,{approved=false}={}){
 if(!approved)return {status:'VECTOR_SIGNATURES_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'VECTOR_SIGNATURES_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261209) AS acquired')).rows[0].acquired;if(!locked)return {status:'VECTOR_SIGNATURES_BUSY'};
  const q=await db.query('SELECT report FROM cj_vector_human_review_admission WHERE report_sha=$1',[ADMISSION]);
  need(q.rowCount===1&&sha(q.rows[0].report)===ADMISSION,'SIGNATURE_ADMISSION_HASH');
  const a=JSON.parse(q.rows[0].report);
  need(a.status==='VECTOR_HUMAN_REVIEW_ADMISSION_VERIFIED'&&a.holdoutUsed===false&&a.eligibleForSignalAudit===25&&a.reviewCandidates.length===25,'SIGNATURE_ADMISSION_SCOPE');
  const pairs=[...new Set(a.reviewCandidates.map(key))].sort();
  await db.query('CREATE TABLE IF NOT EXISTS cj_vector_technical_signatures (protocol text NOT NULL,admission_sha char(64) NOT NULL,pair text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,admission_sha,pair))');
  const saved=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_technical_signatures WHERE protocol=$1 AND admission_sha=$2',[PROTOCOL,ADMISSION]);
  const done=new Set(),results=[];
  for(const row of saved.rows){need(pairs.includes(row.pair)&&!done.has(row.pair)&&sha(row.report)===row.sha,'SIGNATURE_SAVED_HASH');const r=JSON.parse(row.report);need(r.protocol===PROTOCOL&&r.admissionSha256===ADMISSION&&r.pair===row.pair&&r.originalParity&&r.v5Parity&&r.holdoutUsed===false,'SIGNATURE_SAVED_SCOPE');done.add(row.pair);results.push(...r.examples);}
  const progress=()=>({completedPairs:done.size,targetPairs:pairs.length,processedAnnotations:results.length,targetAnnotations:25,signalMatched:results.filter(e=>e.status.startsWith('MATCHED_HUMAN_')).length,quarantined:140,holdoutUsed:false,noPromotion:true,noTrading:true,paidCalls:0});
  const pair=pairs.find(k=>!done.has(k));
  if(!pair){const byStatus={};for(const e of results)byStatus[e.status]=(byStatus[e.status]??0)+1;return {status:'VECTOR_SIGNATURES_COMPLETE',...progress(),byStatus};}
  const p=plans.find(x=>key(x)===pair);need(p,'SIGNATURE_PLAN');
  const reviews=a.reviewCandidates.filter(x=>key(x)===pair);const bounds=historicalTargetFor(p.symbol,p.timeframe);
  for(const r of reviews)need(classify({...r,original:r.originalTime===null?null:{time:r.originalTime},desired:r.desiredTime===null?null:{time:r.desiredTime}},p)==='TRAINING_SCOPE','SIGNATURE_BOUNDARY');
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const isPilot=pair===key(PILOT);
  const rr=isPilot?await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PILOT.protocol]):await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1 AND symbol=$2 AND timeframe=$3',[TRAINING,p.symbol,p.timeframe]);
  need(rr.rowCount===1&&sha(rr.rows[0].report)===rr.rows[0].sha,'SIGNATURE_V5_RECEIPT');
  const old=JSON.parse(rr.rows[0].report);if(isPilot)need(rr.rows[0].sha==='b7eefd18104caa372bb329a0816f9f80f43c919250cd896de5fe62e111be7425','SIGNATURE_PILOT_HASH');else verifyReport(old,p);
  const endMs=bounds.startMs+p.trainingBars*step[p.timeframe];need(old.holdoutStartTime===endMs&&old.trainingBars===p.trainingBars,'SIGNATURE_TRAINING_END');
  const src=await loadHistoricalPeriod(db,{symbol:p.symbol,timeframe:p.timeframe,startMs:bounds.startMs,endMs});
  need(src.barCount===p.trainingBars,'SIGNATURE_BAR_COUNT');
  const ex=extract(src.candles,{priceStep:old.priceStep,intervalMs:step[p.timeframe]},reviews,{warmup:p.warmup});
  const vector=old.comparisons.find(c=>c.channel==='vector');
  need(ex.originalSha256===vector.baseline.eventSha256&&ex.v5Sha256===vector.candidate.eventSha256,'SIGNATURE_EVENT_PARITY');
  await db.query('COMMIT');tx=false;
  const report={protocol:PROTOCOL,admissionSha256:ADMISSION,pair,sourceSequenceSha256:src.sequenceSha256,v5ReportSha256:rr.rows[0].sha,trainingEndExclusive:endMs,originalParity:true,v5Parity:true,holdoutUsed:false,noPromotion:true,noTrading:true,paidCalls:0,examples:ex.examples,descriptiveStatistics:summaries(ex.examples)};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<2*1048576,'SIGNATURE_REPORT_SIZE');
  const sz=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(sz.rows[0].bytes),undefined,Buffer.byteLength(body)).warning)return {status:'VECTOR_SIGNATURES_STORAGE_PAUSED',...progress()};
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_vector_technical_signatures(protocol,admission_sha,pair,report_sha,report) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING pair',[PROTOCOL,ADMISSION,pair,digest,body]);need(ins.rowCount===1,'SIGNATURE_INSERT_CONFLICT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_vector_technical_signatures WHERE protocol=$1 AND admission_sha=$2 AND pair=$3',[PROTOCOL,ADMISSION,pair]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'SIGNATURE_READBACK');
  await db.query('COMMIT');tx=false;done.add(pair);results.push(...ex.examples);
  return {status:'VECTOR_SIGNATURE_PAIR_VERIFIED',pair,reportSha256:digest,...progress()};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261209)')}catch{discard=true;}db.release(discard);}
}

/* Human review expansion, separate from V5 training and old holdout.
 * The earlier held-out dates used here become exploratory, NEVER independent
 * validation of a subsequent human-informed Vector candidate. A fresh prospective
 * protocol after candidate freeze is mandatory. Prior V5 reports are immutable. */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {validateReview} from './call-review-contract.mjs';
import {plans} from './bitunix-v5-training-campaign.mjs';
import {candleMatches,classify} from './vector-human-review-admission.mjs';
import {ADMISSION,PROTOCOL as FIRST,extract,summaries} from './vector-technical-signatures.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {heldAnomalies} from './vendor/cryptojuju-charts/backtest/agents/render/historical-anomaly-registry.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const PROTOCOL='CJ_VECTOR_REVIEW_EXPANSION_EXPLORATORY_V1';
export const POLICY=Object.freeze({noPromotion:true,noTrading:true,paidCalls:0,oldHoldoutIndependentForNewVector:false,freshProspectiveAfterFreezeRequired:true,exploratoryOnly:true,noRawComments:true,noActorIds:true});
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const step={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
const pair=x=>x.symbol+'|'+x.timeframe;
const target=x=>[pair(x),x.direction,x.originalTime??x.desiredTime].join('|');
const sig=x=>JSON.stringify([x.rating,x.originalTime,x.desiredTime]);
export function inventory(rows,prior){
 const used=new Set(prior.map(x=>x.reviewSha256)),seen=new Set(),remaining=[];
 for(const row of rows){
  const r=validateReview(row.payload);need(r.id===row.id&&sha(JSON.stringify(r))===row.sha&&!seen.has(row.sha),'EXPANSION_REVIEW_HASH');
  seen.add(row.sha);if(used.has(row.sha))continue;
  const plan=plans.find(p=>pair(p)===pair(r));need(plan&&classify(r,plan)==='OUTSIDE_APPROVED_TRAINING','EXPANSION_REVIEW_SCOPE');
  remaining.push({reviewSha256:row.sha,symbol:r.symbol,timeframe:r.timeframe,direction:r.direction,rating:r.rating,originalTime:r.original?.time??null,desiredTime:r.desired?.time??null,original:r.original,desired:r.desired,rawStatus:row.status});
 }
 need([...used].every(x=>seen.has(x)),'EXPANSION_PRIOR_MISSING');
 return remaining;
}
export function eligibleRange(r,bounds,warmup){
 const ts=[r.originalTime,r.desiredTime].filter(t=>t!==null).map(t=>t*1000),d=step[r.timeframe];
 if(ts.some(t=>t<bounds.startMs+warmup*d))return 'OUTSIDE_WARMED_ARCHIVE';
 if(ts.some(t=>t>=bounds.endMs))return 'AFTER_VERIFIED_ARCHIVE';
 return 'IN_ARCHIVE';
}
export function deduplicate(reviews,prior){
 const groups=new Map(),old=new Map(prior.map(x=>[target(x),sig(x)]));
 for(const r of reviews){const k=target(r),g=groups.get(k)??[];g.push(r);groups.set(k,g);}
 const out=[];
 for(const [k,g] of groups){
  const signatures=new Set(g.map(sig)),conflict=signatures.size>1||(old.has(k)&&!signatures.has(old.get(k)));
  for(let i=0;i<g.length;i++){const r=g[i];out.push({...r,disposition:conflict?'CONFLICTING_ANNOTATION':old.has(k)||i>0?'DUPLICATE_ANNOTATION':null});}
 }
 return out;
}
const stripped=({original,desired,rawStatus,disposition,...r})=>r;
const count=rows=>{const o={};for(const r of rows)o[r.status]=(o[r.status]??0)+1;return o;};
export async function runReviewExpansion(pool,{approved=false}={}){
 if(!approved)return {status:'VECTOR_REVIEW_EXPANSION_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'VECTOR_REVIEW_EXPANSION_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261210) AS acquired')).rows[0].acquired;if(!locked)return {status:'VECTOR_REVIEW_EXPANSION_BUSY'};
  const a=await db.query('SELECT report,created_at FROM cj_vector_human_review_admission WHERE report_sha=$1',[ADMISSION]);
  need(a.rowCount===1&&sha(a.rows[0].report)===ADMISSION,'EXPANSION_ADMISSION_HASH');
  const base=JSON.parse(a.rows[0].report);need(base.vectorReviews===165&&base.reviewCandidates.length===25&&base.counts.OUTSIDE_APPROVED_TRAINING===140,'EXPANSION_ADMISSION_COUNT');
  const old=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_technical_signatures WHERE protocol=$1 AND admission_sha=$2',[FIRST,ADMISSION]);
  const prior=[];for(const row of old.rows){need(sha(row.report)===row.sha,'EXPANSION_PRIOR_HASH');const r=JSON.parse(row.report);need(r.protocol===FIRST&&r.admissionSha256===ADMISSION&&r.holdoutUsed===false&&r.originalParity===true&&r.v5Parity===true,'EXPANSION_PRIOR_SCOPE');prior.push(...r.examples);}
  need(old.rowCount===3&&prior.length===25&&prior.every(x=>x.status.startsWith('MATCHED_HUMAN_'))&&new Set(prior.map(x=>x.reviewSha256)).size===25,'EXPANSION_PRIOR_COUNT');
  const q=await db.query("SELECT id,payload,trim(payload_sha256) AS sha,status FROM cj_human_call_reviews WHERE payload->>'indicator'='vector' AND received_at<=$1 ORDER BY id LIMIT 166",[a.rows[0].created_at]);
  need(q.rowCount===165,'EXPANSION_SNAPSHOT_COUNT');
  const remaining=deduplicate(inventory(q.rows,base.reviewCandidates),base.reviewCandidates);
  need(remaining.length===140,'EXPANSION_REMAINING_COUNT');
  const inventorySha=sha(JSON.stringify(remaining.map(x=>[x.reviewSha256,x.rawStatus,x.disposition])));
  const pairs=[...new Set(remaining.map(pair))].sort();
  await db.query('CREATE TABLE IF NOT EXISTS cj_vector_review_expansion (protocol text NOT NULL,inventory_sha char(64) NOT NULL,pair text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,inventory_sha,pair))');
  const saved=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_review_expansion WHERE protocol=$1 AND inventory_sha=$2',[PROTOCOL,inventorySha]);
  const done=new Set(),results=[];
  for(const row of saved.rows){need(pairs.includes(row.pair)&&!done.has(row.pair)&&sha(row.report)===row.sha,'EXPANSION_SAVED_HASH');const r=JSON.parse(row.report);need(r.protocol===PROTOCOL&&r.inventorySha256===inventorySha&&r.pair===row.pair&&r.policy.exploratoryOnly===true&&r.policy.freshProspectiveAfterFreezeRequired===true,'EXPANSION_SAVED_SCOPE');const expected=remaining.filter(x=>pair(x)===row.pair).map(x=>x.reviewSha256).sort();need(JSON.stringify(r.examples.map(x=>x.reviewSha256).sort())===JSON.stringify(expected),'EXPANSION_SAVED_INVENTORY');done.add(row.pair);results.push(...r.examples);}
  const progress=()=>({completedPairs:done.size,targetPairs:pairs.length,processedAnnotations:results.length,targetAnnotations:140,original25Preserved:25,signalMatched:results.filter(e=>e.status.startsWith('MATCHED_HUMAN_')).length,byStatus:count(results),...POLICY});
  const k=pairs.find(x=>!done.has(x));if(!k)return {status:'VECTOR_REVIEW_EXPANSION_COMPLETE',...progress()};
  const plan=plans.find(x=>pair(x)===k),bounds=historicalTargetFor(plan.symbol,plan.timeframe),reviews=remaining.filter(x=>pair(x)===k);
  const examples=[],eligible=[];
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  for(const r of reviews){
   const reject=status=>examples.push({...stripped(r),status});
   if(r.rawStatus==='REJECTED'){reject('REJECTED');continue;}if(r.disposition){reject(r.disposition);continue;}
   const coverage=eligibleRange(r,bounds,plan.warmup);
   // Outside the frozen archive still check exact candle and receipt availability.
   const bars=[r.original,r.desired].filter(Boolean),ts=bars.map(b=>b.time*1000);
   const c=await db.query("SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,trim(c.candle_sha256) AS fingerprint,EXISTS(SELECT 1 FROM cj_historical_source_receipts s WHERE s.symbol=c.symbol AND s.timeframe=c.timeframe AND s.raw_sha256=c.original_source_sha256 AND s.start_ms<=c.open_ms AND s.end_ms>c.open_ms AND s.status='VERIFIED_TWO_READS') AS has_receipt FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2 AND c.open_ms=ANY($3::bigint[])",[r.symbol,r.timeframe,ts]);
   if(!bars.every(b=>candleMatches(r,b,c.rows.find(x=>Number(x.open_ms)===b.time*1000)))){reject(coverage==='AFTER_VERIFIED_ARCHIVE'?'AFTER_ARCHIVE_UNVERIFIED_CANDLE':'CANDLE_MISSING_OR_MISMATCH');continue;}
   if(coverage!=='IN_ARCHIVE'){reject(coverage);continue;}
   eligible.push(stripped(r));
  }
  let source=null,originalParity=null;
  if(eligible.length){
   const holds=await heldAnomalies(db,{exchange:'BITUNIX',symbol:plan.symbol,timeframe:plan.timeframe,startMs:bounds.startMs,endMs:bounds.endMs});
   if(holds.length){for(const r of eligible)examples.push({...r,status:'ARCHIVE_ANOMALY_HOLD'});}
   else{
    const src=await loadHistoricalPeriod(db,{symbol:plan.symbol,timeframe:plan.timeframe,...bounds});
    need(src.barCount===plan.bars&&src.sequenceSha256===plan.sourceSequenceSha256,'EXPANSION_ARCHIVE_HASH');
    const z=await db.query('SELECT report_gzip,raw_bytes,report_sha256 FROM cj_multiyear_replay_reports WHERE symbol=$1 AND timeframe=$2 AND period_start_ms=$3 AND period_end_ms=$4 AND engine_version=$5',[plan.symbol,plan.timeframe,bounds.startMs,bounds.endMs,'CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124']);
    need(z.rowCount===1,'EXPANSION_BASELINE_MISSING');const row=z.rows[0],raw=gunzipSync(row.report_gzip,{maxOutputLength:16*1048576});
    need(raw.length===Number(row.raw_bytes)&&sha(raw)===plan.baselineReportSha256&&String(row.report_sha256).trim()===plan.baselineReportSha256,'EXPANSION_BASELINE_HASH');
    const archive=JSON.parse(raw),events=archive.indicators.vector.signals;need(Array.isArray(events),'EXPANSION_BASELINE_EVENTS');
    const ex=extract(src.candles,{priceStep:archive.priceStep,intervalMs:step[plan.timeframe]},eligible,{warmup:plan.warmup});
    const eventHash=createHash('sha256');for(const e of events)eventHash.update(JSON.stringify(e)+'\n');
    need(ex.originalSha256===eventHash.digest('hex'),'EXPANSION_ORIGINAL_PARITY');
    source={sequenceSha256:src.sequenceSha256,baselineSha256:plan.baselineReportSha256,v5ExploratoryEventSha256:ex.v5Sha256};originalParity=true;
    examples.push(...ex.examples);
   }
  }
  need(examples.length===reviews.length&&new Set(examples.map(x=>x.reviewSha256)).size===reviews.length,'EXPANSION_PAIR_COUNT');
  await db.query('COMMIT');tx=false;
  const report={protocol:PROTOCOL,inventorySha256:inventorySha,admissionSha256:ADMISSION,pair:k,policy:POLICY,source,originalParity,examples,descriptiveStatistics:summaries(examples)};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<2*1048576,'EXPANSION_REPORT_SIZE');
  const sz=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(sz.rows[0].bytes),undefined,Buffer.byteLength(body)).warning)return {status:'VECTOR_REVIEW_EXPANSION_STORAGE_PAUSED',...progress()};
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_vector_review_expansion(protocol,inventory_sha,pair,report_sha,report) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING pair',[PROTOCOL,inventorySha,k,digest,body]);need(ins.rowCount===1,'EXPANSION_INSERT_CONFLICT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_vector_review_expansion WHERE protocol=$1 AND inventory_sha=$2 AND pair=$3',[PROTOCOL,inventorySha,k]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'EXPANSION_READBACK');
  await db.query('COMMIT');tx=false;done.add(k);results.push(...examples);
  return {status:'VECTOR_REVIEW_EXPANSION_PAIR_VERIFIED',pair:k,reportSha256:digest,pairStatus:count(examples),...progress()};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261210)')}catch{discard=true;}db.release(discard);}
}

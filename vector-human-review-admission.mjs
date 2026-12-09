/* Internal human-feedback admission audit. No raw comments/actor IDs in reports,
 * no external model calls, no holdout features, no production indicator changes. */
import {createHash} from 'node:crypto';
import {validateReview} from './call-review-contract.mjs';
import {plans as trainingPlans,verifyReport} from './bitunix-v5-training-campaign.mjs';
import {PLAN as PILOT} from './bitunix-v5-training-pilot.mjs';
import {plans as descriptivePlans,PROTOCOL as DESCRIPTIVE} from './v5-cross-exchange-expansion.mjs';
import {historicalTargetFor} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {heldAnomalies} from './vendor/cryptojuju-charts/backtest/agents/render/historical-anomaly-registry.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
export const VERSION='CJ_VECTOR_HUMAN_REVIEW_ADMISSION_V1';
const TF={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
const key=x=>x.symbol+'|'+x.timeframe;
const values=b=>[b.open,b.high,b.low,b.close,b.volume];
const ratings=['excellent','early','late','wrong','move','missing'];
const tally=(obj,k)=>obj[k]=(obj[k]??0)+1;
export function classify(record,plan){
 const times=[record.original,record.desired].filter(Boolean).map(b=>b.time*1000);
 const step=TF[record.timeframe],start=historicalTargetFor(record.symbol,record.timeframe).startMs,end=start+plan.trainingBars*step;
 if(times.some(t=>t<start))return 'BEFORE_APPROVED_TRAINING';
 if(times.some(t=>t>=end))return 'OUTSIDE_APPROVED_TRAINING';
 if(times.some(t=>t<start+plan.warmup*step))return 'WARMUP_EXCLUDED';
 return 'TRAINING_SCOPE';
}
export function candleMatches(record,b,row){
 if(!row)return false;
 const t=b.time*1000,vals=[row.open_price,row.high_price,row.low_price,row.close_price,row.volume].map(Number);
 return Number(row.open_ms)===t&&row.has_receipt===true&&vals.every(Number.isFinite)&&vals.every((v,i)=>v===values(b)[i])&&row.fingerprint===sha(JSON.stringify([record.symbol,record.timeframe,t,...vals]));
}
export function summarizeComparisons(reports){
 const groups={};
 for(const {group,report} of reports){
  for(const c of report.comparisons){
   const k=group+'|'+report.plan?.timeframe;
   const tf=report.plan?.timeframe??report.timeframe;
   const gkey=[group,tf,c.channel].join('|');
   const g=groups[gkey]??={group,timeframe:tf,channel:c.channel,pairs:0,precisionComparable:0,precisionDeltaSum:0,precisionWins:0,netComparable:0,netDeltaSum:0,netWins:0,matchedDelta:0};
   g.pairs++;
   const a=c.baseline.metrics??c.baseline,b=c.candidate.metrics??c.candidate;
   const p=a.precisionPct??a.matchPct,q=b.precisionPct??b.matchPct;
   if(Number.isFinite(p)&&Number.isFinite(q)){g.precisionComparable++;g.precisionDeltaSum+=q-p;g.precisionWins+=Number(q>p);}
   const x=c.baseline.simulations?.[1]?.meanNetBps??c.simulations?.baseline?.[1]?.meanNetBps,y=c.candidate.simulations?.[1]?.meanNetBps??c.simulations?.candidate?.[1]?.meanNetBps;
   if(Number.isFinite(x)&&Number.isFinite(y)){g.netComparable++;g.netDeltaSum+=y-x;g.netWins+=Number(y>x);}
   need(Number.isFinite(a.matched)&&Number.isFinite(b.matched),'V5_METRICS');g.matchedDelta+=b.matched-a.matched;
  }
 }
 return Object.values(groups).map(({precisionDeltaSum,netDeltaSum,...g})=>({...g,meanPrecisionDeltaPp:g.precisionComparable?precisionDeltaSum/g.precisionComparable:null,meanNetDeltaBps:g.netComparable?netDeltaSum/g.netComparable:null}));
}
export async function readEvidence(pool){
 const db=await pool.connect();
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const reports=[],seen=new Set();
  const add=(row,group,plan)=>{need(sha(row.report)===row.sha,'V5_REPORT_HASH');const report=JSON.parse(row.report);need(report.comparisons?.length===5&&report.noPromotion===true&&report.noTrading===true,'V5_REPORT_SCOPE');if(plan)verifyReport(report,plan);const k=[group,report.plan?.symbol??report.symbol,report.plan?.timeframe??report.timeframe].join('|');need(!seen.has(k),'V5_REPORT_DUPLICATE');seen.add(k);reports.push({group,report});};
  const p=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PILOT.protocol]);
  need(p.rowCount===1&&p.rows[0].sha==='b7eefd18104caa372bb329a0816f9f80f43c919250cd896de5fe62e111be7425','V5_PILOT_RECEIPT');add(p.rows[0],'BITUNIX_TRAINING');
  const q=await db.query('SELECT symbol,timeframe,trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1',[trainingPlans[0].protocol]);
  need(q.rowCount===24,'V5_TRAINING_COUNT');for(const row of q.rows){const plan=trainingPlans.find(x=>key(x)===key(row));need(plan,'V5_TRAINING_PLAN');add(row,'BITUNIX_TRAINING',plan);}
  const d=await db.query('SELECT exchange,symbol,timeframe,trim(report_sha) AS sha,report FROM cj_v5_cross_exchange_descriptive WHERE protocol=$1',[DESCRIPTIVE]);
  need(d.rowCount===100,'V5_DESCRIPTIVE_COUNT');for(const row of d.rows){const plan=descriptivePlans.find(x=>x.exchange===row.exchange&&key(x)===key(row)),r=JSON.parse(row.report);need(plan&&r.protocol===DESCRIPTIVE&&r.status==='V5_DESCRIPTIVE_CASE_VERIFIED'&&r.exchange===row.exchange&&r.symbol===row.symbol&&r.timeframe===row.timeframe&&r.bars===plan.bars&&r.noSelection===true&&r.noTrainingExport===true,'V5_DESCRIPTIVE_SCOPE');add(row,row.exchange+'_DESCRIPTIVE');}
  need(seen.size===125,'V5_TOTAL_COUNT');
  const groups=summarizeComparisons(reports);
  const totals=await db.query("SELECT payload->>'indicator' AS indicator,count(*)::int AS n FROM cj_human_call_reviews GROUP BY 1");
  const total=totals.rows.reduce((n,r)=>n+r.n,0),vectorCount=totals.rows.find(r=>r.indicator==='vector')?.n??0;
  // Read bounded vector annotations only. Ignore free-text comments and actor
  // in outputs. Other indicators are counted, not exported.
  need(vectorCount<=2000,'VECTOR_REVIEW_BATCH_LIMIT');
  const reviews=await db.query("SELECT id,payload,trim(payload_sha256) AS sha,status FROM cj_human_call_reviews WHERE payload->>'indicator'='vector' ORDER BY id LIMIT 2001");
  need(reviews.rowCount===vectorCount,'VECTOR_REVIEW_COUNT');
  const counts={},byRating={},byPair={},byStatus={},examples=[],seenTargets=new Map(),conflicts=new Set();
  for(const row of reviews.rows){
   tally(byStatus,row.status);
   let r;try{r=validateReview(row.payload);need(r.id===row.id&&sha(JSON.stringify(r))===row.sha,'REVIEW_SHA');}catch{tally(counts,'INVALID_PAYLOAD');continue;}
   tally(byRating,r.rating);tally(byPair,key(r));
   if(row.status==='REJECTED'){tally(counts,'REJECTED');continue;}
   const plan=trainingPlans.find(x=>key(x)===key(r));need(plan,'REVIEW_PLAN');
   const scope=classify(r,plan);if(scope!=='TRAINING_SCOPE'){tally(counts,scope);continue;}
   const bars=[r.original,r.desired].filter(Boolean),ts=bars.map(b=>b.time*1000);
   const holds=await heldAnomalies(db,{exchange:'BITUNIX',symbol:r.symbol,timeframe:r.timeframe,startMs:Math.min(...ts),endMs:Math.max(...ts)+TF[r.timeframe]});
   if(holds.length){tally(counts,'ANOMALY_HOLD');continue;}
   const c=await db.query("SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,trim(c.candle_sha256) AS fingerprint,EXISTS(SELECT 1 FROM cj_historical_source_receipts s WHERE s.symbol=c.symbol AND s.timeframe=c.timeframe AND s.raw_sha256=c.original_source_sha256 AND s.start_ms<=c.open_ms AND s.end_ms>c.open_ms AND s.status='VERIFIED_TWO_READS') AS has_receipt FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2 AND c.open_ms=ANY($3::bigint[])",[r.symbol,r.timeframe,ts]);
   if(!bars.every(b=>candleMatches(r,b,c.rows.find(x=>Number(x.open_ms)===b.time*1000)))){tally(counts,'CANDLE_MISSING_OR_MISMATCH');continue;}
   const target=key(r)+'|'+r.direction+'|'+(r.original??r.desired).time;
   const signature=JSON.stringify([r.rating,r.original?.time??null,r.desired?.time??null]);
   const prior=seenTargets.get(target);
   if(prior){if(prior.signature!==signature)conflicts.add(target);tally(counts,'DUPLICATE_OR_CONFLICT');continue;}
   seenTargets.set(target,{signature});
   examples.push({target,reviewSha256:row.sha,symbol:r.symbol,timeframe:r.timeframe,direction:r.direction,rating:r.rating,originalTime:r.original?.time??null,desiredTime:r.desired?.time??null,source:'HUMAN_REPORTED',status:'CANDLE_MATCHED_NOT_SIGNAL_VERIFIED'});
   tally(counts,'CANDLE_MATCHED');
  }
  const candidates=examples.filter(x=>!conflicts.has(x.target)).map(({target,...e})=>e);
  await db.query('COMMIT');
  return {status:'VECTOR_HUMAN_REVIEW_ADMISSION_VERIFIED',protocol:VERSION,v5Pairs:125,v5Comparisons:625,groups,totalReviews:total,vectorReviews:vectorCount,byRating,byPair,byStatus,counts,conflictingTargets:conflicts.size,eligibleForSignalAudit:candidates.length,reviewCandidates:candidates,holdoutUsed:false,rawCommentsExported:false,actorIdsExported:false,paidCalls:0,noPromotion:true,noTrading:true,limitations:'Human reported labels; candle match alone does not establish exact signal parity. Descriptive Binance and Bitunix cohort2 not eligible for selection. No feature generation or training yet.'};
 }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
}
export async function archiveEvidence(pool){
 const report=await readEvidence(pool),body=JSON.stringify(report),digest=sha(body);
 need(Buffer.byteLength(body)<2*1048576,'REVIEW_REPORT_LIMIT');
 const db=await pool.connect();try{
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(Number(size.rows[0].bytes)+Buffer.byteLength(body)<7000000000,'REVIEW_STORAGE_LIMIT');
  await db.query('BEGIN');
  await db.query('CREATE TABLE IF NOT EXISTS cj_vector_human_review_admission (report_sha char(64) PRIMARY KEY,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now())');
  await db.query('INSERT INTO cj_vector_human_review_admission(report_sha,report) VALUES($1,$2) ON CONFLICT DO NOTHING',[digest,body]);
  const back=await db.query('SELECT report FROM cj_vector_human_review_admission WHERE report_sha=$1',[digest]);need(back.rowCount===1&&back.rows[0].report===body,'REVIEW_ARCHIVE_READBACK');
  await db.query('COMMIT');
  const {reviewCandidates,groups,...summary}=report;return {...summary,reportSha256:digest,vectorGroups:groups.filter(g=>g.channel==='vector'),allIndicatorGroups:groups.length};
 }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
}

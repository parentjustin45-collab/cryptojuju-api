/* Read-only triage of the three immutable expansion mismatches.
 * A nearby event is evidence of timing difference, not proof of root cause.
 * No label admission, no promotion, no public endpoint, no paid calls. */
import {createHash} from 'node:crypto';
import {validateReview} from './call-review-contract.mjs';
export const PROTOCOL='CJ_VECTOR_SIGNAL_MISMATCH_DIAGNOSTIC_V1';
const PRIOR='CJ_VECTOR_REVIEW_EXPANSION_EXPLORATORY_V1';
const ADMISSION='5ac6ad17fae666f65858c918a4e40b2d091dc8c6d00e118544889845059bc8a3';
const STEP={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
export function diagnoseWindow(e){
 const step=STEP[e.timeframe],t=e.originalTime*1000,side=e.direction.toLowerCase(),w=e.original;
 need(step&&Number.isSafeInteger(t)&&['long','short'].includes(side)&&Array.isArray(w)&&w.length===6,'MISMATCH_WINDOW');
 need(w.every((x,i)=>x.time===t-(5-i)*step&&Array.isArray(x.originalEvents?.vector)&&Array.isArray(x.v5VectorEvents)&&x.features&&typeof x.features==='object'),'MISMATCH_WINDOW_SCOPE');
 const at=w.at(-1),same=x=>x.side===side;
 need(!at.originalEvents.vector.some(same),'MISMATCH_NO_LONGER_REPRODUCIBLE');
 const prior=w.slice(0,-1).flatMap(x=>x.originalEvents.vector.filter(same).map(event=>({time:x.time,barsBefore:(t-x.time)/step,tag:event.tag??null})));
 const f=at.features;
 return {classification:at.originalEvents.vector.length?'OTHER_DIRECTION_AT_ANNOTATED_CANDLE':'NO_ORIGINAL_EVENT_AT_ANNOTATED_CANDLE',originalEvents:at.originalEvents.vector,v5Events:at.v5VectorEvents,v5SameDirection:at.v5VectorEvents.some(same),priorSameDirectionEvents:prior,technicalState:Object.fromEntries(['priorVectorDirection','vectorDirection','vectorVolumeRatio','vectorSpreadRatio','rangeAtr','bodyRatio','bullStrength','bearStrength','vectorCommon','rsi14','stochRsi','momentumComposite'].map(k=>[k,Number.isFinite(f[k])?f[k]:null])),rootCause:'UNRESOLVED',requiresExactBrowserBuildAndHistoryReplay:true};
}
export function candleEvidence(r,b,row){
 if(!b||!row)return false;
 const t=b.time*1000,v=[row.open_price,row.high_price,row.low_price,row.close_price,row.volume].map(Number);
 return row.has_receipt===true&&Number(row.open_ms)===t&&v.every((x,i)=>Number.isFinite(x)&&x===[b.open,b.high,b.low,b.close,b.volume][i])&&row.fingerprint===sha(JSON.stringify([r.symbol,r.timeframe,t,...v]));
}
export async function runMismatchDiagnostic(pool,{approved=false}={}){
 if(!approved)return {status:'VECTOR_MISMATCH_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'VECTOR_MISMATCH_MEMORY_PAUSED'};
 const db=await pool.connect();let tx=false;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const a=await db.query('SELECT pair,trim(inventory_sha) AS inventory,trim(report_sha) AS sha,report FROM cj_vector_review_expansion WHERE protocol=$1 ORDER BY pair',[PRIOR]);
  need(a.rowCount===13&&new Set(a.rows.map(r=>r.inventory)).size===1,'MISMATCH_PRIOR_INVENTORY');
  const examples=[],pairs=new Set();
  for(const row of a.rows){
   need(sha(row.report)===row.sha&&!pairs.has(row.pair),'MISMATCH_PRIOR_HASH');pairs.add(row.pair);
   const p=JSON.parse(row.report);
   need(p.protocol===PRIOR&&p.inventorySha256===row.inventory&&p.admissionSha256===ADMISSION&&p.pair===row.pair&&p.policy?.exploratoryOnly===true&&Array.isArray(p.examples)&&p.examples.every(e=>e.symbol+'|'+e.timeframe===row.pair),'MISMATCH_PRIOR_SCOPE');
   for(const e of p.examples){if(e.status==='ORIGINAL_SIGNAL_MISMATCH')need(p.originalParity===true&&/^[a-f0-9]{64}$/.test(p.source?.sequenceSha256??'')&&/^[a-f0-9]{64}$/.test(p.source?.baselineSha256??''),'MISMATCH_BASELINE_PARITY');examples.push({e,reportSha256:row.sha,source:p.source});}
  }
  need(examples.length===140&&new Set(examples.map(x=>x.e.reviewSha256)).size===140&&examples.filter(x=>x.e.status.startsWith('MATCHED_HUMAN_')).length===62&&examples.filter(x=>x.e.status==='AFTER_VERIFIED_ARCHIVE').length===75,'MISMATCH_PRIOR_COUNTS');
  const targets=examples.filter(x=>x.e.status==='ORIGINAL_SIGNAL_MISMATCH');need(targets.length===3,'MISMATCH_TARGET_COUNT');
  const cases=[];
  for(const {e,reportSha256,source} of targets){
   const q=await db.query('SELECT payload FROM cj_human_call_reviews WHERE payload_sha256=$1',[e.reviewSha256]);
   need(q.rowCount===1,'MISMATCH_ANNOTATION_MISSING');const r=validateReview(q.rows[0].payload);
   need(sha(JSON.stringify(r))===e.reviewSha256&&r.indicator==='vector'&&r.symbol===e.symbol&&r.timeframe===e.timeframe&&r.direction===e.direction&&r.rating===e.rating&&r.original?.time===e.originalTime&&(r.desired?.time??null)===e.desiredTime,'MISMATCH_ANNOTATION_SCOPE');
   const bars=[r.original,r.desired].filter(Boolean);
   const c=await db.query("SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,trim(c.candle_sha256) AS fingerprint,EXISTS(SELECT 1 FROM cj_historical_source_receipts s WHERE s.symbol=c.symbol AND s.timeframe=c.timeframe AND s.raw_sha256=c.original_source_sha256 AND s.start_ms<=c.open_ms AND s.end_ms>c.open_ms AND s.status='VERIFIED_TWO_READS') AS has_receipt FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2 AND c.open_ms=ANY($3::bigint[])",[r.symbol,r.timeframe,bars.map(b=>b.time*1000)]);
   const matches=bars.every(b=>candleEvidence(r,b,c.rows.find(x=>Number(x.open_ms)===b.time*1000)));
   cases.push({reviewSha256:e.reviewSha256,reportSha256,sourceSequenceSha256:source.sequenceSha256,baselineSha256:source.baselineSha256,symbol:r.symbol,timeframe:r.timeframe,direction:r.direction,rating:r.rating,originalTimeUtc:new Date(e.originalTime*1000).toISOString(),desiredTimeUtc:e.desiredTime===null?null:new Date(e.desiredTime*1000).toISOString(),browserBuildSha256:r.buildSha256,indicatorVersion:r.indicatorVersion,ohlcvVerified:matches,...(matches?diagnoseWindow(e):{classification:'CURRENT_CANDLE_EVIDENCE_MISMATCH',rootCause:'UNRESOLVED'})});
  }
  await db.query('COMMIT');tx=false;
  const body={protocol:PROTOCOL,status:'VECTOR_MISMATCH_TRIAGE_COMPLETE',cases,diagnosed:cases.length,rootCausesProven:0,previousSignaturesPreserved:87,postArchiveUntouched:75,readOnly:true,noPromotion:true,noTrading:true,paidCalls:0};
  return {...body,reportSha256:sha(JSON.stringify(body))};
 }catch(e){if(tx)await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}

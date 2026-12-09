/* Post-frozen-archive research only. One pair per existing idle slot.
 * Immutable previous reports; no new training or promotion. */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {plans} from './bitunix-v5-training-campaign.mjs';
import {extract,summaries,ADMISSION} from './vector-technical-signatures.mjs';
import {inspectRows,planRanges,END} from './vector-post-archive-preflight.mjs';
import {validateReview} from './call-review-contract.mjs';
import {candleMatches} from './vector-human-review-admission.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {heldAnomalies} from './vendor/cryptojuju-charts/backtest/agents/render/historical-anomaly-registry.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const PROTOCOL='CJ_VECTOR_POST_ARCHIVE_SIGNATURES_V1';
const PRIOR='CJ_VECTOR_REVIEW_EXPANSION_EXPLORATORY_V1';
const INVENTORY='4a00d37028880836702c5af1a1563fafbb1069eab0da91dd60720fd126598889';
const EXPECTED=Object.freeze({
 'BTCUSDT|15m':[863,'0b4ce0e2fc78fe51e7207b1ebd4e7e2724a30ff43c3c663dc2d9cf866273e74c'],
 'BTCUSDT|30m':[341,'15439f0dc641cbe81da49873ef6c3386608d247129da1311e68200b2145a0f4a'],
 'ETHUSDT|15m':[825,'97913b3070307cff0fb600928a2445b6d4f1cbb356478aa2504bd674b10491fd'],
 'ETHUSDT|30m':[402,'f590ed1d4a02f57ea96cd487e1c3efe516f7b68874349452a3496f0944f2a528'],
 'BTCUSDT|1h':[166,'2c1f0290fe2e46487344a216eaf2f4695230997c3c4eff68c9af3ea9f9e672f5'],
 'BTCUSDT|4h':[41,'5b511ce5c9e9616c26224c05386f46e9746b950dc37148ec89b4bb88b9bfcc5c'],
 'ETHUSDT|1h':[204,'fa0f737ac6c00f7dc15bb68598b8cb753a150a5132f798c78cb5f4b63fd4af3d'],
 'ETHUSDT|4h':[40,'01771de722de22e3d9230b68c2b8ef2292a762c4023b9facd5558ee447c46deb'],
 'SOLUSDT|1h':[165,'4663b0adf5d1233c0a841f518778969a8c00ef6c1c38b23de56179de3d9c2c4c'],
 'SOLUSDT|4h':[10,'a6cbd33dd05dad9371206294bef57520898aac291ac860ae30991856a190e1d5']
});
export const POLICY=Object.freeze({exploratoryOnly:true,freshProspectiveAfterFreezeRequired:true,noPromotion:true,noTrading:true,paidCalls:0,noRawComments:true,noActorIds:true});
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const key=x=>x.symbol+'|'+x.timeframe;
const count=xs=>{const o={};for(const x of xs)o[x.status]=(o[x.status]??0)+1;return o;};
const ids=xs=>JSON.stringify(xs.map(x=>x.reviewSha256).sort());
export function verifyExtension(range,rows){
 const p=EXPECTED[range.pair],q=inspectRows(range,rows);
 need(p&&range.expectedBars===p[0]&&q.verified===p[0]&&!q.missing&&!q.unverified&&q.extensionSequenceSha256===p[1],'POST_SIGNATURE_EXTENSION_HASH');
 return q.extensionSequenceSha256;
}
export function verifySaved(row,range,targets){
 need(sha(row.report)===row.sha,'POST_SIGNATURE_SAVED_HASH');
 const p=JSON.parse(row.report),expected=EXPECTED[range.pair],plan=plans.find(x=>key(x)===range.pair);
 need(p.protocol===PROTOCOL&&p.inventorySha256===INVENTORY&&p.pair===range.pair&&p.prefixParity===true&&p.source?.extensionSequenceSha256===expected[1]&&p.source?.prefixSequenceSha256===plan.sourceSequenceSha256&&p.source?.baselineSha256===plan.baselineReportSha256&&p.policy?.noPromotion===true&&p.policy?.exploratoryOnly===true&&p.policy?.freshProspectiveAfterFreezeRequired===true&&ids(p.examples)===ids(targets),'POST_SIGNATURE_SAVED_SCOPE');
 return p;
}
const SELECT="SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,trim(c.candle_sha256) AS fingerprint,EXISTS(SELECT 1 FROM cj_historical_source_receipts s WHERE s.symbol=c.symbol AND s.timeframe=c.timeframe AND s.raw_sha256=c.original_source_sha256 AND s.start_ms<=c.open_ms AND s.end_ms>c.open_ms AND s.status='VERIFIED_TWO_READS') AS has_receipt FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2";
export async function runPostArchiveSignatures(pool,{approved=false}={}){
 if(!approved)return {status:'POST_SIGNATURE_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'POST_SIGNATURE_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261211) AS acquired')).rows[0].acquired;if(!locked)return {status:'POST_SIGNATURE_BUSY'};
  await db.query('CREATE TABLE IF NOT EXISTS cj_vector_post_archive_signatures (protocol text NOT NULL,inventory_sha char(64) NOT NULL,pair text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,inventory_sha,pair))');
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const a=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_review_expansion WHERE protocol=$1 AND inventory_sha=$2 ORDER BY pair',[PRIOR,INVENTORY]);
  need(a.rowCount===13&&new Set(a.rows.map(x=>x.pair)).size===13,'POST_SIGNATURE_PRIOR_COUNT');
  const all=[];
  for(const r of a.rows){need(sha(r.report)===r.sha,'POST_SIGNATURE_PRIOR_HASH');const p=JSON.parse(r.report);need(p.protocol===PRIOR&&p.inventorySha256===INVENTORY&&p.admissionSha256===ADMISSION&&p.pair===r.pair&&p.policy?.exploratoryOnly===true&&p.examples.every(x=>key(x)===r.pair),'POST_SIGNATURE_PRIOR_SCOPE');all.push(...p.examples);}
  const targets=all.filter(x=>x.status==='AFTER_VERIFIED_ARCHIVE');
  need(all.length===140&&new Set(all.map(x=>x.reviewSha256)).size===140&&targets.length===75&&all.filter(x=>x.status.startsWith('MATCHED_HUMAN_')).length===62&&all.filter(x=>x.status==='ORIGINAL_SIGNAL_MISMATCH').length===3,'POST_SIGNATURE_INVENTORY');
  const ranges=planRanges(targets),done=new Set(),results=[];
  need(ranges.length===10&&ranges.every(x=>EXPECTED[x.pair]?.[0]===x.expectedBars)&&ranges.reduce((n,x)=>n+x.expectedBars,0)===3057,'POST_SIGNATURE_RANGE_COUNT');
  const saved=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_post_archive_signatures WHERE protocol=$1 AND inventory_sha=$2',[PROTOCOL,INVENTORY]);
  for(const r of saved.rows){const range=ranges.find(x=>x.pair===r.pair);need(range&&!done.has(r.pair),'POST_SIGNATURE_SAVED_PAIR');const p=verifySaved(r,range,targets.filter(x=>key(x)===r.pair));done.add(r.pair);results.push(...p.examples);}
  const progress=()=>({completedPairs:done.size,targetPairs:10,processedAnnotations:results.length,targetAnnotations:75,signalMatched:results.filter(x=>x.status.startsWith('MATCHED_HUMAN_')).length,byStatus:count(results),previousSignaturesPreserved:87,...POLICY});
  const range=ranges.find(x=>!done.has(x.pair));
  if(!range){await db.query('COMMIT');tx=false;return {status:'POST_SIGNATURE_COMPLETE',...progress()};}
  const plan=plans.find(x=>key(x)===range.pair),reviews=targets.filter(x=>key(x)===range.pair);
  need(plan,'POST_SIGNATURE_PLAN');const bounds=historicalTargetFor(plan.symbol,plan.timeframe);
  need(bounds.endMs===END&&range.startMs===END,'POST_SIGNATURE_BOUNDARY');
  const holds=await heldAnomalies(db,{exchange:'BITUNIX',symbol:plan.symbol,timeframe:plan.timeframe,startMs:bounds.startMs,endMs:range.endMs});need(!holds.length,'POST_SIGNATURE_ANOMALY_HOLD');
  const src=await loadHistoricalPeriod(db,{symbol:plan.symbol,timeframe:plan.timeframe,...bounds});
  need(src.barCount===plan.bars&&src.sequenceSha256===plan.sourceSequenceSha256,'POST_SIGNATURE_PREFIX_HASH');
  const z=await db.query('SELECT report_gzip,raw_bytes,report_sha256 FROM cj_multiyear_replay_reports WHERE symbol=$1 AND timeframe=$2 AND period_start_ms=$3 AND period_end_ms=$4 AND engine_version=$5',[plan.symbol,plan.timeframe,bounds.startMs,bounds.endMs,'CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124']);
  need(z.rowCount===1,'POST_SIGNATURE_BASELINE');const raw=gunzipSync(z.rows[0].report_gzip,{maxOutputLength:16*1048576});
  need(raw.length===Number(z.rows[0].raw_bytes)&&sha(raw)===plan.baselineReportSha256&&String(z.rows[0].report_sha256).trim()===plan.baselineReportSha256,'POST_SIGNATURE_BASELINE_HASH');
  const archive=JSON.parse(raw),events=archive.indicators.vector.signals;need(Array.isArray(events),'POST_SIGNATURE_EVENTS');const h=createHash('sha256');for(const e of events)h.update(JSON.stringify(e)+'\n');
  const tail=(await db.query(SELECT+' AND c.open_ms >= $3 AND c.open_ms < $4 ORDER BY c.open_ms',[plan.symbol,plan.timeframe,END,range.endMs])).rows;
  const extensionHash=verifyExtension(range,tail);
  for(const e of reviews){const r=await db.query('SELECT payload FROM cj_human_call_reviews WHERE payload_sha256=$1',[e.reviewSha256]);need(r.rowCount===1,'POST_SIGNATURE_REVIEW_MISSING');const p=validateReview(r.rows[0].payload);
   need(sha(JSON.stringify(p))===e.reviewSha256&&p.indicator==='vector'&&key(p)===range.pair&&p.rating===e.rating&&p.direction===e.direction&&(p.original?.time??null)===e.originalTime&&(p.desired?.time??null)===e.desiredTime,'POST_SIGNATURE_REVIEW_SCOPE');
   const bars=[p.original,p.desired].filter(Boolean),c=await db.query(SELECT+' AND c.open_ms=ANY($3::bigint[])',[p.symbol,p.timeframe,bars.map(b=>b.time*1000)]);need(bars.every(b=>candleMatches(p,b,c.rows.find(x=>Number(x.open_ms)===b.time*1000))),'POST_SIGNATURE_CANDLE');
  }
  const prefixBars=src.candles.length;
  for(const r of tail)src.candles.push({time:Number(r.open_ms),open:Number(r.open_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.close_price),volume:Number(r.volume)});
  const ex=extract(src.candles,{priceStep:archive.priceStep,intervalMs:src.historyWindow.intervalMs},reviews.map(({status,...r})=>r),{warmup:plan.warmup,prefixBars});
  need(ex.prefixOriginalSha256===h.digest('hex'),'POST_SIGNATURE_PREFIX_EVENT_PARITY');
  need(ids(ex.examples)===ids(reviews),'POST_SIGNATURE_RESULT_COUNT');
  await db.query('COMMIT');tx=false;
  const report={protocol:PROTOCOL,inventorySha256:INVENTORY,pair:range.pair,policy:POLICY,prefixParity:true,source:{prefixSequenceSha256:src.sequenceSha256,baselineSha256:plan.baselineReportSha256,extensionSequenceSha256:extensionHash,prefixOriginalEventSha256:ex.prefixOriginalSha256,extendedOriginalEventSha256:ex.originalSha256,extendedV5EventSha256:ex.v5Sha256},examples:ex.examples,descriptiveStatistics:summaries(ex.examples)};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<2*1048576,'POST_SIGNATURE_REPORT_SIZE');
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(size.rows[0].bytes),undefined,Buffer.byteLength(body)).warning)return {status:'POST_SIGNATURE_STORAGE_PAUSED',...progress()};
  await db.query('BEGIN');tx=true;const ins=await db.query('INSERT INTO cj_vector_post_archive_signatures(protocol,inventory_sha,pair,report_sha,report) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING pair',[PROTOCOL,INVENTORY,range.pair,digest,body]);need(ins.rowCount===1,'POST_SIGNATURE_INSERT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_vector_post_archive_signatures WHERE protocol=$1 AND inventory_sha=$2 AND pair=$3',[PROTOCOL,INVENTORY,range.pair]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'POST_SIGNATURE_READBACK');
  await db.query('COMMIT');tx=false;done.add(range.pair);results.push(...ex.examples);
  return {status:'POST_SIGNATURE_PAIR_VERIFIED',pair:range.pair,reportSha256:digest,pairStatus:count(ex.examples),...progress()};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261211)')}catch{discard=true;}db.release(discard);}
}

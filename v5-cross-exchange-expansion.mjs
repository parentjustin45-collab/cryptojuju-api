/* Frozen V5 expansion: 75 Binance + 25 new Bitunix pairs, descriptive only.
 * Existing 25 Bitunix training pairs remain untouched. No training/selection,
 * no trade, no extra scheduler. All prices read from verified archive receipts. */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createFrozenStream,createTradeStream} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
import {createExperimentalPolicy} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {createCompactPivotObserver} from './vendor/cryptojuju-charts/backtest/agents/render/historical-segmented-pivot-compact.mjs';
import {PROTOCOL as COSTS} from './vendor/cryptojuju-charts/backtest/agents/render/prospective-validation.mjs';
import {campaignCases,readCanonicalArchive,observedPriceStep} from './vendor/cryptojuju-charts/backtest/agents/render/binance-baseline-campaign.mjs';
import {verifyReport} from './binance-baseline-quality.mjs';
import {expansionWindows,olderExpansionWindows,VERSION as REGULAR,OLDER_VERSION as OLDER} from './vendor/cryptojuju-charts/backtest/agents/render/level6-expansion-worker.mjs';
import {CANDIDATES,RANGE,EXPANSION_LISTING_MS,planCandidate} from './vendor/cryptojuju-charts/backtest/agents/render/level6-expansion-plan.mjs';
import {verifyAuditRows} from './vendor/cryptojuju-charts/backtest/agents/render/historical-integrity-audit.mjs';
import {heldAnomalies} from './vendor/cryptojuju-charts/backtest/agents/render/historical-anomaly-registry.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const PROTOCOL='CJ_V5_CROSS_EXCHANGE_DESCRIPTIVE_20261207';
const TF={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
const CH=['vector','momentum','speed','cipher','frank_cross','frank_divergence'],COMPARE=CH.filter(c=>c!=='frank_cross');
const key=p=>p.exchange+'|'+p.symbol+'|'+p.timeframe;
const manifest=JSON.parse(await readFile(new URL('./research/binance-baseline-receipts-2026-12-07.json',import.meta.url)));
const candidates=CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS}));
const preflight={admissionReady:true,closedLoop:true,projection:{withinGuard:true},candidates,expectedNewBars:candidates.flatMap(c=>c.targets).reduce((n,t)=>n+t.expectedBars,0)};
const windows=[...olderExpansionWindows(preflight).map(x=>({...x,protocol:OLDER})),...expansionWindows(preflight).map(x=>({...x,protocol:REGULAR}))];
need(windows.length===1630&&windows.reduce((n,x)=>n+x.bars,0)===770360,'V5_BITUNIX_INVENTORY');
const binance=campaignCases().map(c=>({...c,exchange:'BINANCE_UM',baselineReceipt:manifest.cases.find(x=>x.symbol===c.symbol&&x.timeframe===c.timeframe)}));
const bitunix=CANDIDATES.flatMap(symbol=>Object.entries(TF).map(([timeframe,intervalMs])=>{
 const archives=windows.filter(x=>x.symbol===symbol&&x.timeframe===timeframe).sort((a,b)=>a.startMs-b.startMs);
 const startMs=archives[0].startMs,endMs=archives.at(-1).endMs,bars=archives.reduce((n,x)=>n+x.bars,0);
 need(endMs===RANGE.endMs&&bars===(endMs-startMs)/intervalMs&&archives.every((x,i)=>!i||archives[i-1].endMs===x.startMs),'V5_BITUNIX_PLAN_GAP');
 return {exchange:'BITUNIX',symbol,timeframe,startMs,endMs,bars,archives};
}));
export const plans=Object.freeze([...binance,...bitunix].sort((a,b)=>Number(a.exchange!=='BINANCE_UM')-Number(b.exchange!=='BINANCE_UM')||Object.keys(TF).indexOf(a.timeframe)-Object.keys(TF).indexOf(b.timeframe)||a.symbol.localeCompare(b.symbol)));
need(binance.length===75&&bitunix.length===25&&new Set(plans.map(key)).size===100&&binance.every(x=>x.baselineReceipt?.bars===x.bars),'V5_EXPANSION_INVENTORY');
export const remaining=(done,blocked=new Set())=>plans.filter(x=>!done.has(key(x))&&!blocked.has(key(x)));
const guard=()=>need(process.memoryUsage().rss<240*1048576,'V5_EXPANSION_MEMORY');
const rate=z=>{const matched=z.early+z.onPivot+z.late,p=z.pivots-z.boundaryPivots;return {...z,matched,matchPct:z.eligible?100*matched/z.eligible:null,coveragePct:p?100*matched/p:null};};
const vKey=c=>c==='frank_cross'?'frank_cross|original':c+'|v5';
export function createEvaluation({bars,priceStep,intervalMs,warmup=480}){
 const f=createFrozenStream({priceStep,intervalMs}),policy=createExperimentalPolicy();
 const obs=[0,1,2].map(()=>createCompactPivotObserver({bars,warmup,intervalMs}));
 const hashes=Object.fromEntries(CH.map(c=>[c,createHash('sha256')]));
 const sims=Object.fromEntries(COMPARE.map(c=>[c,[0,1].map(()=>COSTS.costs.map(cost=>createTradeStream({startIndex:warmup,cost})))]));
 return {consume(b){
  const original=f.consume(b),v=policy.consume(original,b);
  const base=Object.fromEntries(CH.map(c=>[c,original[c+'|original']])),next=Object.fromEntries(CH.map(c=>[c,v.events[vKey(c)]])),alerts=Object.fromEntries(CH.map(c=>[c,v.alerts[c+'|v5']??[]]));
  for(const c of CH)for(const e of next[c])hashes[c].update(JSON.stringify(e)+'\n');
  obs[0].consume(b,base);obs[1].consume(b,next);obs[2].consume(b,alerts);
  for(const c of COMPARE)for(const [i,events] of [base[c],next[c]].entries())for(const sim of sims[c][i])sim.consume(b,events);
 },finish(archived=null){
  const source=f.finish(),[base,next,alerts]=obs.map(x=>x.finish()),candidateHashes=Object.fromEntries(CH.map(c=>[c,hashes[c].digest('hex')]));
  need(source.bars===bars,'V5_EXPANSION_BARS');
  if(archived)for(const c of CH)need(source.eventSha256[c+'|original']===archived.eventSha256[c]&&source.counts[c+'|original']===archived.counts[c]&&JSON.stringify(base.channels[c])===JSON.stringify(archived.pivots.channels[c]),'V5_EXPANSION_ORIGINAL_PARITY');
  for(const c of ['cipher','frank_cross','frank_divergence'])need(candidateHashes[c]===source.eventSha256[c+'|original'],'V5_EXPANSION_CONFIRMED_PARITY');
  return {bars,originalEventSha256:Object.fromEntries(CH.map(c=>[c,source.eventSha256[c+'|original']])),originalArchiveParity:archived!==null,comparisons:COMPARE.map(c=>({channel:c,baseline:rate(base.channels[c]),candidate:rate(next.channels[c]),candidateEventSha256:candidateHashes[c],simulations:{baseline:sims[c][0].map(x=>x.finish()),candidate:sims[c][1].map(x=>x.finish())}})),alerts:Object.fromEntries(['cipher','frank_divergence'].map(c=>[c,{...rate(alerts.channels[c]),notTradeEntries:true}]))};
 }};
}
async function readBitunix(db,j){
 const q=await db.query("SELECT w.status,w.protocol,w.symbol,w.timeframe,w.start_ms,w.end_ms,w.bars,trim(w.source_sha256) AS sha,trim(r.raw_sha256) AS receipt_sha,r.checked_bars FROM cj_l6_expansion_windows w JOIN cj_historical_source_receipts r ON r.source_key=$2 AND r.symbol=w.symbol AND r.timeframe=w.timeframe AND r.start_ms=w.start_ms AND r.end_ms=w.end_ms AND r.status='VERIFIED_TWO_READS' WHERE w.id=$1",[j.id,'level6-bitunix|'+j.symbol+'|'+j.timeframe+'|'+j.startMs]);
 const r=q.rows[0];need(q.rowCount===1&&r.status==='VERIFIED'&&r.protocol===j.protocol&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&Number(r.start_ms)===j.startMs&&Number(r.end_ms)===j.endMs&&Number(r.bars)===j.bars&&Number(r.checked_bars)===j.bars&&hex(r.sha)&&r.sha===r.receipt_sha,'V5_BITUNIX_RECEIPT');
 const holds=await heldAnomalies(db,{exchange:'BITUNIX',...j});need(holds.length===0,'V5_BITUNIX_HOLD');
 const a=await db.query("SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,trim(c.candle_sha256) AS fingerprint,EXISTS(SELECT 1 FROM cj_historical_source_receipts r WHERE r.symbol=c.symbol AND r.timeframe=c.timeframe AND r.raw_sha256=c.original_source_sha256 AND r.start_ms<=c.open_ms AND r.end_ms>c.open_ms AND r.status='VERIFIED_TWO_READS') AS has_receipt FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2 AND c.open_ms>=$3 AND c.open_ms<$4 ORDER BY c.open_ms LIMIT $5",[j.symbol,j.timeframe,j.startMs,j.endMs,j.bars+1]);
 need(a.rows.every(x=>x.has_receipt===true),'V5_BITUNIX_SOURCE_COVERAGE');
 const v=verifyAuditRows(a.rows,j);need(v.verifiedBars===j.bars&&v.excludedBars===0,'V5_BITUNIX_WINDOW');return {rows:a.rows,digest:r.sha,sequenceSha256:v.sequenceSha256};
}
async function evaluate(db,p){
 let archive=null,precision,read;
 if(p.exchange==='BINANCE_UM'){
  const e=p.baselineReceipt,q=await db.query("SELECT trim(id) AS id,protocol,symbol,timeframe,start_ms,end_ms,trim(report_sha) AS sha,trim(source_sequence_sha) AS seq,raw_bytes,report_gzip FROM cj_binance_baseline_reports WHERE symbol=$1 AND timeframe=$2 AND protocol=$3",[p.symbol,p.timeframe,e.protocol]);need(q.rowCount===1,'V5_BINANCE_BASELINE');archive=verifyReport(q.rows[0],e,p);precision=archive.precision;read=readCanonicalArchive;
 }else{
  const first=bitunix.find(x=>x.symbol===p.symbol&&x.timeframe==='15m').archives[0],a=await readBitunix(db,first);
  precision={priceStep:observedPriceStep(a.rows.slice(0,160)),policy:'FIRST_160_VERIFIED_15M_OBSERVED_DECIMAL_GRID_NOT_NATIVE_TICK',evidenceSha256:a.digest};read=readBitunix;
 }
 const f=createEvaluation({bars:p.bars,priceStep:precision.priceStep,intervalMs:TF[p.timeframe]}),seq=createHash('sha256'),receiptSeq=createHash('sha256');let cursor=p.startMs,n=0;
 for(const j of p.archives){guard();const a=await read(db,j);receiptSeq.update(JSON.stringify([j.startMs,j.endMs,a.digest,a.sequenceSha256])+'\n');for(const r of a.rows){const b={time:Number(r.open_ms),open:Number(r.open_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.close_price),volume:Number(r.volume)};need(b.time===cursor,'V5_EXPANSION_CURSOR');seq.update(r.fingerprint+'\n');f.consume(b);cursor+=TF[p.timeframe];n++;}}
 guard();const sourceSequenceSha256=seq.digest('hex');need(n===p.bars&&cursor===p.endMs&&(!archive||sourceSequenceSha256===p.baselineReceipt.sourceSequenceSha256),'V5_EXPANSION_SOURCE_PARITY');
 return {status:'V5_DESCRIPTIVE_CASE_VERIFIED',protocol:PROTOCOL,exchange:p.exchange,symbol:p.symbol,timeframe:p.timeframe,startMs:p.startMs,endMs:p.endMs,sourceSequenceSha256,sourceReceiptSha256:receiptSeq.digest('hex'),baselineReportSha256:p.baselineReceipt?.reportSha256??null,precision,...f.finish(archive),warmup:480,noTrainingExport:true,noTuning:true,noSelection:true,independentValidation:false,noPromotion:true,noTrading:true,paidCalls:0};
}
export async function runV5Expansion(pool,{approved=false}={}){
 if(!approved)return {status:'V5_EXPANSION_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'V5_EXPANSION_MEMORY_PAUSED'};
 const c=await pool.connect();let locked=false,tx=false,discard=false;
 try{
 locked=(await c.query('SELECT pg_try_advisory_lock(19428061,20261208) AS acquired')).rows[0].acquired;if(!locked)return {status:'V5_EXPANSION_BUSY'};
 const capacity=async(extra=0)=>{const q=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(q.rows[0].bytes),undefined,extra).warning,'V5_EXPANSION_STORAGE');};
 await capacity();
 await c.query("CREATE TABLE IF NOT EXISTS cj_v5_cross_exchange_descriptive (protocol text NOT NULL,exchange text NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,exchange,symbol,timeframe))");
 await c.query("CREATE TABLE IF NOT EXISTS cj_v5_cross_exchange_failures (protocol text NOT NULL,exchange text NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,attempts integer NOT NULL,error text NOT NULL,PRIMARY KEY(protocol,exchange,symbol,timeframe))");
 const done=new Set(),blocked=new Set(),failures=new Map();
 const saved=await c.query("SELECT exchange,symbol,timeframe,trim(report_sha) AS sha,report FROM cj_v5_cross_exchange_descriptive WHERE protocol=$1",[PROTOCOL]);
 for(const row of saved.rows){const p=plans.find(x=>key(x)===key(row)),r=JSON.parse(row.report);need(p&&sha(row.report)===row.sha&&key(r)===key(row)&&r.protocol===PROTOCOL&&r.status==='V5_DESCRIPTIVE_CASE_VERIFIED'&&r.bars===p.bars&&r.noTrainingExport===true&&r.noSelection===true&&r.comparisons.length===5,'V5_EXPANSION_SAVED');done.add(key(row));}
 const errs=await c.query("SELECT exchange,symbol,timeframe,attempts,error FROM cj_v5_cross_exchange_failures WHERE protocol=$1",[PROTOCOL]);
 for(const row of errs.rows){need(plans.some(p=>key(p)===key(row))&&row.attempts>=1&&row.attempts<=3,'V5_EXPANSION_FAILURE');if(!done.has(key(row))){failures.set(key(row),row.attempts);if(row.attempts===3)blocked.add(key(row));}}
 const p=remaining(done,blocked)[0],progress=()=>({completedPairs:done.size,completedComparisons:done.size*5,targetPairs:100,targetComparisons:500,binanceCompleted:[...done].filter(k=>k.startsWith('BINANCE_UM|')).length*5,bitunixCompleted:[...done].filter(k=>k.startsWith('BITUNIX|')).length*5,blockedPairs:blocked.size,noTrainingExport:true,noSelection:true,noPromotion:true,noTrading:true,paidCalls:0});
 if(!p)return {status:done.size===100?'V5_EXPANSION_COMPLETE':'V5_EXPANSION_BLOCKED',...progress()};
 try{
 await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
 const report=await evaluate(c,p);await c.query('COMMIT');tx=false;
 const body=JSON.stringify(report),reportSha256=sha(body);need(Buffer.byteLength(body)<250000,'V5_EXPANSION_REPORT_SIZE');await capacity(Buffer.byteLength(body));
 await c.query('BEGIN');tx=true;
 const ins=await c.query("INSERT INTO cj_v5_cross_exchange_descriptive(protocol,exchange,symbol,timeframe,report_sha,report) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING protocol",[PROTOCOL,p.exchange,p.symbol,p.timeframe,reportSha256,body]);need(ins.rowCount===1,'V5_EXPANSION_INSERT');
 const back=await c.query("SELECT trim(report_sha) AS sha,report FROM cj_v5_cross_exchange_descriptive WHERE protocol=$1 AND exchange=$2 AND symbol=$3 AND timeframe=$4",[PROTOCOL,p.exchange,p.symbol,p.timeframe]);need(back.rowCount===1&&back.rows[0].sha===reportSha256&&back.rows[0].report===body,'V5_EXPANSION_READBACK');await c.query('COMMIT');tx=false;done.add(key(p));
 return {status:report.status,exchange:p.exchange,symbol:p.symbol,timeframe:p.timeframe,bars:p.bars,reportSha256,originalArchiveParity:report.originalArchiveParity,...progress(),comparisons:report.comparisons.map(x=>({channel:x.channel,baselinePrecision:x.baseline.matchPct,candidatePrecision:x.candidate.matchPct,baselineMatched:x.baseline.matched,candidateMatched:x.candidate.matched,baselineNetBps:x.simulations.baseline[1].meanNetBps,candidateNetBps:x.simulations.candidate[1].meanNetBps}))};
 }catch(e){if(tx)try{await c.query('ROLLBACK');tx=false;}catch{discard=true;throw Error('V5_EXPANSION_ROLLBACK');}const reason=/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'V5_EXPANSION_CASE_ERROR';if(['V5_EXPANSION_MEMORY','V5_EXPANSION_STORAGE'].includes(reason))return {status:reason+'_PAUSED',...progress()};
 const attempts=(failures.get(key(p))??0)+1;await c.query("INSERT INTO cj_v5_cross_exchange_failures(protocol,exchange,symbol,timeframe,attempts,error) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(protocol,exchange,symbol,timeframe) DO UPDATE SET attempts=EXCLUDED.attempts,error=EXCLUDED.error",[PROTOCOL,p.exchange,p.symbol,p.timeframe,attempts,reason]);if(attempts===3)blocked.add(key(p));return {status:attempts===3?'V5_EXPANSION_CASE_BLOCKED':'V5_EXPANSION_CASE_RETRY',exchange:p.exchange,symbol:p.symbol,timeframe:p.timeframe,attempts,reason,...progress()};}
 }finally{if(tx)try{await c.query('ROLLBACK')}catch{discard=true;}if(locked&&!discard)try{await c.query('SELECT pg_advisory_unlock(19428061,20261208)')}catch{discard=true;}c.release(discard);}
}

/* Fixed pre-existing V2/V3 candidate pack; retrospective descriptive only.
 * Neither select nor tune using the reserved historical data. No market writes,
 * no paid calls, no feature export, no promotion. Original event hashes must match.
 */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {campaignCases,readCanonicalArchive} from './vendor/cryptojuju-charts/backtest/agents/render/binance-baseline-campaign.mjs';
import {createFrozenEvaluation,KEYS} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
import {createCompactPivotObserver} from './vendor/cryptojuju-charts/backtest/agents/render/historical-segmented-pivot-compact.mjs';
import {PROTOCOL,VARIANTS} from './vendor/cryptojuju-charts/backtest/agents/render/prospective-validation.mjs';
import {verifyReport} from './binance-baseline-quality.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const CH=VARIANTS.filter(x=>x[1]==='original').map(x=>x[0]);
const CANDIDATES=VARIANTS.filter(x=>x[1]!=='original');
const manifest=JSON.parse(await readFile(new URL('./research/binance-baseline-receipts-2026-12-07.json',import.meta.url)));
export const SPEC=Object.freeze({protocol:'CJ_FROZEN_CANDIDATE_COMPARISON_PILOT_V1_20261207',sourcePin:'238d441e9a4ff65bddb19dae9b3ed39279810aa1',candidateOrigin:PROTOCOL.id,candidates:CANDIDATES,scope:'BTCUSDT Daily then 15m; descriptive historical only',warmup:480,independentFutureStartUtc:'2026-12-08T00:00:00Z',independentFutureEndExclusiveUtc:'2027-03-08T00:00:00Z',noTrainingExport:true,noTuning:true,noSelection:true,noPromotion:true,noTrading:true});
const guard=()=>need(process.memoryUsage().rss<240*1048576,'CANDIDATE_MEMORY_GUARD');
const rate=z=>{const m=z.early+z.onPivot+z.late;return {...z,matched:m,matchPct:z.eligible?100*m/z.eligible:null,coveragePct:z.pivots-z.boundaryPivots?100*m/(z.pivots-z.boundaryPivots):null};};
const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?b-a:null;
export function createComparison({bars,priceStep,intervalMs}){
 const f=createFrozenEvaluation({priceStep,intervalMs,startIndex:480});
 const maps=[Object.fromEntries(CH.map(ch=>[ch,CANDIDATES.find(x=>x[0]===ch)?.[1]??'original'])),Object.fromEntries(CH.map(ch=>[ch,CANDIDATES.filter(x=>x[0]===ch)[1]?.[1]??'original']))];
 const observers=maps.map(()=>createCompactPivotObserver({bars,warmup:480,intervalMs}));
 const counts=Object.fromEntries(KEYS.map(k=>[k,0]));
 return {consume(b){const e=f.consume(b);for(const k of KEYS)counts[k]+=e[k].length;for(let i=0;i<maps.length;i++)observers[i].consume(b,Object.fromEntries(CH.map(ch=>[ch,e[ch+'|'+maps[i][ch]]])));return e;},finish(baseline){
  const r=f.finish(),p=observers.map(x=>x.finish());need(r.bars===bars,'CANDIDATE_BARS');
  for(const ch of CH){need(r.eventSha256[ch+'|original']===baseline.eventSha256[ch]&&r.counts[ch+'|original']===baseline.counts[ch],'CANDIDATE_ORIGINAL_PARITY_'+ch);}
  const comparisons=CANDIDATES.map(([ch,v])=>{const k=ch+'|'+v,slot=maps.findIndex(m=>m[ch]===v),a=rate(baseline.pivots.channels[ch]),b=rate(p[slot].channels[ch]);need(slot>=0&&a.pivots===b.pivots&&b.events===r.counts[k]&&counts[k]===r.counts[k],'CANDIDATE_PIVOT_PARITY');return {channel:ch,version:v,baseline:a,candidate:b,delta:{matchPctPoints:delta(a.matchPct,b.matchPct),coveragePctPoints:delta(a.coveragePct,b.coveragePct),matched:b.matched-a.matched,late:b.late-a.late,redundant:b.redundant-a.redundant,missed:b.missed-a.missed},warningStats:r.warningStats[k]??null,simulations:{baseline:r.simulations[ch+'|original'],candidate:r.simulations[k]},candidateEventSha256:r.eventSha256[k]};});
  return {comparisons,originalParity:true,bars:r.bars};
 }};
}
export async function runCandidatePilot(pool,timeframe){
 need(['1d','15m'].includes(timeframe),'CANDIDATE_SCOPE');return runCandidateCase(pool,'BTCUSDT',timeframe);
}
export async function runCandidateCase(pool,symbol,timeframe){
 const c=campaignCases().find(x=>x.symbol===symbol&&x.timeframe===timeframe);need(c,'CANDIDATE_CASE_SCOPE');const e=manifest.cases.find(x=>x.symbol===c.symbol&&x.timeframe===timeframe);
 need(c&&e,'CANDIDATE_MANIFEST');const client=await pool.connect();
 try{
  guard();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const q=await client.query("SELECT trim(id) AS id,protocol,symbol,timeframe,start_ms,end_ms,trim(report_sha) AS sha,trim(source_sequence_sha) AS seq,raw_bytes,report_gzip FROM cj_binance_baseline_reports WHERE symbol=$1 AND timeframe=$2 AND protocol=$3",[c.symbol,timeframe,e.protocol]);
  need(q.rowCount===1,'CANDIDATE_BASELINE_MISSING');const b=verifyReport(q.rows[0],e,c),intervalMs=(c.endMs-c.startMs)/c.bars;
  need(Number.isFinite(b.precision.priceStep)&&b.precision.priceStep>0,'CANDIDATE_PRICE_STEP');
  const f=createComparison({bars:c.bars,priceStep:b.precision.priceStep,intervalMs}),seq=createHash('sha256');let cursor=c.startMs,n=0;
  for(const j of c.archives){guard();const a=await readCanonicalArchive(client,j);for(const r of a.rows){
    const x={time:Number(r.open_ms),open:Number(r.open_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.close_price),volume:Number(r.volume)};
    need(x.time===cursor,'CANDIDATE_CURSOR');seq.update(r.fingerprint+'\n');f.consume(x);cursor+=intervalMs;n++;
  }}
  guard();const sourceSequenceSha256=seq.digest('hex');need(n===c.bars&&cursor===c.endMs&&sourceSequenceSha256===e.sourceSequenceSha256,'CANDIDATE_SOURCE_PARITY');
  const result={status:'BINANCE_FROZEN_CANDIDATE_PILOT_VERIFIED',spec:(c.symbol==='BTCUSDT'&&['1d','15m'].includes(timeframe)?SPEC:{...SPEC,protocol:'CJ_FROZEN_CANDIDATE_COMPARISON_CAMPAIGN_V1_20261207',scope:'75 frozen Binance pairs; descriptive historical only'}),symbol:c.symbol,timeframe,startMs:c.startMs,endMs:c.endMs,baselineReportSha256:e.reportSha256,sourceSequenceSha256,precision:b.precision,...f.finish(b),readOnly:true,paidCalls:0,noTrainingExport:true,noTuning:true,noSelection:true,noPromotion:true,noTrading:true,limitations:'Prior frozen candidates, same historical candles and pivot definition, descriptive only; simulated isolated 1x accounts, next-open fills, fixed 12-bar exits, hypothetical fees/slippage, no funding or live fills. No independent validation claim.'};
  await client.query('COMMIT');return {...result,reportSha256:sha(JSON.stringify(result))};
 }catch(e){try{await client.query('ROLLBACK')}catch{}throw e;}finally{client.release();}
}

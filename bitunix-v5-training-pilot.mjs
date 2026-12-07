/* Isolated BTC 4h V5 training pilot. No tuning, promotion, trading or Binance data. */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {createExperimentalStream,SPEC} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {createFrozenStream,createTradeStream} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {atr14,findPivots} from './vendor/cryptojuju-charts/backtest/agents/render/state-pivot-observer.mjs';
import {scoreFold} from './vendor/cryptojuju-charts/backtest/agents/render/historical-single-change-experiments.mjs';
import {PROTOCOL as COSTS} from './vendor/cryptojuju-charts/backtest/agents/render/prospective-validation.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
export const PLAN=Object.freeze({protocol:'CJ_BITUNIX_V5_TRAINING_PILOT_20261207',sourcePin:'ec8708a470f335d49286bf1edcd9ccde19ce68b5',symbol:'BTCUSDT',timeframe:'4h',bars:4380,trainingBars:3066,sourceSequenceSha256:'af5ed64478fe960440ace7ba3d182c318d408f66c5b23e7675114a55eb620402',baselineReportSha256:'ac1960cdc28c60745389b6cbe3e3ea8d4e5a0ee6688cfa51e70b0184f5611c04',warmup:480,holdoutUsed:false,noPromotion:true,noTrading:true});
const channels=['vector','momentum','speed','cipher','frank_divergence'];
const keys=[...channels.map(c=>c+'|original'),...channels.map(c=>c+'|v5'),'frank_cross|original'];
const alertKeys=['cipher|v5','frank_divergence|v5'];
const hashEvents=a=>sha(a.map(e=>JSON.stringify(e)+'\n').join(''));
function collect(bars,config){
 const f=createFrozenStream(config),v=createExperimentalStream(config);
 const events=Object.fromEntries(keys.map(k=>[k,[]])),alerts=Object.fromEntries(alertKeys.map(k=>[k,[]]));
 for(const b of bars){
  const orig=f.consume(b),next=v.consume(b);
  for(const k of keys)events[k].push(...(k.endsWith('|original')?orig[k]:next.events[k]));
  for(const k of alertKeys)alerts[k].push(...next.alerts[k]);
 }
 const source=f.finish();need(JSON.stringify(source)===JSON.stringify(v.finish().source),'FROZEN_SOURCE_PARITY');
 return {events,alerts,source};
}
function metrics(bars,atr,idx,pivots,signals,start,end){
 const bySide=scoreFold(bars,atr,idx,pivots,{signals},start,end);
 const sum=k=>Object.values(bySide).reduce((s,x)=>s+x[k],0);
 const eligible=sum('eligible'),matched=sum('early')+sum('on')+sum('late'),p=sum('pivots');
 return {events:sum('events'),eligible,matched,pivots:p,precisionPct:eligible?100*matched/eligible:null,coveragePct:p?100*matched/p:null,early:sum('early'),on:sum('on'),late:sum('late'),redundant:sum('redundant'),missed:sum('missed'),bySide};
}
export function evaluateTraining(bars,priceStep,intervalMs,archived,plan=PLAN){
 need(bars.length===plan.trainingBars&&Number.isInteger(plan.warmup)&&plan.warmup>=150&&plan.warmup+30<bars.length&&Number.isFinite(priceStep)&&priceStep>0,'TRAINING_SCOPE');
 const config={priceStep,intervalMs},all=collect(bars,config);
 for(const c of [...channels,'frank_cross']){
  const expected=archived[c]?.signals?.filter(e=>e.time<=bars.at(-1).time);
  need(Array.isArray(expected)&&JSON.stringify(expected)===JSON.stringify(all.events[c+'|original']),'ARCHIVE_ORIGINAL_PARITY_'+c.toUpperCase());
 }
 for(const cut of [Math.floor(bars.length/3),Math.floor(bars.length*2/3)]){
  const p=collect(bars.slice(0,cut),config),end=bars[cut-1].time;
  for(const [key,events] of Object.entries(p.events))need(JSON.stringify(events)===JSON.stringify(all.events[key].filter(e=>e.time<=end)),'PREFIX_EVENT_PARITY');
  for(const [key,events] of Object.entries(p.alerts))need(JSON.stringify(events)===JSON.stringify(all.alerts[key].filter(e=>e.time<=end)),'PREFIX_ALERT_PARITY');
 }
 const atr=atr14(bars),idx=new Map(bars.map((b,i)=>[b.time,i])),start=plan.warmup,end=bars.length,pivots=findPivots(bars,atr,start,end);
 function study(k){
  const signals=all.events[k],perBar=new Map();
  for(const e of signals){if(!perBar.has(e.time))perBar.set(e.time,[]);perBar.get(e.time).push(e);}
  const sims=COSTS.costs.map(cost=>{const sim=createTradeStream({startIndex:start,cost});for(const b of bars)sim.consume(b,perBar.get(b.time)??[]);return sim.finish();});
  return {eventSha256:hashEvents(signals),metrics:metrics(bars,atr,idx,pivots,signals,start,end),simulations:sims};
 }
 const comparisons=channels.map(channel=>({channel,baseline:study(channel+'|original'),candidate:study(channel+'|v5')}));
 for(const x of comparisons.filter(x=>['cipher','frank_divergence'].includes(x.channel)))need(JSON.stringify(x.baseline)===JSON.stringify(x.candidate),'CONFIRMED_STREAM_CHANGED');
 return {comparisons,alerts:Object.fromEntries(alertKeys.map(k=>[k,{eventSha256:hashEvents(all.alerts[k]),metrics:metrics(bars,atr,idx,pivots,all.alerts[k],start,end),notTradeEntries:true}])),prefixChecks:2,originalParity:true,pivots:pivots.length,firstTrainingBar:bars[0].time,lastTrainingBar:bars.at(-1).time};
}
export async function runV5TrainingPilot(pool,{approved=false}={}){
 if(!approved)return {status:'V5_PILOT_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'V5_PILOT_MEMORY_PAUSED'};
 const c=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await c.query('SELECT pg_try_advisory_lock(19428061,20261208) AS acquired')).rows[0].acquired;if(!locked)return {status:'V5_PILOT_BUSY'};
  const size=async(extra=0)=>{const q=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(q.rows[0].bytes),undefined,extra).warning,'V5_STORAGE_GUARD');};
  await size();
  await c.query('CREATE TABLE IF NOT EXISTS cj_bitunix_v5_training_pilot (protocol text PRIMARY KEY, report_sha char(64) NOT NULL, report text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())');
  const old=await c.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PLAN.protocol]);
  if(old.rowCount){const row=old.rows[0],r=JSON.parse(row.report);need(sha(row.report)===row.sha&&JSON.stringify(r.plan)===JSON.stringify(PLAN)&&r.status==='V5_TRAINING_PILOT_VERIFIED','V5_EXISTING_REPORT');return {status:'V5_TRAINING_PILOT_ALREADY_VERIFIED',reportSha256:row.sha,comparisons:5,trainingBars:PLAN.trainingBars,holdoutUsed:false,noTrading:true};}
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const target=historicalTargetFor(PLAN.symbol,PLAN.timeframe),src=await loadHistoricalPeriod(c,{symbol:PLAN.symbol,timeframe:PLAN.timeframe,...target});
  need(src.barCount===PLAN.bars&&src.sequenceSha256===PLAN.sourceSequenceSha256,'V5_SOURCE_SHA');
  const q=await c.query('SELECT report_gzip,raw_bytes,report_sha256 FROM cj_multiyear_replay_reports WHERE symbol=$1 AND timeframe=$2 AND period_start_ms=$3 AND period_end_ms=$4 AND engine_version=$5',[PLAN.symbol,PLAN.timeframe,target.startMs,target.endMs,'CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124']);
  need(q.rowCount===1,'V5_BASE_REPORT_MISSING');const row=q.rows[0],raw=gunzipSync(row.report_gzip,{maxOutputLength:16*1048576});
  need(raw.length===Number(row.raw_bytes)&&sha(raw)===PLAN.baselineReportSha256&&String(row.report_sha256).trim()===PLAN.baselineReportSha256,'V5_BASE_REPORT_SHA');
  const baseline=JSON.parse(raw),n=Math.floor(src.barCount*.7);
  need(n===PLAN.trainingBars&&baseline.holdoutStartTime===src.candles[n].time,'V5_TRAINING_BOUNDARY');
  // Entire audited sequence read for hash verification only; no held-out candle enters evaluator.
  const training=src.candles.slice(0,n),evaluated=evaluateTraining(training,baseline.priceStep,src.historyWindow.intervalMs,baseline.indicators);
  await c.query('COMMIT');tx=false;
  const report={status:'V5_TRAINING_PILOT_VERIFIED',plan:PLAN,spec:SPEC,source:'Bitunix',trainingBars:n,holdoutStartTime:baseline.holdoutStartTime,priceStep:baseline.priceStep,...evaluated,independentValidation:false,noPromotion:true,noTrading:true,paidCalls:0};
  const body=JSON.stringify(report),reportSha256=sha(body);need(Buffer.byteLength(body)<250000,'V5_REPORT_LIMIT');await size(Buffer.byteLength(body));
  await c.query('BEGIN');tx=true;
  const saved=await c.query('INSERT INTO cj_bitunix_v5_training_pilot(protocol,report_sha,report) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING protocol',[PLAN.protocol,reportSha256,body]);need(saved.rowCount===1,'V5_INSERT_CONFLICT');
  const back=await c.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PLAN.protocol]);need(back.rowCount===1&&back.rows[0].sha===reportSha256&&back.rows[0].report===body,'V5_READBACK');
  await c.query('COMMIT');tx=false;return {...report,reportSha256};
 }catch(e){if(tx)try{await c.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await c.query('SELECT pg_advisory_unlock(19428061,20261208)')}catch{discard=true;}c.release(discard);}
}

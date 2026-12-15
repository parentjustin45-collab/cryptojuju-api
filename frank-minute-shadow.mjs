/* Frank research-only 1m-resolution shadow of forming 15m candle.
 * Replay a provisional snapshot against an immutable closed-bar prefix.
 * Never commit partial candles to the indicator or original live state.
 * No orders, production signal changes, price fitting or tick-level claims. */
import {createHash} from 'node:crypto';
import {replayFrank} from './frank-zero-right-lifecycle.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
import {normalizeBitunixOpenEnvelope} from './vendor/cryptojuju-charts/backtest/ohlc-bitunix-open-envelope.mjs';
export const PROTOCOL='CJ_FRANK_MINUTE_SHADOW_V1';
export const PLAN=Object.freeze({symbol:'BTCUSDT',timeframe:'15m',endMs:Date.UTC(2026,11,15,12),targetBars:24,contextBars:480,priceStep:0.1,intervalMs:900000});
const minute=60000,fields=['open','high','low','close','volume'],prices=fields.slice(0,4),need=(x,m)=>{if(!x)throw Error(m)},sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const policy={researchOnly:true,minuteProxy:true,tickTested:false,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false};
const numeric=r=>({time:Number(r.time),...Object.fromEntries(fields.map(k=>[k,Number(r[k])]))});
function valid(b){return Number.isSafeInteger(b.time)&&fields.every(k=>Number.isFinite(b[k]))&&Math.min(b.open,b.low,b.close)>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)&&b.volume>=0;}
function sequence(a,start,n,step){need(a.length===n&&a.every((b,i)=>valid(b)&&b.time===start+i*step),'FRANK_SHADOW_CONTINUITY');}
export function aggregateMinutes(a,anchor){
 need(a.length>=1&&a.length<=15,'FRANK_MINUTE_COUNT');sequence(a,anchor,a.length,minute);
 return {time:anchor,open:a[0].open,high:Math.max(...a.map(b=>b.high)),low:Math.min(...a.map(b=>b.low)),close:a.at(-1).close,volume:a.reduce((n,b)=>n+b.volume,0)};
}
const markerKey=e=>[e.anchorTime,e.side,e.tag].join('|');
export function evaluateShadow(native,minutes,{plan=PLAN}={}){
 const {targetBars,contextBars,intervalMs,endMs,priceStep}=plan,start=endMs-targetBars*intervalMs;
 need(intervalMs===15*minute&&contextBars>=150&&targetBars>=1&&targetBars<=96,'FRANK_SHADOW_PLAN');
 sequence(native,start-contextBars*intervalMs,contextBars+targetBars,intervalMs);
 sequence(minutes,start,targetBars*15,minute);
 const context=native.slice(0,contextBars),target=native.slice(contextBars);
 const comparisons=target.map((b,i)=>{const a=aggregateMinutes(minutes.slice(i*15,(i+1)*15),b.time);return {time:b.time,priceMatch:prices.every(k=>Math.abs(a[k]-b[k])<=1e-8),volumeDelta:a.volume-b.volume,priceDelta:Object.fromEntries(prices.map(k=>[k,a[k]-b[k]]))};});
 const mismatches=comparisons.filter(x=>!x.priceMatch);
 // Never run a partial-path experiment if minute and native final OHLC disagree.
 if(mismatches.length)return {status:'FRANK_SHADOW_SOURCE_MISMATCH',protocol:PROTOCOL,plan,priceMatches:targetBars-mismatches.length,priceMismatches:mismatches.length,mismatches,comparisons,...policy};
 const config={intervalMs,priceStep},prefix=[...context],transitions=[],seen=new Map(),atClose=new Set();let observations=0;
 for(let i=0;i<target.length;i++){
  const b=target[i],m=minutes.slice(i*15,(i+1)*15);let active=new Map();
  for(let k=1;k<=15;k++){
   const partial=aggregateMinutes(m.slice(0,k),b.time);
   const replay=replayFrank([...prefix,partial],config);
   const current=new Map(replay.events.filter(e=>e.kind==='PROVISIONAL'&&e.anchorTime===b.time).map(e=>[markerKey(e),e]));
   const observedAt=b.time+k*minute;observations++;
   for(const [id,e] of active)if(!current.has(id))transitions.push({id,anchorTime:b.time,observedAt,kind:'DISAPPEARED',side:e.side,tag:e.tag});
   for(const [id,e] of current)if(!active.has(id)){transitions.push({id,anchorTime:b.time,observedAt,kind:'APPEARED',side:e.side,tag:e.tag});if(!seen.has(id))seen.set(id,{id,anchorTime:b.time,firstObservedAt:observedAt,side:e.side,tag:e.tag});}
   active=current;
  }
  // Commit only the independently verified native 15m close.
  const closed=replayFrank([...prefix,b],config);
  const closeKeys=closed.events.filter(e=>e.kind==='PROVISIONAL'&&e.anchorTime===b.time).map(markerKey).sort();
  need(JSON.stringify(closeKeys)===JSON.stringify([...active.keys()].sort()),'FRANK_SHADOW_CLOSE_PARITY');
  for(const id of closeKeys)atClose.add(id);
  prefix.push(b);
 }
 const final=replayFrank(prefix,config),resolutions=final.events.filter(e=>e.anchorTime>=start&&['CONFIRMED','INVALIDATED'].includes(e.kind));
 const resolution=new Map(resolutions.map(e=>[markerKey(e),e]));
 const ledger=[...seen.values()].map(e=>{const r=resolution.get(e.id);return {...e,atClose:atClose.has(e.id),state:!atClose.has(e.id)?'DISAPPEARED_BEFORE_CLOSE':r?.kind??'UNRESOLVED',resolvedAt:r?r.observedTime+intervalMs:null,leadMinutes:atClose.has(e.id)?(e.anchorTime+intervalMs-e.firstObservedAt)/minute:null};});
 need(ledger.filter(x=>x.atClose).length===atClose.size,'FRANK_SHADOW_LEDGER');
 return {status:'FRANK_SHADOW_MINUTE_REPLAY_VERIFIED',protocol:PROTOCOL,plan,observations,priceMatches:targetBars,priceMismatches:0,volumeMismatches:comparisons.filter(x=>Math.abs(x.volumeDelta)>1e-7).length,uniqueProvisional:ledger.length,appeared:transitions.filter(e=>e.kind==='APPEARED').length,disappeared:transitions.filter(e=>e.kind==='DISAPPEARED').length,atClose:atClose.size,disappearedBeforeClose:ledger.filter(x=>x.state==='DISAPPEARED_BEFORE_CLOSE').length,confirmed:ledger.filter(x=>x.state==='CONFIRMED').length,invalidated:ledger.filter(x=>x.state==='INVALIDATED').length,unresolved:ledger.filter(x=>x.state==='UNRESOLVED').length,comparisons,ledger,transitions,closeParity:true,...policy};
}
export async function read(fetchPage,interval,start,end,step,size,symbol=PLAN.symbol){
 const rows=[];for(let p=start;p<end;p+=size*step){const q=Math.min(end,p+size*step);rows.push(...await fetchPage({symbol,interval,startTime:p,endTime:q,limit:(q-p)/step}));}
 return rows.map(numeric).sort((a,b)=>a.time-b.time);
}
export function verifyReads(a,b,start,end,step){
 need(a.length===(end-start)/step&&a.length===b.length&&a.every((r,i)=>r.time===start+i*step)&&sha(a)===sha(b),'FRANK_SHADOW_TWO_READS');
 const n=normalizeBitunixOpenEnvelope(a,{intervalMs:step});need(n.issues.length===0,'FRANK_SHADOW_OHLC_UNRESOLVED');sequence(n.candles,start,a.length,step);return n;
}
export async function capturePilot(fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000)})}),plan=PLAN){
 need(['BTCUSDT','ETHUSDT','SOLUSDT','HYPEUSDT','1000PEPEUSDT'].includes(plan.symbol)&&plan.timeframe==='15m'&&plan.intervalMs===900000&&plan.contextBars===480&&plan.targetBars===24&&Number.isSafeInteger(plan.endMs)&&plan.endMs%900000===0&&plan.endMs<=Math.floor(Date.now()/900000)*900000,'FRANK_CAPTURE_SCOPE');
 const start=plan.endMs-plan.targetBars*plan.intervalMs,contextStart=start-plan.contextBars*plan.intervalMs;
 // Extra 12 verified anchors, removed before the experiment.
 const a=contextStart-12*plan.intervalMs,m=start-12*minute;
 const nativeA=await read(fetchPage,'15m',a,plan.endMs,plan.intervalMs,150,plan.symbol),nativeB=await read(fetchPage,'15m',a,plan.endMs,plan.intervalMs,100,plan.symbol);
 const minuteA=await read(fetchPage,'1m',m,plan.endMs,minute,150,plan.symbol),minuteB=await read(fetchPage,'1m',m,plan.endMs,minute,100,plan.symbol);
 const evidence={protocol:PROTOCOL,plan,nativeA,nativeB,minuteA,minuteB};
 try{
  const x=verifyReads(nativeA,nativeB,a,plan.endMs,plan.intervalMs),y=verifyReads(minuteA,minuteB,m,plan.endMs,minute);
  const result=evaluateShadow(x.candles.slice(12),y.candles.slice(12),{plan});
  return {evidence,report:{...result,sourceSha256:sha(evidence),nativeNormalizations:x.changes.length,minuteNormalizations:y.changes.length}};
 }catch(e){return {evidence,report:{status:'FRANK_SHADOW_SOURCE_BLOCKED',protocol:PROTOCOL,plan,sourceSha256:sha(evidence),code:e.message,...policy}};}
}

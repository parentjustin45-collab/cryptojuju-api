/* Isolated public-feed live observation. Snapshot-only, not tick capture.
 * Native forming 15m bar, observed at actual receive time; immutable context.
 * No production writes, no trading, no credentials, bounded number of reads. */
import {createHash} from 'node:crypto';
import {PLAN,read,verifyReads} from './frank-minute-shadow.mjs';
import {replayFrank} from './frank-zero-right-lifecycle.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
const step=900000,sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const fields=['open','high','low','close','volume'];
const policy={researchOnly:true,liveSnapshotProxy:true,tickTested:false,noTrading:true,noPromotion:true,liveSignalsChanged:false,paidCalls:0};
export function observeSnapshot(prefix,row,observedAt,anchor,previous=null){
 need(prefix.length===480&&prefix.at(-1).time===anchor-step&&row.time===anchor&&observedAt>=anchor&&observedAt<anchor+step,'FRANK_LIVE_BOUNDARY');
 need(fields.every(k=>Number.isFinite(row[k]))&&Math.min(row.open,row.low,row.close)>0&&row.high>=Math.max(row.open,row.close)&&row.low<=Math.min(row.open,row.close)&&row.volume>=0,'FRANK_LIVE_OHLC');
 if(previous)need(observedAt>previous.observedAt&&row.open===previous.row.open&&row.high>=previous.row.high&&row.low<=previous.row.low&&row.volume>=previous.row.volume,'FRANK_LIVE_SNAPSHOT_REGRESSION');
 const r=replayFrank([...prefix,row],{intervalMs:step,priceStep:PLAN.priceStep});
 const markers=r.events.filter(e=>e.kind==='PROVISIONAL'&&e.anchorTime===anchor).map(e=>({id:e.id,side:e.side,tag:e.tag})).sort((a,b)=>a.id.localeCompare(b.id));
 const old=new Map((previous?.markers??[]).map(e=>[e.id,e])),cur=new Map(markers.map(e=>[e.id,e]));
 return {observedAt,row,markers,appeared:markers.filter(e=>!old.has(e.id)),disappeared:[...old.values()].filter(e=>!cur.has(e.id))};
}
export async function captureLive({fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(10000)})}),now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),samples=5,spacingMs=10000}={}){
 need(Number.isInteger(samples)&&samples>=2&&samples<=6&&spacingMs>=1000&&spacingMs<=15000,'FRANK_LIVE_SCOPE');
 const anchor=Math.floor(now()/step)*step,start=anchor-492*step;
 const a=await read(fetchPage,'15m',start,anchor,step,150),b=await read(fetchPage,'15m',start,anchor,step,100);
 const evidence={anchor,closedA:a,closedB:b,attempts:[],observations:[]};
 try{
  const prefix=verifyReads(a,b,start,anchor,step).candles.slice(12);
  for(let i=0;i<samples;i++){
   if(i)await sleep(spacingMs);
   const requestedAt=now();if(requestedAt>=anchor+step)break;
   let rows,receivedAt;
   try{rows=await read(fetchPage,'15m',anchor,anchor+step,step,1);receivedAt=now();}catch(e){evidence.attempts.push({requestedAt,receivedAt:now(),error:String(e.message).slice(0,200)});continue;}
   evidence.attempts.push({requestedAt,receivedAt,rows});
   if(receivedAt>=anchor+step)break;
   if(rows.length!==1){evidence.attempts.at(-1).status='NO_FORMING_BAR';continue;}
   try{const p=observeSnapshot(prefix,rows[0],receivedAt,anchor,evidence.observations.at(-1));evidence.observations.push(p);}
   catch(e){evidence.attempts.at(-1).status=e.message;}
  }
  const o=evidence.observations,changes=o.slice(1).filter((x,i)=>JSON.stringify(x.row)!==JSON.stringify(o[i].row)).length;
  return {evidence,report:{status:o.length>=2?'FRANK_LIVE_SNAPSHOTS_OBSERVED':'FRANK_LIVE_INSUFFICIENT',anchor,requested:samples,observations:o.length,changedSnapshots:changes,appeared:o.reduce((n,x)=>n+x.appeared.length,0),disappeared:o.reduce((n,x)=>n+x.disappeared.length,0),firstObservedAt:o[0]?.observedAt??null,lastObservedAt:o.at(-1)?.observedAt??null,closedContextVerified:true,sourceSha256:sha(evidence),...policy}};
 }catch(e){return {evidence,report:{status:'FRANK_LIVE_SOURCE_BLOCKED',code:e.message,sourceSha256:sha(evidence),...policy}};}
}

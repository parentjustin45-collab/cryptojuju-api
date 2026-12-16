/* Public Bitunix kline push, research only. Native closed-bar context remains
 * independently double-read. No synthetic ticks, credentials, orders or live signals.
 * Timestamp is the feed event timestamp, not a supplied candle-open timestamp:
 * deliberately refuse boundary-adjacent events and validate against receive time. */
import {createHash} from 'node:crypto';
import {read,verifyReads} from './frank-minute-shadow.mjs';
import {observeSnapshot} from './frank-live-shadow.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
export const URL='wss://fapi.bitunix.com/public/';
export const CHANNEL='market_kline_15min',SYMBOL='BTCUSDT';
const step=900000,sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const policy={researchOnly:true,websocket:true,tickTested:false,noTrading:true,noPromotion:true,liveSignalsChanged:false,paidCalls:0,candleAnchorInferredFromEventTime:true};
export const subscription=()=>({op:'subscribe',args:[{symbol:SYMBOL,ch:CHANNEL}]});
export function parsePush(msg,receivedAt,anchor){
 if(msg?.ch!==CHANNEL||msg.symbol!==SYMBOL)return null;
 const t=Number(msg.ts),d=msg.data;
 need(Number.isSafeInteger(t)&&Number.isSafeInteger(receivedAt)&&t>=anchor+5000&&t<anchor+step-5000&&receivedAt>=anchor+5000&&receivedAt<anchor+step-5000&&Math.abs(receivedAt-t)<=5000,'FRANK_WS_TIME_SCOPE');
 need(d&&typeof d==='object'&&!Array.isArray(d)&&['o','h','l','c','b'].every(k=>typeof d[k]==='string'&&d[k].trim()!==''&&Number.isFinite(Number(d[k]))),'FRANK_WS_PAYLOAD');
 const row={time:anchor,open:Number(d.o),high:Number(d.h),low:Number(d.l),close:Number(d.c),volume:Number(d.b)};
 need(row.open>0&&row.low>0&&row.close>0&&row.high>=Math.max(row.open,row.close)&&row.low<=Math.min(row.open,row.close)&&row.volume>=0,'FRANK_WS_OHLC');
 return {eventTime:t,row};
}
export async function captureWebSocket({fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(10000)})}),now=Date.now,Socket=globalThis.WebSocket,durationMs=15000}={}){
 need(typeof Socket==='function'&&durationMs>=5000&&durationMs<=20000,'FRANK_WS_SCOPE');
 const anchor=Math.floor(now()/step)*step,start=anchor-492*step;
 const a=await read(fetchPage,'15m',start,anchor,step,150),b=await read(fetchPage,'15m',start,anchor,step,100);
 const evidence={anchor,closedA:a,closedB:b,frames:[],observations:[],errors:[]};let closedContextVerified=false,opened=false;
 try{
 const prefix=verifyReads(a,b,start,anchor,step).candles.slice(12);closedContextVerified=true;
 need(now()>=anchor+5000&&now()+durationMs<anchor+step-5000,'FRANK_WS_BOUNDARY_RETRY');
 await new Promise(resolve=>{
  let ws,timer,finished=false;
  const end=()=>{if(finished)return;finished=true;clearTimeout(timer);try{ws?.close()}catch{}resolve()};
  timer=setTimeout(end,durationMs);
  try{ws=new Socket(URL)}catch(e){evidence.errors.push(String(e.message).slice(0,200));end();return}
  ws.addEventListener('open',()=>{opened=true;ws.send(JSON.stringify(subscription()))});
  ws.addEventListener('error',()=>{evidence.errors.push('SOCKET_ERROR');end()});
  ws.addEventListener('close',e=>{evidence.closeCode=e.code;end()});
  ws.addEventListener('message',e=>{
   if(finished)return;
   const receivedAt=now();if(evidence.frames.length>=160){end();return}
   if(typeof e.data!=='string'||e.data.length>100000){evidence.errors.push('FRAME_FORMAT');return}
   let msg;try{msg=JSON.parse(e.data)}catch{evidence.errors.push('INVALID_JSON');return}
   const frame={receivedAt,msg};evidence.frames.push(frame);
   try{
    const p=parsePush(msg,receivedAt,anchor);if(!p)return;
    const previous=evidence.observations.at(-1);
    need(!previous||p.eventTime>previous.eventTime,'FRANK_WS_EVENT_ORDER');
    const o=observeSnapshot(prefix,p.row,receivedAt,anchor,previous);evidence.observations.push({...o,eventTime:p.eventTime});
   }catch(e){frame.rejected=e.message}
  });
 });
 const o=evidence.observations,changed=o.slice(1).filter((v,i)=>JSON.stringify(v.row)!==JSON.stringify(o[i].row)).length;
 const rejected=evidence.frames.filter(x=>x.rejected).length;
 const report={status:opened&&o.length>=2&&changed>=1?'FRANK_WS_LIVE_VERIFIED':'FRANK_WS_INSUFFICIENT',anchor,opened,closedContextVerified,frames:evidence.frames.length,observations:o.length,changedSnapshots:changed,rejected,errors:evidence.errors,appeared:o.reduce((n,x)=>n+x.appeared.length,0),disappeared:o.reduce((n,x)=>n+x.disappeared.length,0),sourceSha256:sha(evidence),...policy};
 return {evidence,report};
 }catch(e){return {evidence,report:{status:'FRANK_WS_SOURCE_BLOCKED',code:e.message,closedContextVerified,sourceSha256:sha(evidence),...policy}}}
}

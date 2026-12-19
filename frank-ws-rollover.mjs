/* Isolated, bounded public-feed pilot. Capture actual receipt time; never
 * replay buffered forming snapshots as live observations. No production writes. */
import { createHash } from 'node:crypto';
import { URL,CHANNEL,SYMBOL,parsePush } from './frank-ws-shadow.mjs';
import { read,verifyReads } from './frank-minute-shadow.mjs';
import { replayFrank } from './frank-zero-right-lifecycle.mjs';
import { normalizeBitunixOpenEnvelope } from './vendor/cryptojuju-charts/backtest/ohlc-bitunix-open-envelope.mjs';
import { makeBitunixFetchPage } from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
export const SYMBOLS=['BTCUSDT','ETHUSDT','SOLUSDT','HYPEUSDT','1000PEPEUSDT'];
export const STEP=900000;
const need=(ok,code)=>{if(!ok)throw Error(code)};
const config={intervalMs:STEP,priceStep:1e-8};
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const anchorOf=t=>Math.floor(t/STEP)*STEP;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const near=(a,b)=>Math.abs(a-b)<=Math.max(1e-12,Math.abs(b)*1e-9);
const same=(a,b)=>['time','open','high','low','close','volume'].every(k=>near(a[k],b[k]));
const noRegression=(a,b)=>near(a.open,b.open)&&(b.high>=a.high||near(b.high,a.high))&&(b.low<=a.low||near(b.low,a.low))&&(b.volume>=a.volume||near(b.volume,a.volume));
export function parseMarket(msg,receivedAt,symbol,previousClosed=null){
 if(msg?.symbol!==symbol||msg.ch!==CHANNEL)return null;
 const anchor=anchorOf(Number(msg.ts)),scoped={...msg,symbol:SYMBOL};
 try{return parsePush(scoped,receivedAt,anchor);}
 catch(e){
  if(e.message!=='FRANK_WS_OHLC')throw e;
  // Time and payload checks have already passed. Require the immediately
  // preceding independently verified closed candle; no arbitrary price edits.
  const d=msg.data,row={time:anchor,open:Number(d.o),high:Number(d.h),low:Number(d.l),close:Number(d.c),volume:Number(d.b)};
  if(!previousClosed||previousClosed.time!==anchor-STEP||row.open!==previousClosed.close)throw e;
  const normal=normalizeBitunixOpenEnvelope([previousClosed,row],{intervalMs:STEP,openCloseTolerance:0});
  if(normal.issues.length||normal.changes.length!==1||normal.changes[0].time!==anchor)throw e;
  const derived=normal.candles[1];
  // Re-run the original strict schema, envelope, and clock checks.
  const parsed=parsePush({...scoped,data:{...d,h:String(derived.high),l:String(derived.low)}},receivedAt,anchor);
  return {...parsed,normalization:{version:normal.version,...normal.changes[0]}};
 }
}
export function createObserver(prefix,symbol,{replay=replayFrank}={}){
 need(SYMBOLS.includes(symbol)&&prefix.length===480&&prefix.every((b,i)=>!i||b.time===prefix[i-1].time+STEP),'FRANK_ROLL_CONTEXT');
 const candles=[...prefix],initialAnchor=candles.at(-1).time+STEP;
 const bars=[],observations=[],transitions=[],ledger=new Map(),closures=[];
 let anchor=initialAnchor,previous=null,active=new Map(),bar=null;
 const markersFor=(r,t)=>r.events.filter(e=>e.kind==='PROVISIONAL'&&e.anchorTime===t);
 const stamp=(event,kind,recordedAt,extra={})=>transitions.push({id:event.id,symbol,anchorTime:event.anchorTime,side:event.side,tag:event.tag,kind,recordedAt,...extra});
 const stats=()=>bar??=( {anchor,observations:0,changed:0,firstAt:null,lastAt:null,maxGapMs:0} );
 return {
  get anchor(){return anchor},
  get prefix(){return candles.slice()},
  get previousClosed(){return {...candles.at(-1)}},
  observations,transitions,ledger,closures,bars,
  observe(p,receivedAt,recordedAt=receivedAt){
   need(p.row.time===anchor&&receivedAt>=anchor&&recordedAt>=receivedAt&&recordedAt<anchor+STEP,'FRANK_ROLL_SCOPE');
   if(previous)need(p.eventTime>previous.eventTime&&receivedAt>previous.receivedAt&&noRegression(previous.row,p.row),'FRANK_ROLL_REGRESSION');
   const r=replay([...candles,p.row],config),current=new Map(markersFor(r,anchor).map(e=>[e.id,e]));
   const s=stats();s.observations++;if(previous&&!same(previous.row,p.row))s.changed++;
   if(s.lastAt!==null)s.maxGapMs=Math.max(s.maxGapMs,receivedAt-s.lastAt);
   s.firstAt??=receivedAt;s.lastAt=receivedAt;
   for(const [id,e] of active)if(!current.has(id))stamp(e,'DISAPPEARED',recordedAt,{receivedAt});
   for(const [id,e] of current)if(!active.has(id)){
    stamp(e,'APPEARED',recordedAt,{receivedAt});
    if(!ledger.has(id))ledger.set(id,{id,symbol,anchorTime:anchor,side:e.side,tag:e.tag,firstObservedAt:recordedAt,state:'OPEN',atClose:null});
    const p=ledger.get(id);p.lastAppearedAt=recordedAt;p.appearances=(p.appearances??0)+1;
   }
   active=current;previous={...p,receivedAt};observations.push({...previous,recordedAt,markerIds:[...current.keys()]});
  },
  close(row,recordedAt){
   need(row.time===anchor&&recordedAt>=anchor+STEP,'FRANK_ROLL_CLOSE_TIME');
   if(previous)need(noRegression(previous.row,row),'FRANK_ROLL_CLOSE_MISMATCH');
   const s=stats(),r=replay([...candles,row],config),atClose=new Set(markersFor(r,anchor).map(e=>e.id));
   for(const p of ledger.values()){
    if(p.anchorTime===anchor){
     p.atClose=atClose.has(p.id);
     p.state=p.atClose?'UNRESOLVED':'NOT_AT_CLOSE';
     if(p.atClose){p.leadToAnchorCloseMs=anchor+STEP-p.firstObservedAt;p.lastAppearanceLeadToAnchorCloseMs=anchor+STEP-p.lastAppearedAt;}
     stamp(p,p.atClose?'AT_CLOSE':'NOT_AT_CLOSE',recordedAt,{nativeClosed:true});
    }
   }
   for(const e of r.events){
    if(!['CONFIRMED','INVALIDATED'].includes(e.kind)||e.observedTime!==anchor)continue;
    const p=ledger.get(e.id);
    if(p?.state==='UNRESOLVED'){
     p.state=e.kind;p.resolvedAt=recordedAt;p.resolutionCandleCloseAt=anchor+STEP;
     if(e.kind==='CONFIRMED'){
      p.exactOriginal=(r.confirmed??[]).some(v=>v.anchorTime===e.anchorTime&&v.time===anchor&&v.side===e.side&&v.tag===e.tag);
      // The scheduled close is a comparison benchmark, not a real-time order or price.
      p.leadToConfirmationCloseMs=p.resolutionCandleCloseAt-p.firstObservedAt;
      p.lastAppearanceLeadToConfirmationCloseMs=p.resolutionCandleCloseAt-p.lastAppearedAt;
     }
     stamp(e,e.kind,recordedAt,{nativeClosed:true,exactOriginal:p.exactOriginal??null});
    }
   }
   closures.push({anchor,recordedAt,row,lastSnapshot:previous?.row??null,closeOnlyMarkers:[...atClose].filter(id=>!ledger.has(id))});
   bars.push(s);candles.push(row);anchor+=STEP;previous=null;active=new Map();bar=null;
  },
  report(){
   const rows=[...ledger.values()],all=[...bars,...(bar?[bar]:[])];
   return {symbol,initialAnchor,bars:all,closedBars:closures.length,observations:observations.length,changedSnapshots:all.reduce((n,b)=>n+b.changed,0),appeared:transitions.filter(e=>e.kind==='APPEARED').length,disappeared:transitions.filter(e=>e.kind==='DISAPPEARED').length,uniqueProvisional:rows.length,notAtClose:rows.filter(p=>p.state==='NOT_AT_CLOSE').length,confirmed:rows.filter(p=>p.state==='CONFIRMED').length,invalidated:rows.filter(p=>p.state==='INVALIDATED').length,unresolved:rows.filter(p=>p.state==='UNRESOLVED'||p.state==='OPEN').length,awaitingRightBars:rows.filter(p=>p.state==='UNRESOLVED').length,openAtEnd:rows.filter(p=>p.state==='OPEN').length,exactOriginalConfirmed:rows.filter(p=>p.state==='CONFIRMED'&&p.exactOriginal===true).length,confirmedWithoutExactOriginal:rows.filter(p=>p.state==='CONFIRMED'&&p.exactOriginal!==true).length,confirmedTiming:rows.filter(p=>p.state==='CONFIRMED').map(p=>({id:p.id,anchorTime:p.anchorTime,tag:p.tag,side:p.side,appearances:p.appearances,firstObservedAt:p.firstObservedAt,lastAppearedAt:p.lastAppearedAt,resolvedAt:p.resolvedAt,resolutionCandleCloseAt:p.resolutionCandleCloseAt,leadToAnchorCloseMs:p.leadToAnchorCloseMs,lastAppearanceLeadToAnchorCloseMs:p.lastAppearanceLeadToAnchorCloseMs,leadToConfirmationCloseMs:p.leadToConfirmationCloseMs,lastAppearanceLeadToConfirmationCloseMs:p.lastAppearanceLeadToConfirmationCloseMs,exactOriginal:p.exactOriginal}))};
  }
 };
}
// A long run has explicit quality coverage, not merely a couple of samples.
// Up to 60s may be needed for independent native closure verification.
export function assessLongCoverage(bars,start,end,targetBars=8){
 return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&end-start>=targetBars*STEP&&bars.length===targetBars+1&&bars.every((b,i)=>{
  if(b.observations<2||b.firstAt==null||b.lastAt==null||b.maxGapMs>20000)return false;
  if(i>0&&b.anchor!==bars[i-1].anchor+STEP)return false;
  const firstDeadline=i===0?start+30000:b.anchor+70000;
  const lastDeadline=i===targetBars?end-20000:b.anchor+STEP-20000;
  return b.firstAt<=firstDeadline&&b.lastAt>=lastDeadline&&(i===targetBars||b.changed>=1);
 });
}
export async function captureRollover(symbol,{targetBars=3,fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000)})}),Socket=globalThis.WebSocket,now=Date.now}={}){
 need(SYMBOLS.includes(symbol)&&typeof Socket==='function'&&[3,8].includes(targetBars),'FRANK_ROLL_SCOPE');
 const evidence={symbol,closedReads:[],frames:[],errors:[],skipped:{boundary:0,contextPending:0},heartbeats:{sent:0,received:0}};
 const policy={researchOnly:true,noTrading:true,noPromotion:true,liveSignalsChanged:false,tickTested:false,candleAnchorInferredFromEventTime:true,paidCalls:0};
 let observer,ws,opened=false,loading=false,stop=false,failed=false,heartbeat,start;
 const problem=(code)=>{evidence.errors.push(String(code).slice(0,200));failed=true;};
 async function native(from,to){
  const a=await read(fetchPage,'15m',from,to,STEP,150,symbol),b=await read(fetchPage,'15m',from,to,STEP,100,symbol);
  const verified=verifyReads(a,b,from,to,STEP);
  evidence.closedReads.push({from,to,a,b,verifiedAt:now(),normalizations:verified.changes.length});
  return verified.candles;
 }
 try{
  let anchor=anchorOf(now());
  if(now()>anchor+STEP-120000){await sleep(anchor+STEP-now()+6000);anchor=anchorOf(now())}
  const context=await native(anchor-492*STEP,anchor);
  need(anchor===anchorOf(now())&&now()<anchor+STEP-60000,'FRANK_ROLL_START_RETRY');
  observer=createObserver(context.slice(12),symbol);start=now();
  const end=targetBars===8?Math.max(start+targetBars*STEP,anchor+targetBars*STEP+80000):anchor+targetBars*STEP+80000;
  let lastRetryAt=0;
  async function roll(){
   if(stop||loading||observer.anchor>=anchorOf(now())||now()<observer.anchor+STEP+6000)return;
   if(now()-lastRetryAt<5000)return;
   lastRetryAt=now();loading=true;
   try{
    const old=observer.anchor,end=old+STEP;
    need(anchorOf(now())===end,'FRANK_ROLL_MISSED_CANDLE');
    const candles=await native(old-12*STEP,end);
    const previous=observer.prefix.slice(-12);
    need(previous.every((b,i)=>same(b,candles[i])),'FRANK_ROLL_CONTEXT_CHANGED');
    observer.close(candles.at(-1),now());
   }catch(e){
    evidence.lastCloseError=String(e.message).slice(0,200);
    if(now()>observer.anchor+STEP+60000)problem('CLOSE_UNVERIFIED '+evidence.lastCloseError);
   }finally{loading=false;}
  }
  ws=new Socket(URL);
  const done=new Promise(resolve=>{
   const finish=()=>{if(stop)return;stop=true;clearInterval(heartbeat);clearInterval(poll);clearTimeout(deadline);try{ws.close()}catch{}resolve()};
   const deadline=setTimeout(finish,Math.max(1,end-now()));
   const poll=setInterval(()=>{if(failed){finish();return}void roll();},1000);
   ws.addEventListener('open',()=>{
    opened=true;
    const send=m=>{try{ws.send(JSON.stringify(m))}catch(e){problem('SOCKET_SEND '+e.message)}};
    send({op:'subscribe',args:[{symbol,ch:CHANNEL}]});
    heartbeat=setInterval(()=>{send({op:'ping',ping:Math.floor(now()/1000)});evidence.heartbeats.sent++},20000);
   });
   ws.addEventListener('error',()=>{problem('SOCKET_ERROR');finish()});
   ws.addEventListener('close',e=>{if(!stop){problem('EARLY_SOCKET_CLOSE '+e.code);finish()}});
   ws.addEventListener('message',e=>{
    if(stop)return;
    const receivedAt=now();
    if(evidence.frames.length>=(targetBars===8?30000:15000)){problem('FRAME_LIMIT');return}
    if(typeof e.data!=='string'||e.data.length>100000){problem('FRAME_FORMAT');return}
    let msg;try{msg=JSON.parse(e.data)}catch{problem('INVALID_JSON');return}
    if(msg.op==='ping'&&msg.pong!=null){evidence.heartbeats.received++;return}
    const frame={receivedAt,msg};evidence.frames.push(frame);
    if(msg.symbol!==symbol||msg.ch!==CHANNEL)return;
    const t=Number(msg.ts),a=anchorOf(t);
    if(Number.isSafeInteger(t)&&(t<a+5000||t>=a+STEP-5000||receivedAt<a+5000||receivedAt>=a+STEP-5000)){
     frame.skipped='BOUNDARY';evidence.skipped.boundary++;return;
    }
    try{
     // Wait for independent native close verification before evaluating
     // any snapshot of the next anchor. Never replay skipped frames as live.
     if(Number.isSafeInteger(t)&&Math.abs(receivedAt-t)<=5000&&(a!==observer.anchor||loading)){frame.skipped='CONTEXT_PENDING';evidence.skipped.contextPending++;return}
     const p=parseMarket(msg,receivedAt,symbol,observer.previousClosed);
     if(!p)return;
     if(p.row.time!==observer.anchor||loading){frame.skipped='CONTEXT_PENDING';evidence.skipped.contextPending++;return}
     observer.observe(p,receivedAt,now());
     if(p.normalization)frame.normalization=p.normalization;
    }catch(e){frame.rejected=e.message;}
   });
  });
  await done;
  if(loading){for(let i=0;i<150&&loading;i++)await sleep(100)}
 }catch(e){problem(e.message)}
 const summary=observer?.report()??{symbol,closedBars:0,observations:0,bars:[]};
 const rejected=evidence.frames.filter(f=>f.rejected).length;
 const normalized=evidence.frames.filter(f=>f.normalization).length;
 const endedAt=now();
 const coverage=targetBars===8?assessLongCoverage(summary.bars,start,endedAt,targetBars):summary.bars.length>=4&&summary.bars.slice(0,3).every(b=>b.observations>=2&&b.changed>=1)&&summary.bars[3].observations>=2;
 const status=opened&&!failed&&!loading&&summary.closedBars===targetBars&&coverage&&rejected===0?'FRANK_ROLLOVER_VERIFIED':'FRANK_ROLLOVER_INCOMPLETE';
 if(observer)Object.assign(evidence,{observations:observer.observations,transitions:observer.transitions,ledger:[...observer.ledger.values()],closures:observer.closures});
 return {evidence,report:{...summary,status,targetBars,start,endedAt,durationMs:start==null?null:endedAt-start,opened,rejected,normalized,coverage,skipped:evidence.skipped,heartbeats:evidence.heartbeats,errors:evidence.errors,lastCloseError:evidence.lastCloseError??null,sourceSha256:sha(evidence),...policy}};
}

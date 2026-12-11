/* Research-only Frank current-bar provisional divergence lifecycle.
 * Exact existing two-left/two-right pivot and previous-two confirmed pivots.
 * At closed bar t: zero-right provisional; invalidate on any conflicting
 * extreme at t+1/t+2, or confirm at t+2. No backdating event availability.
 * Historical OHLC cannot test intrabar appearance/disappearance. */
import {createHash} from 'node:crypto';
import {createStreamingReplay} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-originals.mjs';
export const PROTOCOL='CJ_FRANK_ZERO_RIGHT_LIFECYCLE_V1';
export const POLICY=Object.freeze({exploratoryOnly:true,trainingOnly:true,holdoutUsed:false,closedBarOnly:true,intrabarTested:false,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false});
const need=(x,m)=>{if(!x)throw Error(m)},valid=x=>typeof x==='number'&&Number.isFinite(x),sha=x=>createHash('sha256').update(x).digest('hex');
const sides=[['long','low',1],['short','high',-1]];
function typeFor(row,field,sign,prior){
 for(const q of prior.slice(-2)){
  if(!valid(row.osc)||!valid(q.osc))continue;
  if(sign*row[field]<sign*q.price&&sign*row.osc>sign*q.osc)return sign===1?'R+':'R-';
  if(sign*row[field]>sign*q.price&&sign*row.osc<sign*q.osc)return sign===1?'H+':'H-';
 }
 return null;
}
export function createLifecycle(){
 let index=0,last=null;const ring=[],prior={long:[],short:[]},pending=[];
 return {consume(bar,osc){
  need(Number.isSafeInteger(bar.time)&&(last===null||bar.time>last)&&valid(bar.low)&&valid(bar.high)&&bar.low<=bar.high,'FRANK_LIFECYCLE_BAR');
  const row={time:bar.time,low:bar.low,high:bar.high,osc,index},out=[],confirmed=[];
  ring.push(row);if(ring.length>5)ring.shift();
  // Resolve existing provisional markers using only the newly available bar.
  for(let j=pending.length-1;j>=0;j--){
   const p=pending[j],age=index-p.index;
   need(age===1||age===2,'FRANK_LIFECYCLE_AGE');
   if(p.sign*row[p.field]<=p.sign*p.price){
    out.push({id:p.id,kind:'INVALIDATED',anchorTime:p.anchorTime,observedTime:row.time,side:p.side,tag:p.tag,age});pending.splice(j,1);
   }else if(age===2){
    out.push({id:p.id,kind:'CONFIRMED',anchorTime:p.anchorTime,observedTime:row.time,side:p.side,tag:p.tag,age});pending.splice(j,1);
   }
  }
  // Independently reproduce original confirmed events and update pivot history.
  // A same-bar older pivot becomes available before considering the new one.
  if(ring.length===5){
   const center=ring[2];
   for(const [side,field,sign] of sides){
    if(!ring.every((r,j)=>j===2||sign*r[field]>sign*center[field]))continue;
    const tag=typeFor(center,field,sign,prior[side]);
    if(tag)confirmed.push({time:row.time,side,tag,anchorTime:center.time});
    prior[side].push({price:center[field],osc:center.osc});if(prior[side].length>10)prior[side].shift();
   }
  }
  if(ring.length>=3){
   for(const [side,field,sign] of sides){
    if(!ring.slice(-3,-1).every(r=>sign*r[field]>sign*row[field]))continue;
    const tag=typeFor(row,field,sign,prior[side]);if(!tag)continue;
    const id=sha(JSON.stringify([PROTOCOL,row.time,side,tag]));
    pending.push({id,index,anchorTime:row.time,side,field,sign,tag,price:row[field]});
    out.push({id,kind:'PROVISIONAL',anchorTime:row.time,observedTime:row.time,side,tag,age:0});
   }
  }
  // Chronological append-only lifecycle; deterministic ordering within a bar.
  last=row.time;index++;
  return {events:out.sort((a,b)=>a.id.localeCompare(b.id)),confirmed};
 },finish(){return {unresolved:pending.map(p=>({id:p.id,anchorTime:p.anchorTime,side:p.side,tag:p.tag})),bars:index};}};
}
export function replayFrank(bars,config){
 const x=createStreamingReplay(config),l=createLifecycle(),events=[],confirmed=[];
 for(const b of bars){
  const state=x.consume(b),r=l.consume(b,state.frank.oscillator);
  const stripped=r.confirmed.map(({time,side,tag})=>({time,side,tag}));
  need(JSON.stringify(stripped)===JSON.stringify(state.events.frank_divergence),'FRANK_ORIGINAL_PARITY');
  events.push(...r.events);confirmed.push(...r.confirmed);
 }
 x.finish();return {events,confirmed,...l.finish()};
}
export function evaluateFrank(bars,config,warmup,baselineSha){
 need(bars.length>warmup+30&&Number.isInteger(warmup)&&warmup>=150,'FRANK_TRAINING_SCOPE');
 const a=replayFrank(bars,config),original=a.confirmed.map(({time,side,tag})=>({time,side,tag}));
 need(sha(original.map(x=>JSON.stringify(x)+'\n').join(''))===baselineSha,'FRANK_V5_RECEIPT_PARITY');
 for(const cut of [Math.floor(bars.length/3),Math.floor(bars.length*2/3)]){
  const p=replayFrank(bars.slice(0,cut),config),end=bars[cut-1].time;
  need(JSON.stringify(p.events)===JSON.stringify(a.events.filter(e=>e.observedTime<=end)),'FRANK_PREFIX_LIFECYCLE');
  need(JSON.stringify(p.confirmed)===JSON.stringify(a.confirmed.filter(e=>e.time<=end)),'FRANK_PREFIX_CONFIRMED');
 }
 const start=bars[warmup].time,byTag={},ledger=new Map();
 for(const e of a.events){
  if(e.anchorTime<start)continue;
  if(e.kind==='PROVISIONAL'){need(!ledger.has(e.id),'FRANK_DUPLICATE_ALERT');ledger.set(e.id,{...e,status:'UNRESOLVED'});}
  else{const p=ledger.get(e.id);need(p&&p.status==='UNRESOLVED','FRANK_ORPHAN_RESOLUTION');p.status=e.kind;p.resolvedTime=e.observedTime;p.resolutionAge=e.age;}
 }
 // Match on anchor, side and type, never merely a tag on an unrelated candle.
 const actual=new Set(a.confirmed.map(e=>[e.anchorTime,e.side,e.tag].join('|')));
 const realEligible=a.confirmed.filter(e=>e.anchorTime>=start);
 const matched=new Set();
 for(const p of ledger.values()){
  const k=[p.anchorTime,p.side,p.tag].join('|'),g=byTag[p.tag]??={provisional:0,confirmed:0,invalidated:0,unresolved:0,exactMatches:0,changedTypeOrReference:0};
  g.provisional++;g[p.status.toLowerCase()]++;
  if(p.status==='CONFIRMED'){
   if(actual.has(k)){g.exactMatches++;matched.add(k);}else g.changedTypeOrReference++;
  }
 }
 const sum=k=>Object.values(byTag).reduce((n,g)=>n+g[k],0);
 // Compact immutable audit trail, including cancelled alerts. ID derivable from protocol, anchor, side, tag.
 const ledgerRows=[...ledger.values()].map(p=>[p.anchorTime,p.side,p.tag,p.status,p.resolvedTime??null,p.resolutionAge??null]);
 need(sum('provisional')===sum('confirmed')+sum('invalidated')+sum('unresolved'),'FRANK_ACCOUNTING');
 return {protocol:PROTOCOL,trainingBars:bars.length,warmup,prefixChecks:2,baselineParity:true,byTag,provisional:sum('provisional'),confirmed:sum('confirmed'),invalidated:sum('invalidated'),unresolved:sum('unresolved'),exactMatches:sum('exactMatches'),changedTypeOrReference:sum('changedTypeOrReference'),originalConfirmed:realEligible.length,originalNotAnticipated:realEligible.length-matched.size,ledgerColumns:['anchorTime','side','tag','status','resolvedTime','resolutionAge'],ledgerRows,ledgerSha256:sha(JSON.stringify(ledgerRows)),...POLICY};
}

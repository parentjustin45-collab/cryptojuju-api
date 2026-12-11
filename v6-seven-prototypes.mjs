/* Seven independent V6 research candidates over immutable V5 events.
 * One causal, predeclared rule: keep a target event when its feature is at
 * least the median of the previous 32 same-channel/side/tag V5 events.
 * 16 finite historical samples minimum; pass through until ready.
 * All samples enter history even if suppressed. No future prices or pivot
 * labels in the policy, no optimization, no new entries or retimed signals. */
import {createHash} from 'node:crypto';
import {createStreamingReplay} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-originals.mjs';
import {createExperimentalStream} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {signature} from './vector-technical-signatures.mjs';
import {describeWindow} from './technical-learning.mjs';
import {atr14,findPivots} from './vendor/cryptojuju-charts/backtest/agents/render/state-pivot-observer.mjs';
import {scoreFold} from './vendor/cryptojuju-charts/backtest/agents/render/historical-single-change-experiments.mjs';
import {createTradeStream} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
import {PROTOCOL as COSTS} from './vendor/cryptojuju-charts/backtest/agents/render/prospective-validation.mjs';
export const PROTOCOL='CJ_V6_SEVEN_CAUSAL_FILTERS_V1';
export const SELECTION_SHA='ff32efc4fcda59ec63b8ebc6e5a69f248d2befc91e1a56f2b45728256d26d76c';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const rows=[
 ['7712f7f8e17866ec6e02fb7df847bc3baf4754ea860ea1443383fdbb7634b46d','speed','short','bearMid','outside','frankOscillator'],
 ['5e76d54a999eb832ee33a7dac3f7d2bb98ddf789948bf4ff4826e31824c08b49','speed','short','bearHigh','outside','frankOscillator'],
 ['0dc79a6fd35400f13d85a01df9ff14ef8780c1701afd7e46a4c9d56a582ee47b','speed','long','bullHigh','late','lowerWickRatio'],
 ['9ff2adbdd0a21ae86d697f247f30dcb205546af970b65bdf5e8a3f6544cf6249','momfusion','short','momentum_fusion','early','rangeAtr_delta5'],
 ['dfd69e1c1357186c4a4bb273ca6e05a05c128fa00b1687d81f4d6343cdb31664','momfusion','long','momentum_fusion','outside','rangeAtr'],
 ['78ba481e389be154929e7f96a81c5a2729d51fbfa4a6a934b806d968476e5ad4','cipher','short','cj_cipher_wt','early','rangeAtr'],
 ['41b040344c9d3e54513033c60d79317c3def5b731dc904db4fb1d3b6c011bc36','cipher','long','cj_cipher_wt','early','strengthBalance']
];
export const RULE=Object.freeze({window:32,minSamples:16,threshold:'PRIOR_TARGET_EVENT_MEDIAN',comparison:'GTE',missing:'PASS_THROUGH_NO_SAMPLE',update:'ALL_FINITE_TARGET_EVENTS_AFTER_DECISION',action:'SUPPRESS_ONLY',noRetiming:true});
export const SPECS=Object.freeze(rows.map(([sourceId,agent,side,tag,contrast,feature])=>{
 const definition={protocol:PROTOCOL,sourceId,agent,channel:agent==='momfusion'?'momentum':agent,side,tag,contrast,feature,direction:1,rule:RULE};
 return Object.freeze({...definition,id:sha(JSON.stringify(definition))});
}));
export const POLICY=Object.freeze({exploratoryOnly:true,trainingOnly:true,holdoutUsed:false,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false,noParameterSearch:true,freshProspectiveAfterFreezeRequired:true});
export function verifySelection(row){
 need(row?.sha===SELECTION_SHA&&typeof row.report==='string'&&sha(row.report)===SELECTION_SHA,'V6_SELECTION_HASH');
 const p=JSON.parse(row.report);need(p.protocol==='CJ_V6_CANDIDATE_SELECTION_V1'&&p.inputCount===344&&p.clusterCount===177&&p.shortlist?.length===7&&p.holdoutUsed===false&&p.signalChanges===false&&p.noPromotion===true,'V6_SELECTION_SCOPE');
 for(const s of SPECS){const x=p.shortlist.find(x=>x.sourceId===s.sourceId);need(x&&['agent','side','tag','contrast','feature','direction'].every(k=>x[k]===s[k])&&x.status==='DESIGN_REQUIRED_NOT_BACKTESTED','V6_SELECTION_DEFINITION');}
 return p;
}
const median=a=>{const b=[...a].sort((x,y)=>x-y);return (b[(b.length-1)>>1]+b[b.length>>1])/2;};
export function createFilter(spec){
 need(SPECS.some(s=>s.id===spec.id&&JSON.stringify(s)===JSON.stringify(spec)),'V6_RULE_SCOPE');
 let last=null;const history=[],counts={target:0,kept:0,suppressed:0,warmup:0,missing:0};
 return {consume(time,events,features){
  need(Number.isSafeInteger(time)&&(last===null||time>last)&&Array.isArray(events)&&events.every(e=>e.time===time&&['long','short'].includes(e.side)),'V6_FILTER_INPUT');
  last=time;const value=features?.[spec.feature],finite=typeof value==='number'&&Number.isFinite(value);
  // Same-bar targets share the pre-bar threshold; no intra-bar order dependence.
  const ready=history.length>=RULE.minSamples,threshold=ready?median(history):null;
  let updates=0;const out=[];
  for(const e of events){
   if(e.side!==spec.side||e.tag!==spec.tag){out.push(e);continue;}
   counts.target++;
   if(!finite){counts.missing++;counts.kept++;out.push(e);continue;}
   updates++;
   if(!ready){counts.warmup++;counts.kept++;out.push(e);}
   else if(value>=threshold){counts.kept++;out.push(e);}
   else counts.suppressed++;
  }
  for(let j=0;j<updates;j++){history.push(value);if(history.length>RULE.window)history.shift();}
  return out;
 },finish(){need(counts.target===counts.kept+counts.suppressed,'V6_FILTER_ACCOUNTING');return {...counts,historySize:history.length};}};
}
const channels=['speed','momentum','cipher'];
const hashEvents=events=>{const h=createHash('sha256');for(const e of events)h.update(JSON.stringify(e)+'\n');return h.digest('hex');};
export function replay(bars,config,tf){
 const x=createStreamingReplay({...config,includeState:true}),v=createExperimentalStream(config),ring=[],filters=SPECS.map(createFilter);
 const baseline=Object.fromEntries(channels.map(c=>[c,[]])),candidates=Object.fromEntries(SPECS.map(s=>[s.id,[]]));
 for(const b of bars){
  const state=x.consume(b),next=v.consume(b);
  ring.push(signature(b,state,next));if(ring.length>6)ring.shift();
  const features=ring.length===6?describeWindow(ring,tf,b.time):{};
  for(const ch of channels)baseline[ch].push(...next.events[ch+'|v5']);
  for(let i=0;i<SPECS.length;i++){const s=SPECS[i];candidates[s.id].push(...filters[i].consume(b.time,next.events[s.channel+'|v5'],features));}
 }
 x.finish();v.finish();
 return {baseline,candidates,counts:Object.fromEntries(SPECS.map((s,i)=>[s.id,filters[i].finish()]))};
}
function subset(base,variant,s){
 let i=0;for(const e of base){const same=JSON.stringify(e)===JSON.stringify(variant[i]);if(same)i++;else need(e.side===s.side&&e.tag===s.tag,'V6_UNRELATED_EVENT_REMOVED');}
 need(i===variant.length,'V6_EVENT_ADDED_OR_RETIMED');
}
export function evaluate(bars,config,tf,warmup,receipts){
 need(bars.length>warmup+30&&warmup>=150,'V6_TRAINING_SCOPE');
 const all=replay(bars,config,tf);
 for(const ch of channels){const r=receipts.find(x=>x.channel===ch);need(r&&hashEvents(all.baseline[ch])===r.candidate.eventSha256,'V6_V5_EVENT_PARITY');}
 for(const cut of [Math.floor(bars.length/3),Math.floor(bars.length*2/3)]){
  const prefix=replay(bars.slice(0,cut),config,tf),end=bars[cut-1].time;
  for(const ch of channels)need(hashEvents(prefix.baseline[ch])===hashEvents(all.baseline[ch].filter(e=>e.time<=end)),'V6_BASE_PREFIX');
  for(const s of SPECS)need(hashEvents(prefix.candidates[s.id])===hashEvents(all.candidates[s.id].filter(e=>e.time<=end)),'V6_CANDIDATE_PREFIX');
 }
 const atr=atr14(bars),idx=new Map(bars.map((b,i)=>[b.time,i])),end=bars.length,pivots=findPivots(bars,atr,warmup,end);
 function study(signals){
  const bySide=scoreFold(bars,atr,idx,pivots,{signals},warmup,end),sum=k=>Object.values(bySide).reduce((n,x)=>n+x[k],0);
  const eligible=sum('eligible'),matched=sum('early')+sum('on')+sum('late'),p=sum('pivots');
  const perBar=new Map();for(const e of signals){const a=perBar.get(e.time)??[];a.push(e);perBar.set(e.time,a);}
  const simulations=COSTS.costs.map(cost=>{const sim=createTradeStream({startIndex:warmup,cost});for(const b of bars)sim.consume(b,perBar.get(b.time)??[]);return sim.finish();});
  return {eventSha256:hashEvents(signals),metrics:{events:sum('events'),eligible,matched,pivots:p,precisionPct:eligible?100*matched/eligible:null,coveragePct:p?100*matched/p:null,early:sum('early'),on:sum('on'),late:sum('late'),redundant:sum('redundant'),missed:sum('missed'),bySide},simulations};
 }
 const baseline=Object.fromEntries(channels.map(c=>[c,study(all.baseline[c])]));
 for(const ch of channels)need(JSON.stringify(baseline[ch])===JSON.stringify(receipts.find(r=>r.channel===ch).candidate),'V6_V5_METRIC_PARITY');
 const comparisons=SPECS.map(s=>{const e=all.candidates[s.id];subset(all.baseline[s.channel],e,s);need(all.baseline[s.channel].length-e.length===all.counts[s.id].suppressed,'V6_REMOVAL_COUNT');return {id:s.id,sourceId:s.sourceId,channel:s.channel,counts:all.counts[s.id],baseline:baseline[s.channel],candidate:study(e)};});
 return {comparisons,prefixChecks:2,baselineParity:true,trainingBars:bars.length,warmup,...POLICY};
}

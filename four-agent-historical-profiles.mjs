/* Historical technical profiles for four agents, distinct from human labels.
 * Reuses frozen V5 training receipts; only 70% training prefix enters replay.
 * Future pivots are retrospective labels, never signal-time inputs. */
import {createHash} from 'node:crypto';
import {signature} from './vector-technical-signatures.mjs';
import {describeWindow} from './technical-learning.mjs';
import {createStreamingReplay} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-originals.mjs';
import {createExperimentalStream} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {atr14,findPivots} from './vendor/cryptojuju-charts/backtest/agents/render/state-pivot-observer.mjs';
export const PROTOCOL='CJ_FOUR_AGENT_HISTORICAL_PROFILES_V1';
export const CHANNELS=Object.freeze({speed:'speed',frank:'frank_divergence',momfusion:'momentum',cipher:'cipher'});
const need=(x,m)=>{if(!x)throw Error(m)},sha=x=>createHash('sha256').update(x).digest('hex');
const hashEvents=es=>{const h=createHash('sha256');for(const e of es)h.update(JSON.stringify(e)+'\n');return h.digest('hex');};
export function classifyEvents(events,pivots,index,atr,start,end){
 const pmap=new Set(pivots.map(p=>p.side+'|'+p.index)),used=new Set(),chosen=new Map(),near=new Set(),eligible=[],candidates=[];
 for(let k=0;k<events.length;k++){
  const e=events[k],i=index.get(e.time);need(Number.isInteger(i)&&['long','short'].includes(e.side),'FOUR_EVENT');
  if(i<start||i>=end)continue;
  if(i<Math.max(start+12,14)||i>=end-12||!(atr[i]>0))continue;
  eligible.push(k);
  for(let d=-3;d<=3;d++){const key=e.side+'|'+(i+d);if(pmap.has(key)){near.add(k);candidates.push({k,key,delta:-d});}}
 }
 candidates.sort((a,b)=>Math.abs(a.delta)-Math.abs(b.delta)||a.k-b.k||a.key.localeCompare(b.key));
 for(const c of candidates)if(!chosen.has(c.k)&&!used.has(c.key)){chosen.set(c.k,c.delta<0?'early':c.delta>0?'late':'on');used.add(c.key);}
 return eligible.map(k=>({event:events[k],index:index.get(events[k].time),category:chosen.get(k)??(near.has(k)?'redundant':'outside')}));
}
const add=(map,key,features)=>{const g=map[key]??={n:0,features:{}};g.n++;for(const [k,v] of Object.entries(features)){if(!Number.isFinite(v))continue;const a=g.features[k]??={n:0,mean:0,m2:0,min:v,max:v};a.n++;const d=v-a.mean;a.mean+=d/a.n;a.m2+=d*(v-a.mean);a.min=Math.min(a.min,v);a.max=Math.max(a.max,v);}};
export function study(bars,config,tf,warmup,comparisons){
 need(bars.length>warmup+30,'FOUR_SCOPE');
 const original=createStreamingReplay(config),v5=createExperimentalStream(config),events={};
 for(const ch of Object.values(CHANNELS))for(const v of ['original','v5'])events[ch+'|'+v]=[];
 for(const b of bars){const x=original.consume(b),v=v5.consume(b);for(const ch of Object.values(CHANNELS)){events[ch+'|original'].push(...x.events[ch]);events[ch+'|v5'].push(...v.events[ch+'|v5']);}}
 original.finish();v5.finish();
 const atr=atr14(bars),index=new Map(bars.map((b,i)=>[b.time,i])),pivots=findPivots(bars,atr,warmup,bars.length),wants=new Map(),profiles={},counts={};
 for(const [indicator,ch] of Object.entries(CHANNELS)){
  const c=comparisons.find(x=>x.channel===ch);need(c,'FOUR_RECEIPT_CHANNEL');
  profiles[indicator]={};counts[indicator]={};
  for(const variant of ['original','v5']){
   const es=events[ch+'|'+variant],receipt=variant==='original'?c.baseline:c.candidate;
   need(hashEvents(es)===receipt.eventSha256,'FOUR_EVENT_PARITY');
   const labels=classifyEvents(es,pivots,index,atr,warmup,bars.length),bySide={long:{},short:{}};
   for(const l of labels){const side=l.event.side,cat=l.category;bySide[side][cat]=(bySide[side][cat]??0)+1;const a=wants.get(l.index)??[];a.push({indicator,variant,...l});wants.set(l.index,a);}
   for(const side of ['long','short'])for(const cat of ['early','on','late','redundant','outside'])need((bySide[side][cat]??0)===receipt.metrics.bySide[side][cat],'FOUR_LABEL_PARITY');
   counts[indicator][variant]={eventSha256:receipt.eventSha256,eligible:labels.length,bySide,referenceMetrics:receipt.metrics};
  }
 }
 // Second streaming pass only extracts new causal feature profiles, not new backtest scores.
 const stream=createStreamingReplay({...config,includeState:true}),candidate=createExperimentalStream(config),ring=[];
 for(let i=0;i<bars.length;i++){
  const b=bars[i],x=stream.consume(b),v=candidate.consume(b);
  ring.push(signature(b,x,v));if(ring.length>6)ring.shift();
  if(!wants.has(i))continue;
  const features=describeWindow(ring,tf,b.time);
  for(const l of wants.get(i)){need(/^[A-Za-z0-9_+.-]{1,100}$/.test(l.event.tag),'FOUR_EVENT_TAG');add(profiles[l.indicator],[l.variant,l.event.side,l.event.tag,l.category].join('|'),features);}
 }
 stream.finish();candidate.finish();
 for(const p of Object.values(profiles))for(const g of Object.values(p))for(const a of Object.values(g.features)){a.sd=a.n>1?Math.sqrt(Math.max(0,a.m2/(a.n-1))):null;delete a.m2;}
 const contrasts={};
 for(const [indicator,p] of Object.entries(profiles)){
  const out=[];for(const [k,a] of Object.entries(p)){if(!k.endsWith('|on'))continue;
   for(const cat of ['early','late','redundant','outside']){const b=p[k.slice(0,-2)+cat];if(!b)continue;
    for(const [feature,x] of Object.entries(a.features)){const y=b.features[feature];if(!y||x.n<10||y.n<10)continue;const sd=Math.sqrt((x.sd*x.sd+y.sd*y.sd)/2);if(!(sd>0))continue;out.push({stratum:k.slice(0,-3),contrast:cat,feature,nOn:x.n,nContrast:y.n,meanOn:x.mean,meanContrast:y.mean,standardizedDifference:(x.mean-y.mean)/sd});}
   }
  }contrasts[indicator]=out;
 }
 return {protocol:PROTOCOL,counts,profiles,contrasts,trainingBars:bars.length,holdoutUsed:false,labels:'RETROSPECTIVE_PIVOT_REFERENCE_NOT_HUMAN',exploratoryOnly:true,noPromotion:true,noTrading:true,paidCalls:0};
}

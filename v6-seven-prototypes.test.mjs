import test from 'node:test';
import assert from 'node:assert/strict';
import {SPECS,RULE,createFilter,replay,evaluate,verifySelection} from './v6-seven-prototypes.mjs';
import {evaluateTraining} from './bitunix-v5-training-pilot.mjs';
import {createFrozenStream} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
import {runV6Campaign} from './v6-seven-training-campaign.mjs';
test('seven unique definitions, each changes only its own channel, side and tag',()=>{
 assert.equal(SPECS.length,7);assert.equal(new Set(SPECS.map(s=>s.id)).size,7);assert.equal(new Set(SPECS.map(s=>s.sourceId)).size,7);
 for(const s of SPECS){
  const f=createFilter(s),evt=time=>({time,side:s.side,tag:s.tag}),other=time=>({time,side:s.side==='long'?'short':'long',tag:s.tag});
  for(let i=1;i<=RULE.minSamples;i++)assert.deepEqual(f.consume(i,[evt(i)],{[s.feature]:10}),[evt(i)]);
  const t=RULE.minSamples+1;assert.deepEqual(f.consume(t,[evt(t),other(t)],{[s.feature]:1}),[other(t)]);
  assert.deepEqual(f.consume(t+1,[evt(t+1)],{[s.feature]:10}),[evt(t+1)]);
  assert.deepEqual(f.consume(t+2,[evt(t+2)],{[s.feature]:null}),[evt(t+2)]);
  const a=f.finish();assert.equal(a.suppressed,1);assert.equal(a.missing,1);assert.equal(a.target,a.kept+a.suppressed);
  assert.throws(()=>f.consume(t+2,[],{}),/V6_FILTER_INPUT/);
 }
});
test('suppressed samples enter bounded history; no same-bar self-influence',()=>{
 const s=SPECS[0],f=createFilter(s),e=time=>({time,side:s.side,tag:s.tag});
 for(let i=1;i<=32;i++)f.consume(i,[e(i)],{[s.feature]:100});
 for(let i=33;i<=49;i++)assert.deepEqual(f.consume(i,[e(i)],{[s.feature]:1}),[]);
 assert.deepEqual(f.consume(50,[e(50)],{[s.feature]:1}),[e(50)]);
 assert.equal(f.finish().historySize,32);
 const g=createFilter(s);for(let i=1;i<=16;i++)g.consume(i,[e(i)],{[s.feature]:5});
 assert.deepEqual(g.consume(17,[e(17),e(17)],{[s.feature]:4}),[]);
});
test('full seven-way engine integration on synthetic OHLC: V5 metrics, cost and event parity',()=>{
 const intervalMs=900000,priceStep=.01,config={intervalMs,priceStep};
 const bars=Array.from({length:720},(_,i)=>{
  const open=100+8*Math.sin(i*.17)+2*Math.cos(i*.61),close=open+Math.sin(i*.83)*1.7;
  return {time:1735689600000+i*intervalMs,open,close,high:Math.max(open,close)+.4+(i%5)*.2,low:Math.min(open,close)-.4-(i%7)*.2,volume:1000+(i%17)*70+(i%23===0?3000:0)};
 });
 const f=createFrozenStream(config),channels=['vector','momentum','speed','cipher','frank_divergence','frank_cross'];
 const archived=Object.fromEntries(channels.map(c=>[c,{signals:[]}]));
 for(const b of bars){const out=f.consume(b);for(const c of channels)archived[c].signals.push(...out[c+'|original']);}f.finish();
 const prior=evaluateTraining(bars,priceStep,intervalMs,archived,{trainingBars:bars.length,warmup:150});
 const r=evaluate(bars,config,'15m',150,prior.comparisons);
 assert.equal(r.comparisons.length,7);assert.equal(r.prefixChecks,2);assert.equal(r.baselineParity,true);assert.equal(r.holdoutUsed,false);
 for(const c of r.comparisons){assert.equal(c.candidate.simulations.length,3);assert.ok(c.candidate.metrics.events<=c.baseline.metrics.events);assert.equal(c.counts.target,c.counts.kept+c.counts.suppressed);}
 assert.throws(()=>evaluate(bars,config,'15m',150,prior.comparisons.map(c=>({...c,candidate:{...c.candidate,eventSha256:'bad'}}))),/V6_V5_EVENT_PARITY/);
});
test('explicit approval and immutable selection checks',async()=>{
 assert.deepEqual(await runV6Campaign(null),{status:'V6_CAMPAIGN_DISABLED'});
 assert.throws(()=>verifySelection({sha:'bad',report:'{}'}),/V6_SELECTION_HASH/);
});

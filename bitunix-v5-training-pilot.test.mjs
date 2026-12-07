import test from 'node:test';
import assert from 'node:assert/strict';
import {PLAN,evaluateTraining,runV5TrainingPilot} from './bitunix-v5-training-pilot.mjs';
import {createFrozenStream} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
test('V5 training pilot uses exactly 70% and verifies original and confirmed channels',()=>{
 let prev=100,s=17;const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const intervalMs=14400000,priceStep=.001;
 const bars=Array.from({length:PLAN.trainingBars},(_,i)=>{const open=prev,close=100+4*Math.sin(i*Math.PI/10)+.1*rnd();prev=close;return {time:(100000+i)*intervalMs,open,close,high:Math.max(open,close)+.02+.01*rnd(),low:Math.min(open,close)-.02-.01*rnd(),volume:100+Math.floor(rnd()*900)+(i%11===0?3000:0)};});
 const f=createFrozenStream({priceStep,intervalMs}),channels=['vector','momentum','speed','cipher','frank_divergence','frank_cross'],archive=Object.fromEntries(channels.map(k=>[k,{signals:[]}]));
 for(const b of bars){const e=f.consume(b);for(const c of channels)archive[c].signals.push(...e[c+'|original']);}f.finish();
 const r=evaluateTraining(bars,priceStep,intervalMs,archive);
 assert.equal(r.comparisons.length,5);assert.equal(r.originalParity,true);assert.equal(r.prefixChecks,2);assert.ok(r.pivots>0);
 assert.equal(r.comparisons.flatMap(x=>[...x.baseline.simulations,...x.candidate.simulations]).length,30);
 for(const k of ['cipher','frank_divergence']){const x=r.comparisons.find(x=>x.channel===k);assert.deepEqual(x.baseline,x.candidate);assert.equal(r.alerts[k+'|v5'].notTradeEntries,true);}
 assert.throws(()=>evaluateTraining(bars.slice(1),priceStep,intervalMs,archive),/TRAINING_SCOPE/);
 const corrupt=structuredClone(archive);corrupt.speed.signals.pop();assert.throws(()=>evaluateTraining(bars,priceStep,intervalMs,corrupt),/ARCHIVE_ORIGINAL_PARITY_SPEED/);
});
test('no explicit approval means no database access',async()=>{assert.deepEqual(await runV5TrainingPilot({connect(){throw Error('unexpected DB access');}}),{status:'V5_PILOT_DISABLED'});});

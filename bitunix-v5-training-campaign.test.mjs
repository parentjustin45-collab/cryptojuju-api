import test from 'node:test';
import assert from 'node:assert/strict';
import {PLAN as PILOT,evaluateTraining} from './bitunix-v5-training-pilot.mjs';
import {plans,remaining,runV5TrainingCampaign,verifyReport} from './bitunix-v5-training-campaign.mjs';
import {createFrozenStream} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
const key=x=>x.symbol+'|'+x.timeframe;
test('25 audited pairs, 24 remaining, never replay pilot or blocked/saved pair',()=>{
 assert.equal(plans.length,25);assert.equal(remaining(new Set()).length,24);
 assert.ok(!remaining(new Set()).some(x=>key(x)===key(PILOT)));
 assert.equal(remaining(new Set([key(remaining(new Set())[0])])).length,23);
 assert.equal(remaining(new Set(),new Set([key(remaining(new Set())[0])])).length,23);
 assert.equal(plans.filter(x=>x.warmup===150).length,5);
 assert.ok(plans.every(x=>x.trainingBars===Math.floor(x.bars*.7)&&x.holdoutUsed===false));
 assert.equal(remaining(new Set(plans.map(key))).length,0);
});
test('disabled campaign does not touch DB',async()=>{
 assert.deepEqual(await runV5TrainingCampaign({connect(){throw Error('DB access');}}),{status:'V5_CAMPAIGN_DISABLED'});
});
function fixture(plan,intervalMs){
 let prev=100,s=17;const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const bars=Array.from({length:plan.trainingBars},(_,i)=>{const open=prev,close=100+4*Math.sin(i*Math.PI/10)+.1*rnd();prev=close;return {time:(100000+i)*intervalMs,open,close,high:Math.max(open,close)+.02+.01*rnd(),low:Math.min(open,close)-.02-.01*rnd(),volume:100+Math.floor(rnd()*900)+(i%11===0?3000:0)};});
 const f=createFrozenStream({priceStep:.001,intervalMs}),archive=Object.fromEntries(['vector','momentum','speed','cipher','frank_divergence','frank_cross'].map(k=>[k,{signals:[]}]));
 for(const b of bars){const e=f.consume(b);for(const c of Object.keys(archive))archive[c].signals.push(...e[c+'|original']);}f.finish();
 return {bars,archive};
}
for(const [symbol,timeframe,intervalMs] of [['HYPEUSDT','1d',86400000],['BTCUSDT','15m',900000]]){
 test('actual plan dimensions with synthetic bars: '+symbol+' '+timeframe,()=>{
 const plan=plans.find(x=>x.symbol===symbol&&x.timeframe===timeframe),{bars,archive}=fixture(plan,intervalMs);
 const r=evaluateTraining(bars,.001,intervalMs,archive,plan);
 assert.equal(r.comparisons.length,5);assert.equal(r.prefixChecks,2);assert.ok(r.pivots>0);
 assert.ok(r.comparisons.every(x=>x.baseline.simulations.length===3&&x.candidate.simulations.length===3));
 assert.equal(r.originalParity,true);
 const report={status:'V5_TRAINING_CASE_VERIFIED',plan,trainingBars:plan.trainingBars,...r,independentValidation:false,noPromotion:true,noTrading:true,paidCalls:0};
 assert.equal(verifyReport(report,plan),report);
 assert.throws(()=>verifyReport({...report,trainingBars:plan.trainingBars+1},plan),/V5_CAMPAIGN_REPORT_SCOPE/);
 assert.throws(()=>evaluateTraining(bars.slice(1),.001,intervalMs,archive,plan),/TRAINING_SCOPE/);
 });
}

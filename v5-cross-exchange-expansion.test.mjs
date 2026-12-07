import test from 'node:test';
import assert from 'node:assert/strict';
import {plans,remaining,createEvaluation,runV5Expansion} from './v5-cross-exchange-expansion.mjs';
const key=p=>p.exchange+'|'+p.symbol+'|'+p.timeframe;
test('75 Binance and 25 distinct cohort-2 Bitunix pairs, immutable original scope excluded',()=>{
 assert.equal(plans.length,100);
 assert.equal(new Set(plans.map(key)).size,100);
 assert.equal(plans.filter(p=>p.exchange==='BINANCE_UM').reduce((s,p)=>s+p.bars,0),4476306);
 assert.equal(plans.filter(p=>p.exchange==='BITUNIX').reduce((s,p)=>s+p.bars,0),770360);
 assert.equal(plans.filter(p=>p.exchange==='BITUNIX').length,25);
 assert.equal(plans[0].exchange,'BINANCE_UM');
 assert.equal(remaining(new Set([key(plans[0])])).length,99);
 assert.equal(remaining(new Set(),new Set([key(plans[0])])).length,99);
 assert.equal(remaining(new Set(plans.map(key))).length,0);
 assert.ok(plans.every(p=>p.bars>510&&p.bars<=200000));
});
test('disabled campaign cannot touch database',async()=>{assert.deepEqual(await runV5Expansion({connect(){throw Error('DB access');}}),{status:'V5_EXPANSION_DISABLED'});});
test('compact frozen replay, original preservation, no alert executions and archived parity rejection',()=>{
 const intervalMs=900000,bars=2400,config={bars,priceStep:.001,intervalMs};
 const candles=Array.from({length:bars},(_,i)=>{const open=100+4*Math.sin((i-1)*Math.PI/10),close=100+4*Math.sin(i*Math.PI/10);return {time:(100000+i)*intervalMs,open,close,high:Math.max(open,close)+.02+(i%3)*.001,low:Math.min(open,close)-.02-(i%5)*.001,volume:100+(i%23)*5+(i%11===0?3000:0)};});
 const run=(archived=null)=>{const f=createEvaluation(config);for(const b of candles)f.consume(b);return f.finish(archived);};
 const r=run();assert.equal(r.bars,bars);assert.equal(r.comparisons.length,5);
 assert.equal(r.originalArchiveParity,false);
 for(const c of r.comparisons){assert.equal(c.simulations.baseline.length,3);assert.equal(c.simulations.candidate.length,3);assert.ok(c.baseline.pivots>0);assert.equal(c.baseline.pivots,c.candidate.pivots);}
 for(const name of ['cipher','frank_divergence']){const c=r.comparisons.find(x=>x.channel===name);assert.deepEqual(c.baseline,c.candidate);assert.deepEqual(c.simulations.baseline,c.simulations.candidate);assert.equal(r.alerts[name].notTradeEntries,true);}
 assert.throws(()=>run({eventSha256:{},counts:{},pivots:{channels:{}}}),/V5_EXPANSION_ORIGINAL_PARITY/);
 assert.deepEqual(run(),r);
});

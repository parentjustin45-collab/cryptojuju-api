import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,candleMatches,summarizeComparisons} from './vector-human-review-admission.mjs';
import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
test('review time boundaries including desired candle, warmup and reserved evaluation',()=>{
 const start=Date.UTC(2024,10,24),step=86400000,plan={trainingBars:511,warmup:150};
 const rec=(n,d=null)=>({symbol:'BTCUSDT',timeframe:'1d',original:{time:(start+n*step)/1000},desired:d===null?null:{time:(start+d*step)/1000}});
 assert.equal(classify(rec(149),plan),'WARMUP_EXCLUDED');
 assert.equal(classify(rec(150),plan),'TRAINING_SCOPE');
 assert.equal(classify(rec(510),plan),'TRAINING_SCOPE');
 assert.equal(classify(rec(510,511),plan),'OUTSIDE_APPROVED_TRAINING');
 assert.equal(classify(rec(-1),plan),'BEFORE_APPROVED_TRAINING');
});
test('exact candle values and receipt hash required',()=>{
 const r={symbol:'BTCUSDT',timeframe:'1d'},b={time:1732406400,open:100,high:102,low:99,close:101,volume:8};
 const row={open_ms:b.time*1000,open_price:'100',high_price:'102',low_price:'99',close_price:'101',volume:'8',has_receipt:true,fingerprint:sha(JSON.stringify([r.symbol,r.timeframe,b.time*1000,100,102,99,101,8]))};
 assert.ok(candleMatches(r,b,row));assert.ok(!candleMatches(r,b,{...row,has_receipt:false}));assert.ok(!candleMatches(r,b,{...row,volume:9}));assert.ok(!candleMatches(r,b,{...row,fingerprint:'x'}));
});
test('keep training and descriptive scopes apart, handle null sample metrics',()=>{
 const a={matched:8,precisionPct:40},b={matched:9,precisionPct:45};
 const x={channel:'vector',baseline:{metrics:a,simulations:[{}, {meanNetBps:-2}]},candidate:{metrics:b,simulations:[{}, {meanNetBps:-3}]}};
 const y={channel:'vector',baseline:{matched:8,matchPct:null},candidate:{matched:9,matchPct:45},simulations:{baseline:[{}, {meanNetBps:null}],candidate:[{}, {meanNetBps:3}]}};
 const r=summarizeComparisons([{group:'BITUNIX_TRAINING',report:{plan:{timeframe:'1d'},comparisons:[x]}},{group:'BINANCE_UM_DESCRIPTIVE',report:{timeframe:'1d',comparisons:[y]}}]);
 assert.equal(r.length,2);assert.equal(r[0].meanPrecisionDeltaPp,5);assert.equal(r[0].meanNetDeltaBps,-1);assert.equal(r[1].meanPrecisionDeltaPp,null);assert.equal(r[1].meanNetDeltaBps,null);
});

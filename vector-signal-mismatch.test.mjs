import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {diagnoseWindow,candleEvidence,runMismatchDiagnostic} from './vector-signal-mismatch.mjs';
const d=900000,t=Date.UTC(2026,10,1);
const e=()=>({timeframe:'15m',direction:'LONG',originalTime:t/1000,original:Array.from({length:6},(_,i)=>({time:t-(5-i)*d,originalEvents:{vector:[]},v5VectorEvents:[],features:{rsi14:51,vectorDirection:1}}))});
test('no original event versus opposite event; V5 matching does not prove a cause',()=>{
 const x=e();x.original[3].originalEvents.vector=[{side:'long',tag:'flip'}];x.original[5].v5VectorEvents=[{side:'long'}];
 const a=diagnoseWindow(x);assert.equal(a.classification,'NO_ORIGINAL_EVENT_AT_ANNOTATED_CANDLE');assert.equal(a.v5SameDirection,true);assert.equal(a.priorSameDirectionEvents[0].barsBefore,2);assert.equal(a.rootCause,'UNRESOLVED');
 x.original[5].originalEvents.vector=[{side:'short'}];assert.equal(diagnoseWindow(x).classification,'OTHER_DIRECTION_AT_ANNOTATED_CANDLE');
});
test('rejects broken cadence and same direction at target',()=>{
 const x=e();x.original[1].time++;assert.throws(()=>diagnoseWindow(x),/MISMATCH_WINDOW_SCOPE/);
 const y=e();y.original[5].originalEvents.vector=[{side:'long'}];assert.throws(()=>diagnoseWindow(y),/MISMATCH_NO_LONGER_REPRODUCIBLE/);
});
test('candle proof requires receipt, exact values and hash',()=>{
 const r={symbol:'BTCUSDT',timeframe:'15m'},b={time:t/1000,open:10,high:12,low:9,close:11,volume:5};
 const row={open_ms:t,open_price:10,high_price:12,low_price:9,close_price:11,volume:5,has_receipt:true,fingerprint:createHash('sha256').update(JSON.stringify([r.symbol,r.timeframe,t,10,12,9,11,5])).digest('hex')};
 assert.equal(candleEvidence(r,b,row),true);assert.equal(candleEvidence(r,b,{...row,has_receipt:false}),false);assert.equal(candleEvidence(r,b,{...row,volume:6}),false);
});
test('explicit approval required',async()=>assert.deepEqual(await runMismatchDiagnostic(null),{status:'VECTOR_MISMATCH_DISABLED'}));

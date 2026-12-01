import test from 'node:test';import assert from 'node:assert/strict';
import {BTC_LAST_PROOF,closeBtcAndPrepareEth} from './btc-closure-eth-preflight.mjs';
const p={status:'PRIOR_LONG_VERIFIED',receiptSha256:BTC_LAST_PROOF.receiptSha,archiveId:BTC_LAST_PROOF.archiveId,detailArchiveId:BTC_LAST_PROOF.detailId,bars:84525,simulations:39,archiveRows:302,pages:300,paidCalls:0,noTrainingExport:true};
test('exact BTC last receipt gates ETH daily read-only proposal',async()=>{
 let calls=0;const r=await closeBtcAndPrepareEth({}, {},async(db,proof)=>{assert.deepEqual(proof,BTC_LAST_PROOF);return p},async(db,o)=>{calls++;assert.equal(o.symbol,'ETHUSDT');assert.equal(o.timeframe,'1d');assert.equal(o.exchange,'BITUNIX');return {status:'EXPANSION_PROPOSAL_NOT_APPROVED'}});
 assert.equal(calls,1);assert.equal(r.noExecution,true);
 for(const bad of [{...p,receiptSha256:'x'},{...p,bars:1},{...p,archiveRows:1}])await assert.rejects(()=>closeBtcAndPrepareEth({}, {},async()=>bad,async()=>{throw Error('UNEXPECTED')}),/BTC_CLOSURE_SCOPE/);
});

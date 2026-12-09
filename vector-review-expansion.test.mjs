import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleRange,deduplicate,POLICY} from './vector-review-expansion.mjs';
const bounds={startMs:Date.UTC(2024,10,24),endMs:Date.UTC(2026,10,24)},d=86400000;
const r=(t,desired=null)=>({symbol:'BTCUSDT',timeframe:'1d',direction:'LONG',rating:'late',originalTime:t/1000,desiredTime:desired===null?null:desired/1000});
test('outside frozen archive is not silently admitted; both endpoints checked',()=>{
 assert.equal(eligibleRange(r(bounds.endMs-d),bounds,150),'IN_ARCHIVE');
 assert.equal(eligibleRange(r(bounds.endMs),bounds,150),'AFTER_VERIFIED_ARCHIVE');
 assert.equal(eligibleRange(r(bounds.endMs-d,bounds.endMs),bounds,150),'AFTER_VERIFIED_ARCHIVE');
 assert.equal(eligibleRange(r(bounds.startMs+149*d),bounds,150),'OUTSIDE_WARMED_ARCHIVE');
});
test('duplicate and conflicting labels cannot inflate samples or overwrite first phase',()=>{
 const a={...r(bounds.endMs-d),reviewSha256:'a'},b={...a,reviewSha256:'b'},c={...a,reviewSha256:'c',rating:'wrong'};
 assert.deepEqual(deduplicate([a,b],[]).map(x=>x.disposition),[null,'DUPLICATE_ANNOTATION']);
 assert.deepEqual(deduplicate([a,b,c],[]).map(x=>x.disposition),Array(3).fill('CONFLICTING_ANNOTATION'));
 assert.equal(deduplicate([b],[a])[0].disposition,'DUPLICATE_ANNOTATION');
 assert.equal(deduplicate([c],[a])[0].disposition,'CONFLICTING_ANNOTATION');
});
test('reused validation period is never independent evidence for revised Vector',()=>{
 assert.equal(POLICY.oldHoldoutIndependentForNewVector,false);assert.equal(POLICY.freshProspectiveAfterFreezeRequired,true);assert.equal(POLICY.noPromotion,true);
});

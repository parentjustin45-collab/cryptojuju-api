import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {END,planRanges,inspectRows,runPostArchivePreflight} from './vector-post-archive-preflight.mjs';
const d=900000,now=END+10*d;
const review=(id,time,desired=null)=>({status:'AFTER_VERIFIED_ARCHIVE',reviewSha256:id.repeat(64),symbol:'BTCUSDT',timeframe:'15m',originalTime:time/1000,desiredTime:desired===null?null:desired/1000});
const row=(t,receipt=true)=>({open_ms:t,open_price:10,high_price:12,low_price:9,close_price:11,volume:100,has_receipt:receipt,fingerprint:createHash('sha256').update(JSON.stringify(['BTCUSDT','15m',t,10,12,9,11,100])).digest('hex')});
test('plans one contiguous extension and includes both endpoints',()=>{
 const [r]=planRanges([review('a',END),review('b',END-d,END+2*d)],now);
 assert.equal(r.startMs,END);assert.equal(r.endMs,END+3*d);assert.equal(r.expectedBars,3);assert.equal(r.annotations,2);assert.equal(r.pilot,true);
});
test('rejects duplicate reviews and candles that are not closed',()=>{
 assert.throws(()=>planRanges([review('a',END),review('a',END)],now),/POST_ARCHIVE_REVIEW/);
 assert.throws(()=>planRanges([review('b',now)],now),/POST_ARCHIVE_BOUNDS/);
});
test('gaps and absent receipts are not accepted or hashed as complete',()=>{
 const [r]=planRanges([review('a',END+3*d)],now);
 const x=inspectRows(r,[row(END),row(END+3*d,false)]);
 assert.equal(x.verified,1);assert.equal(x.missing,2);assert.equal(x.unverified,1);assert.equal(x.extensionSequenceSha256,null);
 assert.deepEqual(x.gaps,[{startMs:END+d,endMs:END+3*d,reason:'MISSING'},{startMs:END+3*d,endMs:END+4*d,reason:'UNVERIFIED'}]);
 const complete=inspectRows(r,Array.from({length:4},(_,i)=>row(END+i*d)));
 assert.equal(complete.verified,4);assert.match(complete.extensionSequenceSha256,/^[a-f0-9]{64}$/);
});
test('requires explicit approval before any connection',async()=>{
 assert.deepEqual(await runPostArchivePreflight(null),{status:'POST_ARCHIVE_PREFLIGHT_DISABLED'});
});

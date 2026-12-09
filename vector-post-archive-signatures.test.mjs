import test from 'node:test';
import assert from 'node:assert/strict';
import {extract} from './vector-technical-signatures.mjs';
import {runPostArchiveSignatures,verifyExtension} from './vector-post-archive-signatures.mjs';
import {END} from './vector-post-archive-preflight.mjs';
const dt=900000,start=END-180*dt;
const bars=Array.from({length:200},(_,i)=>{const close=100+Math.sin(i/7)*8+i*.03,open=close+Math.cos(i/4);return {time:start+i*dt,open,close,high:Math.max(open,close)+1,low:Math.min(open,close)-1,volume:100+i%17*20};});
const config={priceStep:.01,intervalMs:dt};
const r={direction:'LONG',rating:'missing',originalTime:null,desiredTime:bars[185].time/1000};
test('extended replay preserves frozen original event sequence and causal windows',()=>{
 const base=extract(bars.slice(0,180),config,[],{warmup:150});
 const extended=extract(bars,config,[r],{warmup:150,prefixBars:180});
 const cut=extract(bars.slice(0,186),config,[r],{warmup:150,prefixBars:180});
 assert.equal(extended.prefixOriginalSha256,base.originalSha256);
 assert.equal(cut.prefixOriginalSha256,base.originalSha256);
 assert.deepEqual(extended.examples,cut.examples);
 assert.equal(extended.examples[0].desired.length,6);
 assert.equal(extended.examples[0].desired.at(-1).time,bars[185].time);
 assert.throws(()=>extract(bars,config,[],{prefixBars:201}),/SIGNATURE_PREFIX_BOUNDS/);
});
test('incomplete or altered extension cannot be accepted',()=>{
 assert.throws(()=>verifyExtension({pair:'BTCUSDT|15m',symbol:'BTCUSDT',timeframe:'15m',startMs:END,endMs:END+863*dt,expectedBars:863},[]),/POST_SIGNATURE_EXTENSION_HASH/);
});
test('explicit approval required before database connection',async()=>assert.deepEqual(await runPostArchiveSignatures(null),{status:'POST_SIGNATURE_DISABLED'}));

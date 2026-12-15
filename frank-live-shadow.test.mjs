import test from 'node:test';
import assert from 'node:assert/strict';
import {observeSnapshot} from './frank-live-shadow.mjs';
import {replayFrank} from './frank-zero-right-lifecycle.mjs';
import {capturePilot,PLAN} from './frank-minute-shadow.mjs';
const step=900000,start=1735689600000,anchor=start+480*step;
const make=i=>{const open=100+8*Math.sin(i*.17)+2*Math.cos(i*.61),close=open+Math.sin(i*.83)*1.7;return {time:start+i*step,open,close,high:Math.max(open,close)+.4,low:Math.min(open,close)-.4,volume:1000+i%17};};
const prefix=Array.from({length:480},(_,i)=>make(i)),bar=make(480);
test('forming snapshots are evaluated independently, preserve closed context, reject stale time and regressing extremes',()=>{
 const original=JSON.stringify(prefix),a=observeSnapshot(prefix,bar,anchor+1000,anchor);
 const next={...bar,high:bar.high+1,low:bar.low-1,volume:bar.volume+100},b=observeSnapshot(prefix,next,anchor+2000,anchor,a);
 assert.equal(JSON.stringify(prefix),original);
 assert.deepEqual(b.markers,replayFrank([...prefix,next],{intervalMs:step,priceStep:PLAN.priceStep}).events.filter(e=>e.kind==='PROVISIONAL'&&e.anchorTime===anchor).map(e=>({id:e.id,side:e.side,tag:e.tag})).sort((a,b)=>a.id.localeCompare(b.id)));
 assert.throws(()=>observeSnapshot(prefix,bar,anchor+step,anchor),/FRANK_LIVE_BOUNDARY/);
 assert.throws(()=>observeSnapshot(prefix,bar,anchor+3000,anchor,b),/FRANK_LIVE_SNAPSHOT_REGRESSION/);
});
test('Frank divergence replay independent of priceStep used by other channels',()=>{
 assert.deepEqual(replayFrank([...prefix,bar],{intervalMs:step,priceStep:.1}),replayFrank([...prefix,bar],{intervalMs:step,priceStep:1e-8}));
});
test('capture rejects unapproved symbol before fetch',async()=>{await assert.rejects(()=>capturePilot(()=>{throw Error('UNEXPECTED_FETCH')},{...PLAN,symbol:'NOT_ALLOWED'}),/FRANK_CAPTURE_SCOPE/);});

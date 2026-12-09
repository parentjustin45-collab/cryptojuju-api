import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {study,classifyEvents,CHANNELS} from './four-agent-historical-profiles.mjs';
import {runFourAgentLearning} from './four-agent-learning-campaign.mjs';
import {createStreamingReplay} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-originals.mjs';
import {createExperimentalStream} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {atr14,findPivots} from './vendor/cryptojuju-charts/backtest/agents/render/state-pivot-observer.mjs';
import {scoreFold} from './vendor/cryptojuju-charts/backtest/agents/render/historical-single-change-experiments.mjs';
const dt=900000,start=1732406400000,config={priceStep:.01,intervalMs:dt};
const bars=Array.from({length:650},(_,i)=>{const close=100+Math.sin(i/7)*12+i*.03,open=close+Math.cos(i/4)*2;return {time:start+i*dt,open,close,high:Math.max(open,close)+1,low:Math.min(open,close)-1,volume:100+i%17*20};});
test('one pivot only, redundant and outside distinguished',()=>{
 const e=[{time:22,side:'long'},{time:23,side:'long'},{time:40,side:'short'}],index=new Map(e.map(x=>[x.time,x.time]));
 const r=classifyEvents(e,[{index:22,side:'long'}],index,Array(80).fill(1),0,80);assert.deepEqual(r.map(x=>x.category),['on','redundant','outside']);
});
test('four agents match independent frozen scoreFold classification and event receipts',()=>{
 const o=createStreamingReplay(config),v=createExperimentalStream(config),channels=Object.values(CHANNELS),a={},b={};
 for(const ch of channels){a[ch]=[];b[ch]=[];}
 for(const bar of bars){const x=o.consume(bar),y=v.consume(bar);for(const ch of channels){a[ch].push(...x.events[ch]);b[ch].push(...y.events[ch+'|v5']);}}
 o.finish();v.finish();const warmup=150,atr=atr14(bars),index=new Map(bars.map((x,i)=>[x.time,i])),pivots=findPivots(bars,atr,warmup,bars.length);
 const receipt=signals=>({eventSha256:createHash('sha256').update(signals.map(e=>JSON.stringify(e)+'\n').join('')).digest('hex'),metrics:{bySide:scoreFold(bars,atr,index,pivots,{signals},warmup,bars.length)}});
 const comparisons=channels.map(channel=>({channel,baseline:receipt(a[channel]),candidate:receipt(b[channel])}));
 const r=study(bars,config,'15m',warmup,comparisons);assert.deepEqual(Object.keys(r.profiles),Object.keys(CHANNELS));assert.equal(r.holdoutUsed,false);
 for(const [agent,profiles] of Object.entries(r.profiles))for(const variant of ['original','v5'])assert.equal(Object.entries(profiles).filter(([k])=>k.startsWith(variant+'|')).reduce((s,[,g])=>s+g.n,0),r.counts[agent][variant].eligible);
 comparisons[0].baseline.eventSha256='bad';assert.throws(()=>study(bars,config,'15m',warmup,comparisons),/FOUR_EVENT_PARITY/);
});
test('explicit authorization before access',async()=>assert.deepEqual(await runFourAgentLearning(null),{status:'FOUR_LEARNING_DISABLED'}));

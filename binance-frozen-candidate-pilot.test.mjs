import assert from 'node:assert/strict';
import {createComparison,SPEC} from './binance-frozen-candidate-pilot.mjs';
import {createStreamingReplay} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-originals.mjs';
import {createCompactPivotObserver} from './vendor/cryptojuju-charts/backtest/agents/render/historical-segmented-pivot-compact.mjs';
import {createFrozenEvaluation} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
const bars=7000,intervalMs=900000,priceStep=.01,opts={bars,priceStep,intervalMs};
let seed=123456789,close=1000;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const a=Array.from({length:bars},(_,i)=>{const open=close;close=Math.max(50,open*(1+(i<160?0:(rand()-.5)*.035+.003*Math.sin(i/140))));const spread=Math.abs(close-open);return {time:Date.UTC(2021,10,24)+i*intervalMs,open,close,high:Math.max(open,close)+spread*.08,low:Math.min(open,close)-spread*.08,volume:i%17===0?2000:50+rand()*250};});
const original=createStreamingReplay(opts),pivot=createCompactPivotObserver({bars,warmup:480,intervalMs}),f=createComparison(opts),ref=createFrozenEvaluation({...opts,startIndex:480});
for(const b of a){const x=original.consume(b);pivot.consume(b,x.events);f.consume(b);ref.consume(b);}
const baseline={...original.finish(),pivots:pivot.finish()},out=f.finish(baseline),expected=ref.finish();
assert.equal(out.comparisons.length,7);assert.equal(out.originalParity,true);assert.equal(out.bars,bars);
assert.equal(new Set(out.comparisons.map(x=>x.channel)).size,5);
for(const x of out.comparisons){const key=x.channel+'|'+x.version;assert.equal(x.candidate.events,expected.counts[key]);assert.equal(x.candidateEventSha256,expected.eventSha256[key]);assert.deepEqual(x.simulations.candidate,expected.simulations[key]);assert.equal(x.candidate.pivots,x.baseline.pivots);assert.equal(x.candidate.eligible,x.candidate.matched+x.candidate.redundant+x.candidate.outsidePivot);}
assert.equal(SPEC.noSelection,true);assert.equal(SPEC.noTrainingExport,true);
const bad=createComparison(opts);for(const b of a)bad.consume(b);assert.throws(()=>bad.finish({...baseline,eventSha256:{...baseline.eventSha256,vector:'bad'}}),/CANDIDATE_ORIGINAL_PARITY/);
console.log('CJ_CANDIDATE_COMPARISON_PASS seven frozen candidates, source-original parity, same pivots, cost simulations and mismatch rejection');

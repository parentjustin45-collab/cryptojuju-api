import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHistoricalAccumulator,runEvidenceSynthesis,summarizeVector,POLICY} from './five-agent-evidence-synthesis.mjs';
const agents=['speed','frank','momfusion','cipher'];
const row=(pair,effect=1,variant='v5',tag='X',side='long')=>{
 const p={protocol:'CJ_FOUR_AGENT_HISTORICAL_PROFILES_V1',pair,holdoutUsed:false,exploratoryOnly:true,noPromotion:true,noTrading:true,labels:'RETROSPECTIVE_PIVOT_REFERENCE_NOT_HUMAN',profiles:{},counts:{},contrasts:{}};
 for(const a of agents){p.profiles[a]={group:{}};p.counts[a]={original:{eligible:0,bySide:{}},v5:{eligible:20,bySide:{long:{on:10,outside:10}}}};p.contrasts[a]=[{stratum:[variant,side,tag].join('|'),contrast:'outside',feature:'rsi14',nOn:10,nContrast:10,standardizedDifference:effect}];}
 const report=JSON.stringify(p);return {pair,report,sha:createHash('sha256').update(report).digest('hex')};
};
test('requires repeated within-variant, same tag and direction across symbols and timeframes',()=>{
 const a=createHistoricalAccumulator();a.add(row('BTCUSDT|15m'));a.add(row('ETHUSDT|15m'));a.add(row('SOLUSDT|1h'));
 const p=a.finish();assert.equal(p.pairs,3);assert.equal(p.candidates.speed.length,1);assert.equal(p.candidates.frank[0].pairCount,3);assert.equal(p.summary.speed.events.v5,60);
 assert.equal(p.candidates.speed[0].status,'DESCRIPTIVE_CANDIDATE_NOT_VALIDATED');assert.equal(POLICY.holdoutUsed,false);
});
test('opposite, weak, single timeframe and different tag/side do not pass',()=>{
 for(const xs of [
 [row('BTCUSDT|15m'),row('ETHUSDT|15m'),row('SOLUSDT|1h',-1)],
 [row('BTCUSDT|15m'),row('ETHUSDT|15m'),row('SOLUSDT|1h',.2)],
 [row('BTCUSDT|15m'),row('ETHUSDT|15m'),row('SOLUSDT|15m')],
 [row('BTCUSDT|15m'),row('ETHUSDT|15m'),row('SOLUSDT|1h',1,'v5','Y')],
 [row('BTCUSDT|15m'),row('ETHUSDT|15m'),row('SOLUSDT|1h',1,'v5','X','short')],
 [row('BTCUSDT|15m'),row('ETHUSDT|15m'),row('SOLUSDT|1h',1,'original')]]){
  const a=createHistoricalAccumulator();for(const r of xs)a.add(r);assert.equal(a.finish().candidates.speed.length,0);
 }
});
test('integrity and duplicate evidence fail closed',()=>{
 const a=createHistoricalAccumulator(),r=row('BTCUSDT|15m');
 assert.throws(()=>a.add({...r,report:r.report+' '}),/SYNTHESIS_SOURCE_HASH/);
 a.add(r);assert.throws(()=>a.add(r),/SYNTHESIS_FOUR_SCOPE/);
 assert.throws(()=>summarizeVector(r,[]),/SYNTHESIS_VECTOR_SCOPE/);
});
test('approval required before database access',async()=>assert.deepEqual(await runEvidenceSynthesis(null),{status:'SYNTHESIS_DISABLED'}));

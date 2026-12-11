import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {selectCandidates,validateCandidate,replaySource,runV6Selection,SOURCE_PROTOCOL,featureFamily} from './v6-candidate-selection.mjs';
const pairs=['BTCUSDT|15m','ETHUSDT|15m','SOLUSDT|1h','BTCUSDT|1h','SOLUSDT|15m','ETHUSDT|1h'];
function candidate({agent='speed',side='short',tag='bearMid',contrast='outside',feature='rsi14',direction=1,n=6,effect=1.2}={}){
 const identity={protocol:SOURCE_PROTOCOL,agent,variant:'v5',side,tag,contrast,feature,direction};
 const evidence=pairs.slice(0,n).map(pair=>({pair,effect:effect*direction,nOn:20,nContrast:20}));
 return {...identity,id:createHash('sha256').update(JSON.stringify(identity)).digest('hex'),status:'DESCRIPTIVE_CANDIDATE_NOT_VALIDATED',pairCount:n,symbolCount:new Set(evidence.map(e=>e.pair.split('|')[0])).size,timeframeCount:new Set(evidence.map(e=>e.pair.split('|')[1])).size,medianEffect:direction*effect,evidence};
}
const inventory=speed=>({speed,frank:[],momfusion:[],cipher:[]});
const run=speed=>selectCandidates(inventory(speed),{strict:false});
test('all IDs retained, deterministic shortlist and grouping of semantic relatives',()=>{
 const a=candidate(),b=candidate({feature:'rsi14_delta5',n:5}),c=candidate({feature:'rangeAtr',tag:'other'});
 const r=run([a,b,c]);assert.equal(r.inputCount,3);assert.equal(r.clusterCount,2);assert.equal(r.shortlist.length,2);
 assert.equal(r.decisions.find(x=>x.id===b.id).status,'DEFER_RELATED_FAMILY');
 assert.deepEqual(r,run([c,b,a]));
 assert.equal(r.holdoutUsed,false);assert.equal(r.signalChanges,false);
});
test('exact feature opposite contrast directions deferred, not erased',()=>{
 const a=candidate(),b=candidate({contrast:'early',direction:-1});
 const r=run([a,b]);assert.equal(r.shortlist.length,0);assert.ok(r.decisions.every(x=>x.status==='DEFER_DIRECTION_TRADEOFF'));
});
test('weak support and pilot caps are explicit and preserve every record',()=>{
 const a=candidate({n:3}),b=candidate({tag:'a'}),c=candidate({tag:'b'}),d=candidate({tag:'c'}),e=candidate({tag:'d'}),f=candidate({tag:'a',feature:'rangeAtr'});
 const r=run([a,b,c,d,e,f]);assert.equal(r.shortlist.length,3);assert.equal(r.decisions.length,6);
 assert.equal(r.decisions.find(x=>x.id===a.id).status,'DEFER_SCREENING_SUPPORT');
 assert.equal(r.decisions.filter(x=>x.status==='DEFER_PILOT_CAP').length,2);
});
test('strict inventory, source hash, feature allowlist and duplicate evidence fail closed',()=>{
 const a=candidate();assert.throws(()=>selectCandidates(inventory([a])),/V6_INVENTORY_COUNT/);
 assert.throws(()=>run([a,a]),/V6_DUPLICATE_ID/);
 assert.throws(()=>validateCandidate({...a,pairCount:12},'speed'),/V6_SOURCE_COUNTS/);
 assert.throws(()=>validateCandidate({...a,evidence:[...a.evidence,a.evidence[0]]},'speed'),/V6_SOURCE_EVIDENCE/);
 assert.throws(()=>replaySource({sha:'a'.repeat(64),report:'{}'}),/V6_SOURCE_RECEIPT/);
 assert.throws(()=>featureFamily('unreviewed_feature'),/V6_UNKNOWN_FEATURE/);
 assert.equal(featureFamily('waveTrendGap_delta5'),'wavetrend');
});
test('approval required before DB access',async()=>assert.deepEqual(await runV6Selection(null),{status:'V6_SELECTION_DISABLED'}));

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {learn,describeWindow,rankEffect} from './technical-learning.mjs';
import {readReports,runVectorLearning} from './vector-technical-learning.mjs';
const t=1795478400,dt=900000;
const w=(x,time=t)=>Array.from({length:6},(_,i)=>({time:time*1000-(5-i)*dt,features:{rsi14:x+i,vectorVolumeRatio:2,rangeAtr:1.5,stochRsi:null}}));
const make=(i,rating,symbol='BTCUSDT',x=50,direction='LONG')=>({reviewSha256:i.toString(16).padStart(64,'0'),symbol,timeframe:'15m',direction,rating,status:'MATCHED_HUMAN_'+rating.toUpperCase(),originalTime:rating==='missing'?null:t,desiredTime:rating==='missing'?t:rating==='late'?t-900:null,original:rating==='missing'?null:w(x),desired:rating==='missing'?w(x):rating==='late'?w(x-10,t-900):null});
test('closed window deltas, interaction and missing values',()=>{
 const z=describeWindow(w(50),'15m',t*1000);assert.equal(z.rsi14,55);assert.equal(z.rsi14_delta5,5);assert.equal(z.volumeTimesRangeAtr,3);assert.ok(!('stochRsi'in z));
 assert.throws(()=>describeWindow(w(50),'15m',(t+900)*1000),/LEARNING_WINDOW/);
});
test('rank effect uses ties and correct direction',()=>{assert.equal(rankEffect([1,2],[2,3]),-.75);assert.equal(rankEffect([3,4],[1,2]),1);assert.equal(rankEffect([],[]),null);});
test('requires repeated same-direction effect across distinct strata; stable hypothesis identity',()=>{
 const a=[];let i=1;for(const s of ['BTCUSDT','ETHUSDT'])for(let j=0;j<3;j++){a.push(make(i++,'excellent',s,65+j));a.push(make(i++,'wrong',s,20+j));}
 const out=learn('vector',a);const h=out.hypotheses.find(x=>x.feature==='rsi14');assert.equal(h.strata,2);assert.equal(h.status,'PROPOSED_UNVALIDATED');assert.equal(h.direction,1);
 assert.equal(learn('vector',[...a].reverse()).hypotheses.find(x=>x.feature==='rsi14').hypothesisId,h.hypothesisId);
 assert.equal(learn('vector',a.filter(x=>x.symbol==='BTCUSDT')).hypotheses.length,0);
 const mixed=a.map(x=>x.symbol==='ETHUSDT'&&x.rating==='wrong'?{...x,direction:'SHORT'}:x);assert.equal(learn('vector',mixed).hypotheses.length,0);
});
test('missing and mismatched cases excluded from ordinary signal comparisons; timing retained',()=>{
 const a=make(1,'late'),b=make(2,'missing'),c={...make(3,'excellent'),status:'ORIGINAL_SIGNAL_MISMATCH'};
 const r=learn('vector',[a,b,c]);assert.equal(r.labels.missing,1);assert.equal(r.excluded.ORIGINAL_SIGNAL_MISMATCH,1);assert.equal(r.pairedTiming[0].medianShiftBars,-1);assert.equal(r.missingProfiles[0].n,1);assert.equal(r.comparisons.length,0);
 assert.throws(()=>learn('vector',[a,a]),/LEARNING_DUPLICATE/);
});
test('immutable source receipts and scope enforced',()=>{
 const p=JSON.stringify({protocol:'P',pair:'BTCUSDT|15m',examples:[make(1,'excellent')]});const row={pair:'BTCUSDT|15m',report:p,sha:createHash('sha256').update(p).digest('hex')};
 assert.equal(readReports([row],'P',1,()=>true).examples.length,1);assert.throws(()=>readReports([{...row,report:p+' '}],'P',1,()=>true),/LEARNING_REPORT_HASH/);assert.throws(()=>readReports([row],'P',1,()=>false),/LEARNING_REPORT_SCOPE/);
});
test('explicit approval required',async()=>assert.deepEqual(await runVectorLearning(null),{status:'LEARNING_DISABLED'}));

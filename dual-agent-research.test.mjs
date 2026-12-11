import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createLifecycle,replayFrank,evaluateFrank} from './frank-zero-right-lifecycle.mjs';
import {analyzePaired} from './vector-paired-timing-v2.mjs';
import {runDualResearch} from './dual-agent-research.mjs';
test('zero-right regular divergence recorded now; invalidation retained; subsequent marker confirms at +2',()=>{
 const f=createLifecycle(),lows=[100,98,90,95,96,89,88,94,95],osc=[40,35,20,30,32,25,26,30,32],all=[];
 for(let i=0;i<lows.length;i++)all.push(f.consume({time:i+1,low:lows[i],high:110},osc[i]));
 const first=all[5].events.find(e=>e.kind==='PROVISIONAL'&&e.side==='long');
 assert.equal(first.anchorTime,6);assert.equal(first.observedTime,6);assert.equal(first.tag,'R+');
 assert.ok(all[6].events.some(e=>e.id===first.id&&e.kind==='INVALIDATED'&&e.age===1));
 const second=all[6].events.find(e=>e.kind==='PROVISIONAL'&&e.side==='long');
 assert.ok(second);assert.ok(all[8].events.some(e=>e.id===second.id&&e.kind==='CONFIRMED'&&e.age===2));
 assert.ok(all[8].confirmed.some(e=>e.anchorTime===7&&e.time===9&&e.tag==='R+'));
 assert.equal(f.finish().unresolved.length,0);
});
test('replay parity against existing Frank stream and prefix lifecycle on deterministic closed bars',()=>{
 const intervalMs=900000,config={intervalMs,priceStep:.01};
 const bars=Array.from({length:720},(_,i)=>{
  const open=100+8*Math.sin(i*.17)+2*Math.cos(i*.61),close=open+Math.sin(i*.83)*1.7;
  return {time:1735689600000+i*intervalMs,open,close,high:Math.max(open,close)+.4+(i%5)*.2,low:Math.min(open,close)-.4-(i%7)*.2,volume:1000+(i%17)*70};
 });
 const a=replayFrank(bars,config),baseline=a.confirmed.map(({time,side,tag})=>({time,side,tag}));
 const sha=createHash('sha256').update(baseline.map(x=>JSON.stringify(x)+'\n').join('')).digest('hex');
 const r=evaluateFrank(bars,config,150,sha);
 assert.ok(r.provisional>0);assert.equal(r.provisional,r.confirmed+r.invalidated+r.unresolved);
 assert.equal(r.ledgerRows.length,r.provisional);assert.equal(r.prefixChecks,2);
 assert.equal(r.intrabarTested,false);assert.equal(r.liveSignalsChanged,false);
 assert.throws(()=>evaluateFrank(bars,config,150,'bad'),/FRANK_V5_RECEIPT_PARITY/);
});
function sample(i,rating='late',direction='LONG',symbol='BTCUSDT'){
 const originalTime=1735689600+i*9000,desiredTime=originalTime-1800;
 const win=(time,rsi)=>Array.from({length:6},(_,j)=>({time:(time-(5-j)*900)*1000,features:{rsi14:rsi,rangeAtr:1,bodyRatio:.4,bullStrength:.6,bearStrength:.4}}));
 return {reviewSha256:i.toString(16).padStart(64,'0'),symbol,timeframe:'15m',direction,rating,status:'MATCHED_HUMAN_'+rating.toUpperCase(),originalTime,desiredTime,original:rating==='missing'?null:win(originalTime,direction==='LONG'?55:45),desired:win(desiredTime,direction==='LONG'?50:50)};
}
test('Vector pairs are within-review, sign-oriented, no forced hypothesis or negative control',()=>{
 const r=analyzePaired([sample(1),sample(2,'late','SHORT'),sample(3,'missing')],{strict:false});
 assert.equal(r.pairedCount,2);assert.equal(r.shiftByRating.late.median,-2);
 assert.equal(r.coverage.late.rsi14.median,-5);assert.equal(r.labels.missing,1);
 assert.equal(r.ranked.length,0);assert.equal(r.notes.missingProfilesAreNotNegativeControls,true);
 assert.throws(()=>analyzePaired([sample(1),sample(1)],{strict:false}),/VECTOR_TIMING_SCOPE/);
});
test('explicit approval required',async()=>assert.deepEqual(await runDualResearch(null),{status:'DUAL_RESEARCH_DISABLED'}));

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {plans} from './bitunix-v5-training-campaign.mjs';
import {MANIFEST_SHA} from './v6-seven-training-campaign.mjs';
import {PROTOCOL,SPECS,SELECTION_SHA} from './v6-seven-prototypes.mjs';
import {review,runComparativeReview} from './v6-comparative-review.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const sim=(cost,net,dd,trades=60,insolvent=false)=>({cost,trades,wins:Math.min(31,trades),meanNetBps:trades?net:null,markedReturnPct:net/2,maxCloseDrawdownPct:dd,insolvent,sampleStatus:trades>=30?'MIN_SAMPLE_MET':'INSUFFICIENT_TRADES'});
function side(precision,coverage,net,dd,trades=60,insolvent=false){return {metrics:{precisionPct:precision,coveragePct:coverage,missed:100},simulations:['zero','base','stress'].map((cost,i)=>sim(cost,net-i*4,dd,trades,insolvent))};}
function fixture(){
 return plans.map(p=>{
  const pair=p.symbol+'|'+p.timeframe;
  const comparisons=SPECS.map((s,i)=>({id:s.id,sourceId:s.sourceId,channel:s.channel,counts:{suppressed:10,target:20},baseline:side(40,50,2,40),candidate:i===0?side(43,49,7,35):i===1?side(43,49,7,35,12):i===2?side(43,40,7,35):i===3?side(43,49,-2,35):i===4?side(43,49,7,45):i===5?side(43,49,7,35,60,true):side(40,50,2,40)}));
  const report=JSON.stringify({protocol:PROTOCOL,selectionSha256:SELECTION_SHA,manifestSha256:MANIFEST_SHA,pair,trainingBars:p.trainingBars,warmup:p.warmup,baselineParity:true,prefixChecks:2,holdoutUsed:false,noPromotion:true,noTrading:true,liveSignalsChanged:false,comparisons});
  return {pair,sha:sha(report),report};
 });
}
test('paired review keeps adequate samples and rejects weak research candidates',()=>{const r=review(fixture());assert.equal(r.comparisons,175);assert.equal(r.candidates.length,7);assert.equal(r.candidates[0].disposition,'INDEPENDENT_VALIDATION_CANDIDATE');assert.equal(r.candidates[0].byCost.base.netBpsDelta.median,5);assert.equal(r.candidates[0].byCost.stress.drawdownReductionPct.median,5);assert.equal(r.candidates[1].byCost.base.adequatePairs,0);assert.ok(r.candidates.slice(1).every(c=>c.disposition==='RESEARCH_REVIEW_REQUIRED'));assert.equal(r.candidates[0].byTimeframe.length,5);assert.equal(r.noPromotion,true);assert.equal(r.noBacktestReplay,true);});
test('reject incomplete duplicate and tampered receipts',()=>{const a=fixture();assert.throws(()=>review(a.slice(1)),/REVIEW_INCOMPLETE/);assert.throws(()=>review([a[0],...a.slice(0,-1)]),/REVIEW_DUPLICATE/);assert.throws(()=>review([{...a[0],report:a[0].report+' '},...a.slice(1)]),/V6_CAMPAIGN_REPORT_HASH/);});
test('disabled does no database work',async()=>assert.equal((await runComparativeReview(null)).status,'V6_REVIEW_DISABLED'));
test('isolated postgres: persist and replay immutable report; source unchanged', {skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{const {default:pg}=await import('pg');const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});try{await db.query('CREATE TABLE cj_v6_training_reports(protocol text,manifest_sha char(64),pair text,report_sha char(64),report text,PRIMARY KEY(protocol,manifest_sha,pair))');for(const r of fixture())await db.query('INSERT INTO cj_v6_training_reports VALUES($1,$2,$3,$4,$5)',[PROTOCOL,MANIFEST_SHA,r.pair,r.sha,r.report]);const before=(await db.query('SELECT * FROM cj_v6_training_reports ORDER BY pair')).rows;const a=await runComparativeReview(db,{approved:true}),b=await runComparativeReview(db,{approved:true});assert.equal(a.status,'V6_REVIEW_VERIFIED');assert.equal(b.status,'V6_REVIEW_ALREADY_VERIFIED');assert.equal(a.reportSha256,b.reportSha256);assert.equal(a.candidates.length,7);assert.deepEqual((await db.query('SELECT * FROM cj_v6_training_reports ORDER BY pair')).rows,before);assert.equal((await db.query('SELECT count(*)::int AS n FROM cj_v6_comparative_review')).rows[0].n,1);console.log('CJ_REVIEW_TEST_PASS '+JSON.stringify({pairs:25,comparisons:175,sourcePreserved:true,idempotent:true,syntheticOnly:true}));}finally{await db.end();}});

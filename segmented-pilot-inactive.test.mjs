import test from 'node:test';import assert from 'node:assert/strict';
import {forceInactive,PILOT_FLAGS} from './segmented-pilot-inactive.mjs';
test('inactive rollout forces every pilot flag off, clears approval, preserves existing agents',()=>{
 const env={...Object.fromEntries(PILOT_FLAGS.map(k=>[k,'1'])),CJ_SEGMENT_STREAM_MISSION_PLAN:'old',CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA:'old',CJ_AGENT_RUNTIME_ENABLED:'1',DATABASE_URL:'fixture'};
 const report=forceInactive(env,'22.22.0');assert.equal(report.allPilotFlagsOff,true);assert.equal(report.planPresent,false);assert.ok(PILOT_FLAGS.every(k=>env[k]==='0'));assert.equal(env.CJ_SEGMENT_STREAM_MISSION_PLAN,undefined);assert.equal(env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA,undefined);assert.equal(env.CJ_AGENT_RUNTIME_ENABLED,'1');assert.equal(env.DATABASE_URL,'fixture');
});
test('unsupported Node refuses startup',()=>assert.throws(()=>forceInactive({},'20.0.0'),/NODE_UNSUPPORTED/));

import {approveVerifiedPilot,APPROVED_PLAN_SHA,APPROVED_ARCHIVE_ID} from './segmented-pilot-inactive.mjs';
const plan='{"protocol":"CJ_SEGMENT_STREAM_MISSION_PILOT_V2","jobs":[{"exchange":"BITUNIX","symbol":"BTCUSDT","timeframe":"1d","mode":"frozen","segmentIndex":0,"manifestSha256":"5cd546f2ac7c8b895e00044ce1e997a619ae72f49d4ed4345a9f5a5662572bf6","baselineReportSha256":"a62da5cc4d6efd36053bd05701fd616e1167ca17115fbc2b1e2b8ded06beb620"}]}';
const verified={status:'MISSION_PLAN_PREPARED_NOT_APPROVED',readOnly:true,plan,planSha256:APPROVED_PLAN_SHA,archiveId:APPROVED_ARCHIVE_ID,segment:{bars:877},precision:{priceStep:0.1},storage:{warning:false}};
test('only exact approved plan enables six flags; long detail stays disabled',()=>{
 const env={CJ_AGENT_RUNTIME_ENABLED:'1'};forceInactive(env,'22.22.0');
 assert.equal(approveVerifiedPilot(env,verified).status,'PILOT_APPROVED_SINGLE_MISSION');
 assert.equal(env.CJ_SEGMENT_STREAM_MISSION_PLAN,plan);assert.equal(env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA,APPROVED_PLAN_SHA);
 for(const k of PILOT_FLAGS)assert.equal(env[k],k==='CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED'?'0':'1');
});
test('changed plan, mismatched SHA, archive, storage warning or failed preflight cannot activate',()=>{
 for(const x of [{...verified,plan:plan+' '},{...verified,planSha256:'0'.repeat(64)},{...verified,archiveId:'0'.repeat(64)},{...verified,storage:{warning:true}},{...verified,status:'PREFLIGHT_BLOCKED'}]){
  const env={CJ_AGENT_RUNTIME_ENABLED:'1'};forceInactive(env,'22.22.0');assert.equal(approveVerifiedPilot(env,x).status,'PILOT_APPROVAL_BLOCKED');assert.ok(PILOT_FLAGS.every(k=>env[k]==='0'));
 }
});

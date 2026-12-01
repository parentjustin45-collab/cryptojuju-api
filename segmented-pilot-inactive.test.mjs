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

import {approveVerifiedLongPilot,APPROVED_LONG_PLAN_SHA,APPROVED_LONG_ARCHIVE_ID} from './segmented-pilot-inactive.mjs';
const priorReceipt='0026b606c12c64151fab0eb16f1a9455a3b3661969ac1011efdcea90597a0a6d';
const longPlan='{"protocol":"CJ_SEGMENT_STREAM_MISSION_PILOT_V2","jobs":[{"exchange":"BITUNIX","symbol":"BTCUSDT","timeframe":"4h","mode":"frozen","segmentIndex":0,"manifestSha256":"ad9c6ba0c48fc44b560c9e146a8be0010c04ebdcfc6d781eab4dc937b506d4b1","baselineReportSha256":"ac1960cdc28c60745389b6cbe3e3ea8d4e5a0ee6688cfa51e70b0184f5611c04","expectedArchiveId":"497f1977d63716cd0fb5643b28f9e19cd699e371ad3bf518f8d9d9ea078367f5","priorReceiptSha256":"0026b606c12c64151fab0eb16f1a9455a3b3661969ac1011efdcea90597a0a6d"}]}';
const longVerified={status:'FIRST_LONG_PLAN_PREPARED_NOT_APPROVED',readOnly:true,plan:longPlan,planSha256:APPROVED_LONG_PLAN_SHA,proposal:{expectedParentArchiveId:APPROVED_LONG_ARCHIVE_ID,detailRoute:'LONG_V2',segment:{bars:5280},priceStep:.1},prior:{status:'PRIOR_DAILY_VERIFIED',receiptSha256:priorReceipt},storage:{warning:false}};
test('exact 4h plan only; old Daily activation removed and all seven long flags enabled',()=>{
 const env={CJ_AGENT_RUNTIME_ENABLED:'1'};forceInactive(env,'22.22.0');
 assert.equal(approveVerifiedLongPilot(env,longVerified).status,'LONG_PILOT_APPROVED_SINGLE_MISSION');assert.equal(env.CJ_SEGMENT_STREAM_MISSION_PLAN,longPlan);assert.equal(env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA,APPROVED_LONG_PLAN_SHA);assert.ok(PILOT_FLAGS.every(k=>env[k]==='1'));
});
test('4h refuses changed bytes, wrong prior receipt, warning, wrong route or different timeframe',()=>{
 for(const x of [{...longVerified,plan:longPlan+' '},{...longVerified,plan:longPlan.replace('"4h"','"1h"')},{...longVerified,prior:{...longVerified.prior,receiptSha256:'0'.repeat(64)}},{...longVerified,storage:{warning:true}},{...longVerified,proposal:{...longVerified.proposal,detailRoute:'SHORT_V1'}}]){
  const env={CJ_AGENT_RUNTIME_ENABLED:'1'};forceInactive(env,'22.22.0');assert.equal(approveVerifiedLongPilot(env,x).status,'LONG_PILOT_APPROVAL_BLOCKED');assert.ok(PILOT_FLAGS.every(k=>env[k]==='0'));
 }
});

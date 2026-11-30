import test from 'node:test';import assert from 'node:assert/strict';
import {forceInactive,PILOT_FLAGS} from './segmented-pilot-inactive.mjs';
test('inactive rollout forces every pilot flag off, clears approval, preserves existing agents',()=>{
 const env={...Object.fromEntries(PILOT_FLAGS.map(k=>[k,'1'])),CJ_SEGMENT_STREAM_MISSION_PLAN:'old',CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA:'old',CJ_AGENT_RUNTIME_ENABLED:'1',DATABASE_URL:'fixture'};
 const report=forceInactive(env,'22.22.0');assert.equal(report.allPilotFlagsOff,true);assert.equal(report.planPresent,false);assert.ok(PILOT_FLAGS.every(k=>env[k]==='0'));assert.equal(env.CJ_SEGMENT_STREAM_MISSION_PLAN,undefined);assert.equal(env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA,undefined);assert.equal(env.CJ_AGENT_RUNTIME_ENABLED,'1');assert.equal(env.DATABASE_URL,'fixture');
});
test('unsupported Node refuses startup',()=>assert.throws(()=>forceInactive({},'20.0.0'),/NODE_UNSUPPORTED/));

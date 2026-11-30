// Temporary first-rollout interlock. Activation requires a distinct reviewed revision.
export const PILOT_FLAGS=Object.freeze([
 'CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ENABLED',
 'CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED',
 'CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED','CJ_SEGMENT_STREAM_MISSIONS_ENABLED',
 'CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED'
]);
export function forceInactive(env,version){
 const major=Number(String(version).split('.')[0]);
 if(!Number.isInteger(major)||major<22)throw Error('SEGMENTED_PILOT_NODE_UNSUPPORTED');
 for(const key of PILOT_FLAGS)env[key]='0';
 delete env.CJ_SEGMENT_STREAM_MISSION_PLAN;
 delete env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA;
 return {status:'PILOT_INACTIVE_FORCED',nodeVersion:version,allPilotFlagsOff:PILOT_FLAGS.every(k=>env[k]==='0'),planPresent:false,paidCalls:0,noTrading:true};
}

import {createHash} from 'node:crypto';
export const APPROVED_PLAN_SHA='06eeb3eb66d1b2564a5301bac192578242d428bc3289022794f42d13b6cfcf51';
export const APPROVED_ARCHIVE_ID='717d1befdb4a4fb5692432042e94fe70c063cff9c500aac1ccb7d9e8bfc80d72';
// Activate only after fresh DB readback matches the exact user-approved plan.
// Existing supervisor owns all execution, leases, retry and slot rules.
export function approveVerifiedPilot(env,result){
 if(result?.status!=='MISSION_PLAN_PREPARED_NOT_APPROVED'||result.readOnly!==true||
    result.planSha256!==APPROVED_PLAN_SHA||typeof result.plan!=='string'||
    createHash('sha256').update(result.plan).digest('hex')!==APPROVED_PLAN_SHA||
    result.archiveId!==APPROVED_ARCHIVE_ID||result.segment?.bars!==877||
    result.precision?.priceStep!==0.1||result.storage?.warning!==false||
    env.CJ_AGENT_RUNTIME_ENABLED!=='1')return {status:'PILOT_APPROVAL_BLOCKED',paidCalls:0,noTrading:true};
 const p=JSON.parse(result.plan),j=p.jobs?.[0];
 if(p.protocol!=='CJ_SEGMENT_STREAM_MISSION_PILOT_V2'||p.jobs.length!==1||j.exchange!=='BITUNIX'||j.symbol!=='BTCUSDT'||j.timeframe!=='1d'||j.segmentIndex!==0||j.mode!=='frozen')return {status:'PILOT_APPROVAL_BLOCKED',paidCalls:0,noTrading:true};
 for(const key of PILOT_FLAGS)env[key]=key==='CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED'?'0':'1';
 env.CJ_SEGMENT_STREAM_MISSION_PLAN=result.plan;
 env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA=APPROVED_PLAN_SHA;
 return {status:'PILOT_APPROVED_SINGLE_MISSION',planSha256:APPROVED_PLAN_SHA,archiveId:APPROVED_ARCHIVE_ID,longDetailEnabled:false,paidCalls:0,noTrading:true};
}

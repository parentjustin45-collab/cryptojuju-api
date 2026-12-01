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

export const APPROVED_LONG_PLAN_SHA='95a5785061de89c63f9bd2d6b95d9392e4b94849fe66327559db045af04f482d';
export const APPROVED_LONG_ARCHIVE_ID='497f1977d63716cd0fb5643b28f9e19cd699e371ad3bf518f8d9d9ea078367f5';
const PRIOR_DAILY_RECEIPT='0026b606c12c64151fab0eb16f1a9455a3b3661969ac1011efdcea90597a0a6d';
// Exact 4h approval only; no approval of further timeframes here.
export function approveVerifiedLongPilot(env,result){
 const p=result?.proposal;
 if(result?.status!=='FIRST_LONG_PLAN_PREPARED_NOT_APPROVED'||result.readOnly!==true||
    result.planSha256!==APPROVED_LONG_PLAN_SHA||typeof result.plan!=='string'||
    createHash('sha256').update(result.plan).digest('hex')!==APPROVED_LONG_PLAN_SHA||
    p?.expectedParentArchiveId!==APPROVED_LONG_ARCHIVE_ID||p?.detailRoute!=='LONG_V2'||
    p.segment?.bars!==5280||p.priceStep!==0.1||result.storage?.warning!==false||
    result.prior?.status!=='PRIOR_DAILY_VERIFIED'||result.prior.receiptSha256!==PRIOR_DAILY_RECEIPT||
    env.CJ_AGENT_RUNTIME_ENABLED!=='1')return {status:'LONG_PILOT_APPROVAL_BLOCKED',paidCalls:0,noTrading:true};
 const plan=JSON.parse(result.plan),j=plan.jobs?.[0];
 if(plan.protocol!=='CJ_SEGMENT_STREAM_MISSION_PILOT_V2'||plan.jobs.length!==1||j.exchange!=='BITUNIX'||j.symbol!=='BTCUSDT'||j.timeframe!=='4h'||j.segmentIndex!==0||j.mode!=='frozen'||j.expectedArchiveId!==APPROVED_LONG_ARCHIVE_ID||j.priorReceiptSha256!==PRIOR_DAILY_RECEIPT)return {status:'LONG_PILOT_APPROVAL_BLOCKED',paidCalls:0,noTrading:true};
 for(const key of PILOT_FLAGS)env[key]='1';
 env.CJ_SEGMENT_STREAM_MISSION_PLAN=result.plan;
 env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA=APPROVED_LONG_PLAN_SHA;
 return {status:'LONG_PILOT_APPROVED_SINGLE_MISSION',planSha256:APPROVED_LONG_PLAN_SHA,archiveId:APPROVED_LONG_ARCHIVE_ID,timeframe:'4h',priorReceiptSha256:PRIOR_DAILY_RECEIPT,paidCalls:0,noTrading:true};
}

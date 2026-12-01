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
 delete env.CJ_SEGMENT_STREAM_NEXT_PLAN;
 delete env.CJ_SEGMENT_STREAM_NEXT_APPROVED_SHA;
 env.CJ_SEGMENT_AUTO_EXPANSION_ENABLED='0';
 delete env.CJ_SEGMENT_AUTO_EXPANSION_APPROVED_SHA;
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

export const COMPLETED_4H_RECEIPT='abadf0a5f3cc2e6955a98746f3008bf8c6c7ba4f08042189dc54527357716b5c';
export const COMPLETED_4H_PLAN='{"protocol":"CJ_SEGMENT_STREAM_MISSION_PILOT_V2","jobs":[{"exchange":"BITUNIX","symbol":"BTCUSDT","timeframe":"4h","mode":"frozen","segmentIndex":0,"manifestSha256":"ad9c6ba0c48fc44b560c9e146a8be0010c04ebdcfc6d781eab4dc937b506d4b1","baselineReportSha256":"ac1960cdc28c60745389b6cbe3e3ea8d4e5a0ee6688cfa51e70b0184f5611c04","expectedArchiveId":"497f1977d63716cd0fb5643b28f9e19cd699e371ad3bf518f8d9d9ea078367f5","priorReceiptSha256":"0026b606c12c64151fab0eb16f1a9455a3b3661969ac1011efdcea90597a0a6d"}]}';
export const APPROVED_SEQUENCE_SHA='f7d67c762e096ba86c1bdb09fac61af0d60d875cb2d43a443b11d7384af19617';
// Exact, previously read-only verified proposals; user approved this order.
export const APPROVED_SEQUENCE_PLAN=JSON.stringify({protocol:'CJ_SEGMENT_STREAM_MISSION_PILOT_V2',jobs:[
 ['1h','4f2eddf870f0ee409024a321edbd0078831f900598a72fc023d76de5a7a54818','c04778e00c9539bf0095ae3a914840ecb31780dc2fd49843fdc10ae36149cacc','37d241ae78d9cdb4f3af18d6bc67fe815a746567df7f7500f068f690095c1312'],
 ['30m','ab21f780278222b4614e8bc82a20ab7ffc9e927c4418dcffe39843c8dcf5dbaa','8a59f5ae326a4ab67f1989fc14257c4e4006db7a55869ec0e01312138b47e6b6','1bf2bfb26e72190e0dfd96446750b6014cc2271dac36219d79e0772733ee8527'],
 ['15m','2e6364f89861142e848953dc1b7578395695577fcc7d9169b88d0cab95afdc18','70cb2c4accc80c06731b896d295f04bd8fb86cd22aa2222fdd53c1110a5d95ba','d79aea7d49b0b82b134af02b5fd2d234508d26836125c679b246eddd6bfee3b2']
].map(([timeframe,manifestSha256,baselineReportSha256,expectedArchiveId])=>({exchange:'BITUNIX',symbol:'BTCUSDT',timeframe,mode:'frozen',segmentIndex:0,manifestSha256,baselineReportSha256,expectedArchiveId,priorReceiptSha256:COMPLETED_4H_RECEIPT}))});
export function stageApprovedSequence(env,proof){
 const sha=x=>createHash('sha256').update(x).digest('hex');
 if(proof?.status!=='PRIOR_LONG_VERIFIED'||proof.readOnly!==true||proof.timeframe!=='4h'||proof.bars!==5280||proof.simulations!==39||proof.archiveRows!==proof.pages+2||proof.receiptSha256!==COMPLETED_4H_RECEIPT||proof.archiveId!==APPROVED_LONG_ARCHIVE_ID||proof.noTrainingExport!==true||proof.paidCalls!==0||env.CJ_AGENT_RUNTIME_ENABLED!=='1'||sha(COMPLETED_4H_PLAN)!==APPROVED_LONG_PLAN_SHA||sha(APPROVED_SEQUENCE_PLAN)!==APPROVED_SEQUENCE_SHA)
  return {status:'SEQUENCE_STAGING_BLOCKED',paidCalls:0};
 for(const k of PILOT_FLAGS)env[k]='1';
 // Retain only the completed 4h plan until its no-due-work slot verifies it.
 env.CJ_SEGMENT_STREAM_MISSION_PLAN=COMPLETED_4H_PLAN;
 env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA=APPROVED_LONG_PLAN_SHA;
 env.CJ_SEGMENT_STREAM_NEXT_PLAN=APPROVED_SEQUENCE_PLAN;
 env.CJ_SEGMENT_STREAM_NEXT_APPROVED_SHA=APPROVED_SEQUENCE_SHA;
 return {status:'SEQUENCE_STAGED_AWAITING_4H_NO_DUE_WORK',priorPlanSha256:APPROVED_LONG_PLAN_SHA,nextPlanSha256:APPROVED_SEQUENCE_SHA,timeframes:['1h','30m','15m'],paidCalls:0};
}

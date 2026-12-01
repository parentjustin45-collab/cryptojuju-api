import {createHash} from 'node:crypto';
import {PILOT_FLAGS} from './segmented-pilot-inactive.mjs';
// Exact proposal observed after independent BTC final archive readback.
// User approved adding the remaining tokens, starting with ETH.
export const ETH_PROPOSAL_SHA='cfc0904de1e728deda50ba52e60d67aa2c0a5fa8dbe138a2f52dfb9f048cda43';
export const ETH_ARCHIVE='9786941a3372cfbf408e66fb3ae68d082e343bbdf2f93f9a469d11faa66bd2c8';
export const ETH_JOB=Object.freeze({exchange:'BITUNIX',symbol:'ETHUSDT',timeframe:'1d',mode:'frozen',segmentIndex:0,manifestSha256:'5e2efcfa4f7b4a64cc9d121e6206ee96f72b5a5797622809314af91027e9bbb6',baselineReportSha256:'43b109501bbaa633e4c9fffa67b7855e58befe488e15f224ba95832253e71f47'});
const sha=s=>createHash('sha256').update(s).digest('hex');
export const ETH_PLAN=JSON.stringify({protocol:'CJ_SEGMENT_STREAM_MISSION_PILOT_V2',jobs:[ETH_JOB]});
export const ETH_PLAN_SHA=sha(ETH_PLAN);
export function approveEthDaily(env,r){
 const p=r?.proposal,blocked={status:'ETH_DAILY_APPROVAL_BLOCKED',paidCalls:0};
 if(env.CJ_AGENT_RUNTIME_ENABLED!=='1'||r?.readOnly!==true||r.status!=='EXPANSION_PROPOSAL_NOT_APPROVED'||r.proposalSha256!==ETH_PROPOSAL_SHA||!p||sha(JSON.stringify(p))!==ETH_PROPOSAL_SHA||r.storage?.warning!==false||p.expectedParentArchiveId!==ETH_ARCHIVE||p.detailRoute!=='SHORT_V1'||p.segment?.bars!==877||p.priceStep!==.01||p.noTrading!==true||p.noTrainingExport!==true)return blocked;
 for(const key of Object.keys(ETH_JOB)){if(key!=='mode'&&p[key]!==ETH_JOB[key])return blocked;}
 for(const k of PILOT_FLAGS)env[k]=k==='CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED'?'0':'1';
 env.CJ_SEGMENT_STREAM_MISSION_PLAN=ETH_PLAN;env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA=ETH_PLAN_SHA;
 return {status:'ETH_DAILY_APPROVED_SINGLE_MISSION',planSha256:ETH_PLAN_SHA,archiveId:ETH_ARCHIVE,market:'ETHUSDT',timeframe:'1d',bars:877,paidCalls:0,noTrading:true};
}

import {PILOT_FLAGS} from './segmented-pilot-inactive.mjs';
import {PLAN_SHA,SCOPE,ETH_PROOF} from './vendor/cryptojuju-charts/backtest/agents/render/historical-auto-expansion.mjs';
// Owner approved the full frozen Bitunix continuation on 2026-12-01.
// Exact immutable scope only, no new market cohort or paid execution.
export const APPROVED_SHA='40be24145e256b3b85f3493888ff7e44becd9137eb294f053e910ad26aed69ae';
export function approveAutoExpansion(env,proof){
 const blocked={status:'AUTO_EXPANSION_APPROVAL_BLOCKED',paidCalls:0};
 if(env.CJ_AGENT_RUNTIME_ENABLED!=='1'||PLAN_SHA!==APPROVED_SHA||SCOPE.length!==19||proof?.status!=='PRIOR_DAILY_VERIFIED'||proof.readOnly!==true||proof.receiptSha256!==ETH_PROOF.receiptSha||proof.archiveId!==ETH_PROOF.archiveId||proof.detailArchiveId!==ETH_PROOF.detailId||proof.bars!==877||proof.simulations!==39||proof.archiveRows!==proof.pages+2||proof.paidCalls!==0||proof.noTrainingExport!==true)return blocked;
 for(const k of PILOT_FLAGS)env[k]='1';
 env.CJ_SEGMENT_AUTO_EXPANSION_ENABLED='1';
 env.CJ_SEGMENT_AUTO_EXPANSION_APPROVED_SHA=APPROVED_SHA;
 return {status:'AUTO_EXPANSION_APPROVED_19_PAIRS',planSha256:APPROVED_SHA,remainingPairs:SCOPE.length,first:SCOPE[0],last:SCOPE.at(-1),cadence:'EXISTING_IDLE_HOURLY_SLOT',noTrading:true,noTrainingExport:true,noPromotion:true,paidCalls:0};
}

// Read-only closure and first admission; never seed or activate a queue.
import {verifyCompletedLongPilot} from './vendor/cryptojuju-charts/backtest/agents/render/historical-segmented-missions.mjs';
import {prepareExpansion} from './vendor/cryptojuju-charts/backtest/agents/render/historical-expansion-preflight.mjs';
export const BTC_LAST_PROOF=Object.freeze({planSha:'f7d67c762e096ba86c1bdb09fac61af0d60d875cb2d43a443b11d7384af19617',missionId:'a5290f6c70a3c4805a234d7cff1f1179b8511294caa9b92aef5c482490172090',receiptSha:'839a82e43a77a7749df90202b50f7952349ebc04c05591189a970bb605ebaa62',archiveId:'d79aea7d49b0b82b134af02b5fd2d234508d26836125c679b246eddd6bfee3b2',detailId:'7b32fd2bf82649fb142049c0c86fb1ab7aa0227cad4366255d3c1d57c481db8b',timeframe:'15m'});
export async function closeBtcAndPrepareEth(db,opts={},verify=verifyCompletedLongPilot,prepare=prepareExpansion){
 const closure=await verify(db,BTC_LAST_PROOF);
 if(closure.status!=='PRIOR_LONG_VERIFIED'||closure.receiptSha256!==BTC_LAST_PROOF.receiptSha||closure.archiveId!==BTC_LAST_PROOF.archiveId||closure.detailArchiveId!==BTC_LAST_PROOF.detailId||closure.bars!==84525||closure.simulations!==39||closure.archiveRows!==closure.pages+2||closure.paidCalls!==0||closure.noTrainingExport!==true)throw Error('BTC_CLOSURE_SCOPE');
 const admission=await prepare(db,{...opts,exchange:'BITUNIX',symbol:'ETHUSDT',timeframe:'1d',segmentIndex:0});
 return {status:'BTC_CLOSED_ETH_PREFLIGHT',closure,admission,noExecution:true,paidCalls:0};
}

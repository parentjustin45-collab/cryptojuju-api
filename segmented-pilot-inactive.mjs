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

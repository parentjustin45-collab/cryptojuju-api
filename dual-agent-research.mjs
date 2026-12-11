/* Two bounded research missions alongside the existing V6 campaign.
 * One task per available slot, no archived data or existing reports modified. */
import {createHash} from 'node:crypto';
import {plans,PROTOCOL as TRAINING,verifyReport} from './bitunix-v5-training-campaign.mjs';
import {PLAN as PILOT} from './bitunix-v5-training-pilot.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
import {PROTOCOL as FRANK,evaluateFrank} from './frank-zero-right-lifecycle.mjs';
import {PROTOCOL as VECTOR,SOURCE_SHA,readVectorTiming} from './vector-paired-timing-v2.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)},key=x=>x.symbol+'|'+x.timeframe;
const FOUR='CJ_FOUR_AGENT_HISTORICAL_PROFILES_V1',PILOT_SHA='b7eefd18104caa372bb329a0816f9f80f43c919250cd896de5fe62e111be7425',step={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
const policy={exploratoryOnly:true,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false};
function verified(row){need(row&&typeof row.report==='string'&&sha(row.report)===row.sha,'DUAL_REPORT_HASH');return JSON.parse(row.report);}
export async function runDualResearch(pool,{approved=false,mission}={}){
 if(!approved)return {status:'DUAL_RESEARCH_DISABLED'};
 need(['vector','frank'].includes(mission),'DUAL_MISSION');
 if(process.memoryUsage().rss>=200*1048576)return {status:'DUAL_MEMORY_PAUSED',mission};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261217) AS acquired')).rows[0].acquired;
  if(!locked)return {status:'DUAL_BUSY',mission};
  await db.query('CREATE TABLE IF NOT EXISTS cj_dual_agent_research (protocol text NOT NULL,scope text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,scope))');
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const protocol=mission==='vector'?VECTOR:FRANK;
  const rows=(await db.query('SELECT scope,trim(report_sha) AS sha,report FROM cj_dual_agent_research WHERE protocol=$1 ORDER BY scope',[protocol])).rows;
  let scope,report,progress;
  if(mission==='vector'){
   need(rows.length<=1,'DUAL_VECTOR_COUNT');
   if(rows.length){const p=verified(rows[0]);need(rows[0].scope===SOURCE_SHA&&p.protocol===VECTOR&&p.sourceSha256===SOURCE_SHA&&p.input===165&&p.admitted===159&&p.pairedCount===64&&p.noPromotion===true,'DUAL_VECTOR_SAVED');await db.query('COMMIT');tx=false;return {status:'VECTOR_TIMING_ALREADY_VERIFIED',mission,reportSha256:rows[0].sha,input:p.input,admitted:p.admitted,pairedCount:p.pairedCount,ranked:p.ranked.length,...policy};}
   scope=SOURCE_SHA;report=await readVectorTiming(db);
   need(report.pairedCount===64,'DUAL_VECTOR_PAIRS');
   progress={input:report.input,admitted:report.admitted,pairedCount:report.pairedCount,shiftByRating:report.shiftByRating,ranked:report.ranked.length,top:report.ranked.map(r=>({feature:r.feature,direction:r.direction,strata:r.strata.length})),missingCases:report.labels.missing,...policy};
  }else{
   const complete=new Set();
   for(const r of rows){const p=verified(r),plan=plans.find(x=>key(x)===r.scope);need(plan&&!complete.has(r.scope)&&p.protocol===FRANK&&p.pair===r.scope&&p.trainingBars===plan.trainingBars&&p.baselineParity===true&&p.prefixChecks===2&&p.holdoutUsed===false&&p.noPromotion===true,'DUAL_FRANK_SAVED');complete.add(r.scope);}
   const rank={'4h':0,'1d':1,'1h':2,'30m':3,'15m':4};
   const plan=[...plans].sort((a,b)=>Number(key(b)===key(PILOT))-Number(key(a)===key(PILOT))||rank[a.timeframe]-rank[b.timeframe]||a.symbol.localeCompare(b.symbol)).find(x=>!complete.has(key(x)));
   if(!plan){await db.query('COMMIT');tx=false;return {status:'FRANK_LIFECYCLE_COMPLETE',mission,completedPairs:complete.size,targetPairs:25,...policy};}
   scope=key(plan);const isPilot=scope===key(PILOT);
   const q=isPilot?await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PILOT.protocol]):await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1 AND symbol=$2 AND timeframe=$3',[TRAINING,plan.symbol,plan.timeframe]);
   need(q.rowCount===1,'DUAL_V5_RECEIPT');const v5=verified(q.rows[0]);
   if(isPilot)need(q.rows[0].sha===PILOT_SHA&&v5.status==='V5_TRAINING_PILOT_VERIFIED','DUAL_PILOT');else verifyReport(v5,plan);
   const f=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_four_agent_historical_profiles WHERE protocol=$1 AND pair=$2',[FOUR,scope]);need(f.rowCount===1,'DUAL_FOUR_RECEIPT');const h=verified(f.rows[0]);
   const bounds=historicalTargetFor(plan.symbol,plan.timeframe),endMs=bounds.startMs+plan.trainingBars*step[plan.timeframe];
   need(h.protocol===FOUR&&h.pair===scope&&h.trainingReportSha256===q.rows[0].sha&&h.trainingEndExclusive===endMs&&h.holdoutUsed===false&&v5.holdoutStartTime===endMs,'DUAL_BOUNDARY');
   const src=await loadHistoricalPeriod(db,{symbol:plan.symbol,timeframe:plan.timeframe,startMs:bounds.startMs,endMs});
   need(src.barCount===plan.trainingBars&&src.sequenceSha256===h.sourceSequenceSha256,'DUAL_SOURCE');
   const frank=v5.comparisons.find(x=>x.channel==='frank_divergence');need(frank&&frank.baseline.eventSha256===frank.candidate.eventSha256,'DUAL_FRANK_BASELINE');
   report={...evaluateFrank(src.candles,{priceStep:v5.priceStep,intervalMs:step[plan.timeframe]},plan.warmup,frank.candidate.eventSha256),pair:scope,sourceSequenceSha256:src.sequenceSha256,v5ReportSha256:q.rows[0].sha,fourReportSha256:f.rows[0].sha,trainingEndExclusive:endMs};
   progress={pair:scope,completedPairs:complete.size+1,targetPairs:25,provisional:report.provisional,confirmed:report.confirmed,invalidated:report.invalidated,unresolved:report.unresolved,exactMatches:report.exactMatches,originalNotAnticipated:report.originalNotAnticipated,changedTypeOrReference:report.changedTypeOrReference,closedBarOnly:true,intrabarTested:false,...policy};
  }
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<2*1048576,'DUAL_REPORT_SIZE');
  await db.query('COMMIT');tx=false;
  const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  if(storageState(Number(cap.rows[0].bytes),undefined,2*Buffer.byteLength(body)).warning)return {status:'DUAL_STORAGE_PAUSED',mission};
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_dual_agent_research(protocol,scope,report_sha,report) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING scope',[protocol,scope,digest,body]);need(ins.rowCount===1,'DUAL_INSERT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_dual_agent_research WHERE protocol=$1 AND scope=$2',[protocol,scope]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'DUAL_READBACK');
  await db.query('COMMIT');tx=false;return {status:mission==='vector'?'VECTOR_TIMING_VERIFIED':'FRANK_LIFECYCLE_PAIR_VERIFIED',mission,reportSha256:digest,...progress};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261217)')}catch{discard=true}db.release(discard);}
}

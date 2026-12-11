/* One existing research slot = one historical market/timeframe, seven variants.
 * Training partition only, immutable V5 receipts and historical source hashes.
 * Resume by receipts; no repeated completed cases, no paid calls. */
import {createHash} from 'node:crypto';
import {plans,PROTOCOL as TRAINING,verifyReport} from './bitunix-v5-training-campaign.mjs';
import {PLAN as PILOT} from './bitunix-v5-training-pilot.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
import {PROTOCOL,SELECTION_SHA,SPECS,POLICY,verifySelection,evaluate} from './v6-seven-prototypes.mjs';
import {PROTOCOL as SELECTION,SOURCE_SHA} from './v6-candidate-selection.mjs';
const FOUR='CJ_FOUR_AGENT_HISTORICAL_PROFILES_V1',PILOT_SHA='b7eefd18104caa372bb329a0816f9f80f43c919250cd896de5fe62e111be7425';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)},key=x=>x.symbol+'|'+x.timeframe;
const step={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
export const MANIFEST_SHA=sha(JSON.stringify(SPECS));
export function verifySaved(row,plan){
 need(row&&typeof row.report==='string'&&sha(row.report)===row.sha,'V6_CAMPAIGN_REPORT_HASH');
 const p=JSON.parse(row.report);
 need(p.protocol===PROTOCOL&&p.selectionSha256===SELECTION_SHA&&p.manifestSha256===MANIFEST_SHA&&p.pair===key(plan)&&p.trainingBars===plan.trainingBars&&p.warmup===plan.warmup&&p.baselineParity===true&&p.prefixChecks===2&&p.holdoutUsed===false&&p.noPromotion===true&&p.noTrading===true&&p.liveSignalsChanged===false&&p.comparisons?.length===7&&p.comparisons.every((c,i)=>c.id===SPECS[i].id&&c.sourceId===SPECS[i].sourceId&&c.channel===SPECS[i].channel),'V6_CAMPAIGN_SAVED_SCOPE');
 return p;
}
export async function runV6Campaign(pool,{approved=false}={}){
 if(!approved)return {status:'V6_CAMPAIGN_DISABLED'};
 if(process.memoryUsage().rss>=200*1048576)return {status:'V6_CAMPAIGN_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261216) AS acquired')).rows[0].acquired;if(!locked)return {status:'V6_CAMPAIGN_BUSY'};
  await db.query('CREATE TABLE IF NOT EXISTS cj_v6_training_reports (protocol text NOT NULL,manifest_sha char(64) NOT NULL,pair text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,manifest_sha,pair))');
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const selected=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_candidate_selection WHERE protocol=$1 AND source_sha=$2 AND report_sha=$3',[SELECTION,SOURCE_SHA,SELECTION_SHA]);
  need(selected.rowCount===1,'V6_CAMPAIGN_SELECTION');verifySelection(selected.rows[0]);
  const done=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_v6_training_reports WHERE protocol=$1 AND manifest_sha=$2 ORDER BY pair',[PROTOCOL,MANIFEST_SHA]);
  const completed=new Set();
  for(const r of done.rows){const plan=plans.find(p=>key(p)===r.pair);need(plan&&!completed.has(r.pair),'V6_CAMPAIGN_PAIR');verifySaved(r,plan);completed.add(r.pair);}
  const progress=()=>({completedPairs:completed.size,targetPairs:25,completedComparisons:completed.size*7,targetComparisons:175,candidates:7,manifestSha256:MANIFEST_SHA,...POLICY});
  const order={'4h':0,'1d':1,'1h':2,'30m':3,'15m':4};
  const plan=[...plans].sort((a,b)=>Number(key(b)===key(PILOT))-Number(key(a)===key(PILOT))||order[a.timeframe]-order[b.timeframe]||a.symbol.localeCompare(b.symbol)).find(p=>!completed.has(key(p)));
  if(!plan){await db.query('COMMIT');tx=false;return {status:'V6_CAMPAIGN_COMPLETE',...progress()};}
  const pair=key(plan),isPilot=pair===key(PILOT);
  const old=isPilot?await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PILOT.protocol]):await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1 AND symbol=$2 AND timeframe=$3',[TRAINING,plan.symbol,plan.timeframe]);
  need(old.rowCount===1&&sha(old.rows[0].report)===old.rows[0].sha,'V6_V5_RECEIPT');
  const v5=JSON.parse(old.rows[0].report);
  if(isPilot)need(old.rows[0].sha===PILOT_SHA&&v5.status==='V5_TRAINING_PILOT_VERIFIED','V6_PILOT_HASH');else verifyReport(v5,plan);
  const four=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_four_agent_historical_profiles WHERE protocol=$1 AND pair=$2',[FOUR,pair]);
  need(four.rowCount===1&&sha(four.rows[0].report)===four.rows[0].sha,'V6_FOUR_RECEIPT');
  const f=JSON.parse(four.rows[0].report),bounds=historicalTargetFor(plan.symbol,plan.timeframe),endMs=bounds.startMs+plan.trainingBars*step[plan.timeframe];
  need(f.protocol===FOUR&&f.pair===pair&&f.trainingBars===plan.trainingBars&&f.trainingEndExclusive===endMs&&f.trainingReportSha256===old.rows[0].sha&&f.holdoutUsed===false&&v5.trainingBars===plan.trainingBars&&v5.holdoutStartTime===endMs,'V6_TRAINING_BOUNDARY');
  const src=await loadHistoricalPeriod(db,{symbol:plan.symbol,timeframe:plan.timeframe,startMs:bounds.startMs,endMs});
  need(src.barCount===plan.trainingBars&&src.sequenceSha256===f.sourceSequenceSha256&&src.historyWindow.endTime===endMs,'V6_TRAINING_SOURCE_HASH');
  const result=evaluate(src.candles,{priceStep:v5.priceStep,intervalMs:step[plan.timeframe]},plan.timeframe,plan.warmup,v5.comparisons);
  const report={protocol:PROTOCOL,selectionSha256:SELECTION_SHA,manifestSha256:MANIFEST_SHA,pair,sourceSequenceSha256:src.sequenceSha256,v5ReportSha256:old.rows[0].sha,fourReportSha256:four.rows[0].sha,trainingEndExclusive:endMs,...result};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<512*1024,'V6_CAMPAIGN_REPORT_SIZE');
  await db.query('COMMIT');tx=false;
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(size.rows[0].bytes),undefined,2*Buffer.byteLength(body)).warning)return {status:'V6_CAMPAIGN_STORAGE_PAUSED',...progress()};
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_v6_training_reports(protocol,manifest_sha,pair,report_sha,report) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING pair',[PROTOCOL,MANIFEST_SHA,pair,digest,body]);need(ins.rowCount===1,'V6_CAMPAIGN_INSERT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_training_reports WHERE protocol=$1 AND manifest_sha=$2 AND pair=$3',[PROTOCOL,MANIFEST_SHA,pair]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'V6_CAMPAIGN_READBACK');
  verifySaved(back.rows[0],plan);
  await db.query('COMMIT');tx=false;completed.add(pair);
  return {status:'V6_TRAINING_PAIR_VERIFIED',pair,reportSha256:digest,...progress(),results:result.comparisons.map((c,i)=>({id:c.id,agent:SPECS[i].agent,side:SPECS[i].side,tag:SPECS[i].tag,feature:SPECS[i].feature,suppressed:c.counts.suppressed,target:c.counts.target,baselinePrecision:c.baseline.metrics.precisionPct,candidatePrecision:c.candidate.metrics.precisionPct,baselineCoverage:c.baseline.metrics.coveragePct,candidateCoverage:c.candidate.metrics.coveragePct,baselineMissed:c.baseline.metrics.missed,candidateMissed:c.candidate.metrics.missed}))};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261216)')}catch{discard=true;}db.release(discard);}
}

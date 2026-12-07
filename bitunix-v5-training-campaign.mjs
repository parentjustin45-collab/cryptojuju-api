/* One audited Bitunix training case per existing idle Binance slot.
 * No Binance or held-out candle is evaluated, no tuning or promotion.
 * Original BTC 4H pilot remains in its original table, never repeated. */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {PLAN as PILOT,evaluateTraining} from './bitunix-v5-training-pilot.mjs';
import {SPEC} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
export const PROTOCOL='CJ_BITUNIX_V5_TRAINING_CAMPAIGN_20261207';
const PILOT_SHA='b7eefd18104caa372bb329a0816f9f80f43c919250cd896de5fe62e111be7425';
const audit=JSON.parse((await readFile(new URL('./vendor/cryptojuju-charts/backtest/HISTORICAL_LIBRARY_FINAL_AUDIT_2026-11-27.md',import.meta.url),'utf8')).split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0]);
const tfs=['1d','4h','1h','30m','15m'],key=x=>x.symbol+'|'+x.timeframe;
export const plans=Object.freeze(audit.pairs.map(x=>Object.freeze({protocol:PROTOCOL,sourcePin:PILOT.sourcePin,symbol:x.symbol,timeframe:x.timeframe,bars:x.bars,trainingBars:Math.floor(x.bars*.7),sourceSequenceSha256:x.sourceSequenceSha256,baselineReportSha256:x.reportSha256,warmup:x.timeframe==='1d'?150:480,holdoutUsed:false,noPromotion:true,noTrading:true})).sort((a,b)=>tfs.indexOf(a.timeframe)-tfs.indexOf(b.timeframe)||a.symbol.localeCompare(b.symbol)));
need(audit.status==='PASS'&&plans.length===25&&new Set(plans.map(key)).size===25&&plans.every(x=>x.trainingBars>x.warmup+30)&&plans.some(x=>key(x)===key(PILOT)&&x.baselineReportSha256===PILOT.baselineReportSha256&&x.sourceSequenceSha256===PILOT.sourceSequenceSha256),'V5_CAMPAIGN_INVENTORY');
export function remaining(done,blocked=new Set()){return plans.filter(p=>key(p)!==key(PILOT)&&!done.has(key(p))&&!blocked.has(key(p)));}
const channels=['vector','momentum','speed','cipher','frank_divergence'];
export function verifyReport(report,plan){
 need(report.status==='V5_TRAINING_CASE_VERIFIED'&&JSON.stringify(report.plan)===JSON.stringify(plan)&&report.trainingBars===plan.trainingBars&&report.originalParity===true&&report.prefixChecks===2&&report.independentValidation===false&&report.noPromotion===true&&report.noTrading===true&&report.paidCalls===0&&report.comparisons?.length===5&&report.comparisons.every((x,i)=>x.channel===channels[i]&&x.baseline.simulations.length===3&&x.candidate.simulations.length===3),'V5_CAMPAIGN_REPORT_SCOPE');return report;
}
export async function runV5TrainingCampaign(pool,{approved=false}={}){
 if(!approved)return {status:'V5_CAMPAIGN_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'V5_CAMPAIGN_MEMORY_PAUSED'};
 const c=await pool.connect();let locked=false,tx=false,discard=false;
 try{
 locked=(await c.query('SELECT pg_try_advisory_lock(19428061,20261208) AS acquired')).rows[0].acquired;if(!locked)return {status:'V5_CAMPAIGN_BUSY'};
 const size=async(extra=0)=>{const q=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(q.rows[0].bytes),undefined,extra).warning,'V5_STORAGE_GUARD');};
 await size();
 const seed=await c.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PILOT.protocol]);
 need(seed.rowCount===1&&seed.rows[0].sha===PILOT_SHA&&sha(seed.rows[0].report)===PILOT_SHA,'V5_PILOT_RECEIPT');
 const p=JSON.parse(seed.rows[0].report);need(p.status==='V5_TRAINING_PILOT_VERIFIED'&&JSON.stringify(p.plan)===JSON.stringify(PILOT)&&p.comparisons.length===5,'V5_PILOT_SCOPE');
 await c.query("CREATE TABLE IF NOT EXISTS cj_bitunix_v5_training_campaign (protocol text NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,symbol,timeframe))");
 await c.query("CREATE TABLE IF NOT EXISTS cj_bitunix_v5_training_failures (protocol text NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,attempts integer NOT NULL,error text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,symbol,timeframe))");
 const done=new Set([key(PILOT)]),failures=new Map(),blocked=new Set();
 const saved=await c.query('SELECT symbol,timeframe,trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1',[PROTOCOL]);
 for(const row of saved.rows){const plan=plans.find(x=>key(x)===key(row));need(plan&&!done.has(key(row))&&sha(row.report)===row.sha,'V5_SAVED_SHA');verifyReport(JSON.parse(row.report),plan);done.add(key(row));}
 const errors=await c.query('SELECT symbol,timeframe,attempts,error FROM cj_bitunix_v5_training_failures WHERE protocol=$1',[PROTOCOL]);
 for(const row of errors.rows){need(plans.some(x=>key(x)===key(row))&&key(row)!==key(PILOT)&&Number.isInteger(row.attempts)&&row.attempts>=1&&row.attempts<=3,'V5_FAILURE_SCOPE');if(!done.has(key(row))){failures.set(key(row),row);if(row.attempts===3)blocked.add(key(row));}}
 const plan=remaining(done,blocked)[0],progress=()=>({completedPairs:done.size,completedComparisons:done.size*5,targetPairs:25,targetComparisons:125,blockedPairs:blocked.size,priorPilotPreserved:true,holdoutUsed:false,noPromotion:true,noTrading:true,paidCalls:0});
 if(!plan)return {status:done.size===25?'V5_TRAINING_CAMPAIGN_COMPLETE':'V5_TRAINING_CAMPAIGN_BLOCKED',...progress()};
 try{
 await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
 const target=historicalTargetFor(plan.symbol,plan.timeframe),src=await loadHistoricalPeriod(c,{symbol:plan.symbol,timeframe:plan.timeframe,...target});
 need(src.barCount===plan.bars&&src.sequenceSha256===plan.sourceSequenceSha256,'V5_SOURCE_SHA');
 const q=await c.query('SELECT report_gzip,raw_bytes,report_sha256 FROM cj_multiyear_replay_reports WHERE symbol=$1 AND timeframe=$2 AND period_start_ms=$3 AND period_end_ms=$4 AND engine_version=$5',[plan.symbol,plan.timeframe,target.startMs,target.endMs,'CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124']);
 need(q.rowCount===1,'V5_BASE_REPORT_MISSING');const row=q.rows[0],raw=gunzipSync(row.report_gzip,{maxOutputLength:16*1048576});
 need(raw.length===Number(row.raw_bytes)&&sha(raw)===plan.baselineReportSha256&&String(row.report_sha256).trim()===plan.baselineReportSha256,'V5_BASE_REPORT_SHA');
 const base=JSON.parse(raw),n=plan.trainingBars;
 need(n===Math.floor(src.barCount*.7)&&base.holdoutStartTime===src.candles[n].time,'V5_TRAINING_BOUNDARY');
 // Full sequence audited for integrity only; evaluator receives training slice only.
 const evaluation=evaluateTraining(src.candles.slice(0,n),base.priceStep,src.historyWindow.intervalMs,base.indicators,plan);
 await c.query('COMMIT');tx=false;
 const report=verifyReport({status:'V5_TRAINING_CASE_VERIFIED',plan,spec:SPEC,source:'Bitunix',trainingBars:n,holdoutStartTime:base.holdoutStartTime,priceStep:base.priceStep,...evaluation,independentValidation:false,noPromotion:true,noTrading:true,paidCalls:0},plan);
 const body=JSON.stringify(report),reportSha256=sha(body);need(Buffer.byteLength(body)<250000,'V5_REPORT_LIMIT');await size(Buffer.byteLength(body));
 await c.query('BEGIN');tx=true;
 const ins=await c.query('INSERT INTO cj_bitunix_v5_training_campaign(protocol,symbol,timeframe,report_sha,report) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING protocol',[PROTOCOL,plan.symbol,plan.timeframe,reportSha256,body]);need(ins.rowCount===1,'V5_INSERT_CONFLICT');
 const back=await c.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1 AND symbol=$2 AND timeframe=$3',[PROTOCOL,plan.symbol,plan.timeframe]);need(back.rowCount===1&&back.rows[0].sha===reportSha256&&back.rows[0].report===body,'V5_READBACK');
 await c.query('COMMIT');tx=false;done.add(key(plan));
 return {status:report.status,symbol:plan.symbol,timeframe:plan.timeframe,trainingBars:n,warmup:plan.warmup,reportSha256,originalParity:true,...progress(),comparisons:report.comparisons.map(x=>({channel:x.channel,baselinePrecision:x.baseline.metrics.precisionPct,candidatePrecision:x.candidate.metrics.precisionPct,baselineMatched:x.baseline.metrics.matched,candidateMatched:x.candidate.metrics.matched,baselineNetBps:x.baseline.simulations[1].meanNetBps,candidateNetBps:x.candidate.simulations[1].meanNetBps}))};
 }catch(e){
 if(tx)try{await c.query('ROLLBACK');tx=false;}catch{discard=true;throw Error('V5_ROLLBACK_FAILED');}
 const reason=/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'V5_CASE_FAILED';
 // Capacity/pressure problems are not failed research attempts.
 if(reason==='V5_STORAGE_GUARD')return {status:'V5_CAMPAIGN_STORAGE_PAUSED',...progress()};
 const attempts=(failures.get(key(plan))?.attempts??0)+1;
 await c.query('INSERT INTO cj_bitunix_v5_training_failures(protocol,symbol,timeframe,attempts,error) VALUES($1,$2,$3,$4,$5) ON CONFLICT(protocol,symbol,timeframe) DO UPDATE SET attempts=EXCLUDED.attempts,error=EXCLUDED.error,updated_at=now()',[PROTOCOL,plan.symbol,plan.timeframe,attempts,reason]);
 if(attempts===3)blocked.add(key(plan));
 return {status:attempts===3?'V5_TRAINING_CASE_BLOCKED':'V5_TRAINING_CASE_RETRY',symbol:plan.symbol,timeframe:plan.timeframe,attempts,reason,...progress()};
 }
 }finally{if(tx)try{await c.query('ROLLBACK')}catch{discard=true;}if(locked&&!discard)try{await c.query('SELECT pg_advisory_unlock(19428061,20261208)')}catch{discard=true;}c.release(discard);}
}

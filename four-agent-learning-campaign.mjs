import {createHash} from 'node:crypto';
import {plans,PROTOCOL as TRAINING,verifyReport} from './bitunix-v5-training-campaign.mjs';
import {PLAN as PILOT} from './bitunix-v5-training-pilot.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
import {study,PROTOCOL,CHANNELS} from './four-agent-historical-profiles.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)},key=x=>x.symbol+'|'+x.timeframe;
const step={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
export async function runFourAgentLearning(pool,{approved=false}={}){
 if(!approved)return {status:'FOUR_LEARNING_DISABLED'};
 if(process.memoryUsage().rss>=200*1048576)return {status:'FOUR_LEARNING_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261213) AS acquired')).rows[0].acquired;if(!locked)return {status:'FOUR_LEARNING_BUSY'};
  await db.query('CREATE TABLE IF NOT EXISTS cj_four_agent_historical_profiles (protocol text NOT NULL,pair text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,pair))');
  const done=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_four_agent_historical_profiles WHERE protocol=$1 ORDER BY pair',[PROTOCOL]);const completed=new Set();
  for(const r of done.rows){const plan=plans.find(p=>key(p)===r.pair);need(plan&&!completed.has(r.pair)&&sha(r.report)===r.sha,'FOUR_SAVED_HASH');const p=JSON.parse(r.report);need(p.protocol===PROTOCOL&&p.pair===r.pair&&p.trainingBars===plan.trainingBars&&p.holdoutUsed===false&&p.exploratoryOnly===true&&p.noPromotion===true&&Object.keys(CHANNELS).every(k=>p.counts[k]&&p.profiles[k]),'FOUR_SAVED_SCOPE');completed.add(r.pair);}
  const progress=()=>({completedPairs:completed.size,targetPairs:25,agents:Object.keys(CHANNELS),holdoutUsed:false,exploratoryOnly:true,noPromotion:true,noTrading:true,paidCalls:0});
  // BTC 4h pilot first, then smaller timeframes before memory-intensive 15m.
  const plan=[...plans].sort((a,b)=>Number(key(b)===key(PILOT))-Number(key(a)===key(PILOT))||b.timeframe.localeCompare(a.timeframe)||a.symbol.localeCompare(b.symbol)).find(x=>!completed.has(key(x)));
  if(!plan)return {status:'FOUR_LEARNING_COMPLETE',...progress()};
  const k=key(plan),isPilot=k===key(PILOT),bounds=historicalTargetFor(plan.symbol,plan.timeframe),endMs=bounds.startMs+plan.trainingBars*step[plan.timeframe];
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const rr=isPilot?await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PILOT.protocol]):await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1 AND symbol=$2 AND timeframe=$3',[TRAINING,plan.symbol,plan.timeframe]);
  need(rr.rowCount===1&&sha(rr.rows[0].report)===rr.rows[0].sha,'FOUR_TRAINING_RECEIPT');
  const old=JSON.parse(rr.rows[0].report);if(isPilot)need(rr.rows[0].sha==='b7eefd18104caa372bb329a0816f9f80f43c919250cd896de5fe62e111be7425','FOUR_PILOT_HASH');else verifyReport(old,plan);
  need(old.trainingBars===plan.trainingBars&&old.holdoutStartTime===endMs,'FOUR_BOUNDARY');
  const src=await loadHistoricalPeriod(db,{symbol:plan.symbol,timeframe:plan.timeframe,startMs:bounds.startMs,endMs});need(src.barCount===plan.trainingBars,'FOUR_BAR_COUNT');
  const result=study(src.candles,{priceStep:old.priceStep,intervalMs:step[plan.timeframe]},plan.timeframe,plan.warmup,old.comparisons);
  await db.query('COMMIT');tx=false;
  const report={...result,pair:k,sourceSequenceSha256:src.sequenceSha256,trainingReportSha256:rr.rows[0].sha,trainingEndExclusive:endMs,freshProspectiveAfterFreezeRequired:true};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<4*1048576,'FOUR_REPORT_SIZE');
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(size.rows[0].bytes),undefined,Buffer.byteLength(body)).warning)return {status:'FOUR_LEARNING_STORAGE_PAUSED',...progress()};
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_four_agent_historical_profiles(protocol,pair,report_sha,report) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING pair',[PROTOCOL,k,digest,body]);need(ins.rowCount===1,'FOUR_INSERT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_four_agent_historical_profiles WHERE protocol=$1 AND pair=$2',[PROTOCOL,k]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'FOUR_READBACK');
  await db.query('COMMIT');tx=false;completed.add(k);
  return {status:'FOUR_LEARNING_PAIR_VERIFIED',pair:k,reportSha256:digest,profileGroups:Object.fromEntries(Object.entries(result.profiles).map(([a,p])=>[a,Object.keys(p).length])),contrasts:Object.fromEntries(Object.entries(result.contrasts).map(([a,p])=>[a,p.length])),...progress()};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261213)')}catch{discard=true;}db.release(discard);}
}

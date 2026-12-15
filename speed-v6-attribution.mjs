/* Descriptive SPEED diagnostic from immutable training receipts only.
 * No replay, no parameter search, no holdout, no automatic promotion. */
import {createHash} from 'node:crypto';
import {plans} from './bitunix-v5-training-campaign.mjs';
import {MANIFEST_SHA,verifySaved} from './v6-seven-training-campaign.mjs';
import {PROTOCOL as V6,SPECS} from './v6-seven-prototypes.mjs';
import {PROTOCOL as REVIEW} from './v6-comparative-review.mjs';
import {verifyPinnedReview,REVIEW_SHA} from './momentum-v6-holdout.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const PROTOCOL='CJ_SPEED_V6_ATTRIBUTION_V1';
const need=(x,m)=>{if(!x)throw Error(m)},sha=x=>createHash('sha256').update(x).digest('hex'),key=x=>x.symbol+'|'+x.timeframe,finite=x=>typeof x==='number'&&Number.isFinite(x);
const costs=['zero','base','stress'],tfs=['15m','30m','1h','4h','1d'];
const policy={trainingOnly:true,holdoutUsed:false,noBacktestReplay:true,noTuning:true,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false,descriptiveOnly:true,notCausalAttribution:true};
const round=x=>Math.round(x*1e4)/1e4;
const stats=a=>{const v=a.filter(finite),s=[...v].sort((a,b)=>a-b),n=v.length;return {n,mean:n?round(v.reduce((a,b)=>a+b,0)/n):null,median:n?round((s[(n-1)>>1]+s[n>>1])/2):null,improved:v.filter(x=>x>1e-9).length,equal:v.filter(x=>Math.abs(x)<=1e-9).length,worsened:v.filter(x=>x< -1e-9).length};};
const delta=(a,b)=>finite(a)&&finite(b)?b-a:null;
function sim(x,cost){
 const s=x.simulations?.find(y=>y.cost===cost);
 need(s&&Number.isSafeInteger(s.trades)&&s.trades>=0&&Number.isSafeInteger(s.wins)&&s.wins>=0&&s.wins<=s.trades&&finite(s.markedReturnPct)&&finite(s.maxCloseDrawdownPct)&&finite(s.feesFractionOfInitial)&&finite(s.slippageFractionOfInitial)&&Number.isSafeInteger(s.reversals)&&Number.isSafeInteger(s.timeExits)&&s.reversals+s.timeExits===s.trades,'SPEED_SIM_SCOPE');
 for(const side of ['long','short']){const t=s.sides?.[side];need(t&&Number.isSafeInteger(t.trades)&&t.trades>=0&&Number.isSafeInteger(t.wins)&&t.wins>=0&&t.wins<=t.trades&&finite(t.netSum),'SPEED_SIM_SIDE');}
 need(s.sides.long.trades+s.sides.short.trades===s.trades&&s.sides.long.wins+s.sides.short.wins===s.wins,'SPEED_SIDE_ACCOUNTING');
 need(s.trades?finite(s.meanGrossBps)&&finite(s.meanNetBps)&&Math.abs((s.sides.long.netSum+s.sides.short.netSum)*10000/s.trades-s.meanNetBps)<1e-6:s.meanGrossBps===null&&s.meanNetBps===null,'SPEED_NET_ACCOUNTING');
 return s;
}
function compare(a,b,cost){
 const x=sim(a,cost),y=sim(b,cost);
 const side=s=>{const p=x.sides[s],q=y.sides[s];return {baselineTrades:p.trades,candidateTrades:q.trades,baselineNetBps:p.trades?p.netSum*10000/p.trades:null,candidateNetBps:q.trades?q.netSum*10000/q.trades:null,deltaNetBps:p.trades&&q.trades?(q.netSum/q.trades-p.netSum/p.trades)*10000:null,adequate:p.trades>=30&&q.trades>=30};};
 return {adequate:x.trades>=30&&y.trades>=30,baselineTrades:x.trades,candidateTrades:y.trades,netDelta:delta(x.meanNetBps,y.meanNetBps),grossDelta:delta(x.meanGrossBps,y.meanGrossBps),costReduction:x.trades&&y.trades?(x.meanGrossBps-x.meanNetBps)-(y.meanGrossBps-y.meanNetBps):null,returnDelta:y.markedReturnPct-x.markedReturnPct,drawdownReduction:x.maxCloseDrawdownPct-y.maxCloseDrawdownPct,reversalDelta:y.reversals-x.reversals,timeExitDelta:y.timeExits-x.timeExits,feeFractionDelta:y.feesFractionOfInitial-x.feesFractionOfInitial,slippageFractionDelta:y.slippageFractionOfInitial-x.slippageFractionOfInitial,long:side('long'),short:side('short')};
}
function aggregate(rows,cost){
 const a=rows.map(r=>r.costs[cost]),q=a.filter(x=>x.adequate);
 const side=s=>{const v=a.map(x=>x[s]),ok=v.filter(x=>x.adequate);return {adequatePairs:ok.length,netDelta:stats(ok.map(x=>x.deltaNetBps)),baselineTrades:v.reduce((n,x)=>n+x.baselineTrades,0),candidateTrades:v.reduce((n,x)=>n+x.candidateTrades,0)};};
 return {pairs:a.length,adequatePairs:q.length,netDelta:stats(q.map(x=>x.netDelta)),grossDelta:stats(q.map(x=>x.grossDelta)),costReduction:stats(q.map(x=>x.costReduction)),returnDelta:stats(q.map(x=>x.returnDelta)),drawdownReduction:stats(q.map(x=>x.drawdownReduction)),tradeDelta:q.reduce((n,x)=>n+x.candidateTrades-x.baselineTrades,0),reversalDelta:q.reduce((n,x)=>n+x.reversalDelta,0),timeExitDelta:q.reduce((n,x)=>n+x.timeExitDelta,0),long:side('long'),short:side('short')};
}
export function analyzeSpeed(rows,receipts){
 need(rows.length===25&&new Set(rows.map(x=>x.pair)).size===25,'SPEED_RECEIPTS_25');
 const parsed=plans.map(p=>{const r=rows.find(x=>x.pair===key(p));need(r&&receipts.some(x=>x.pair===r.pair&&x.sha===r.sha),'SPEED_RECEIPT_PIN');return {pair:r.pair,sha:r.sha,report:verifySaved(r,p)};}).sort((a,b)=>a.pair.localeCompare(b.pair));
 const candidates=SPECS.filter(s=>s.agent==='speed'&&s.side==='short').map(s=>{
  const pairs=parsed.map(p=>{const c=p.report.comparisons.find(x=>x.id===s.id);need(c&&[c.baseline.metrics.precisionPct,c.candidate.metrics.precisionPct,c.baseline.metrics.coveragePct,c.candidate.metrics.coveragePct].every(finite),'SPEED_METRIC_SCOPE');return {pair:p.pair,suppressed:c.counts.suppressed,precisionDelta:c.candidate.metrics.precisionPct-c.baseline.metrics.precisionPct,coverageDelta:c.candidate.metrics.coveragePct-c.baseline.metrics.coveragePct,missedDelta:c.candidate.metrics.missed-c.baseline.metrics.missed,costs:Object.fromEntries(costs.map(cost=>[cost,compare(c.baseline,c.candidate,cost)]))};});
  return {id:s.id,tag:s.tag,feature:s.feature,byCost:Object.fromEntries(costs.map(cost=>[cost,aggregate(pairs,cost)])),byTimeframe:tfs.map(tf=>({tf,base:aggregate(pairs.filter(p=>p.pair.endsWith('|'+tf)),'base'),stress:aggregate(pairs.filter(p=>p.pair.endsWith('|'+tf)),'stress')})),bySymbol:[...new Set(pairs.map(p=>p.pair.split('|')[0]))].map(symbol=>({symbol,base:aggregate(pairs.filter(p=>p.pair.startsWith(symbol+'|')),'base'),stress:aggregate(pairs.filter(p=>p.pair.startsWith(symbol+'|')),'stress')})),pairs};
 });
 need(candidates.length===2,'SPEED_CANDIDATE_SCOPE');
 return {protocol:PROTOCOL,reviewSha256:REVIEW_SHA,sourceSha256:sha(JSON.stringify(parsed.map(({pair,sha})=>({pair,sha})))),comparisons:50,candidates,...policy};
}
export async function saveSpeed(db,report){
 const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<1024*1024,'SPEED_REPORT_SIZE');
 await db.query('CREATE TABLE IF NOT EXISTS cj_speed_v6_attribution(protocol text PRIMARY KEY,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now())');
 const ins=await db.query('INSERT INTO cj_speed_v6_attribution(protocol,report_sha,report) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING protocol',[PROTOCOL,digest,body]);
 const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_speed_v6_attribution WHERE protocol=$1',[PROTOCOL]);
 need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'SPEED_REPORT_READBACK');
 return {digest,inserted:ins.rowCount===1};
}
export async function runSpeedAttribution(pool,{approved=false}={}){
 if(!approved)return {status:'SPEED_ATTRIBUTION_DISABLED'};
 if(process.memoryUsage().rss>=200*1048576)return {status:'SPEED_ATTRIBUTION_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261220) AS acquired')).rows[0].acquired;if(!locked)return {status:'SPEED_ATTRIBUTION_BUSY'};
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const q=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_comparative_review WHERE protocol=$1 AND report_sha=$2',[REVIEW,REVIEW_SHA]);need(q.rowCount===1,'SPEED_REVIEW_MISSING');
  const pinned=verifyPinnedReview(q.rows[0]);
  const rows=(await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_v6_training_reports WHERE protocol=$1 AND manifest_sha=$2 ORDER BY pair',[V6,MANIFEST_SHA])).rows;
  const report=analyzeSpeed(rows,pinned.receipts);need(report.sourceSha256===pinned.sourceSha256,'SPEED_SOURCE_HASH');
  await db.query('COMMIT');tx=false;
  const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  if(storageState(Number(cap.rows[0].bytes),undefined,2*Buffer.byteLength(JSON.stringify(report))).warning)return {status:'SPEED_ATTRIBUTION_STORAGE_PAUSED'};
  await db.query('BEGIN');tx=true;const saved=await saveSpeed(db,report);await db.query('COMMIT');tx=false;
  return {status:saved.inserted?'SPEED_ATTRIBUTION_VERIFIED':'SPEED_ATTRIBUTION_ALREADY_VERIFIED',reportSha256:saved.digest,comparisons:50,...policy,candidates:report.candidates.map(({pairs,...c})=>c)};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261220)')}catch{discard=true;}db.release(discard);}
}

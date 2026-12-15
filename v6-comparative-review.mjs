/* Read existing immutable V6 reports only; no backtest replay or holdout.
 * Equal-weight paired descriptive comparisons, not portfolio returns.
 * No automatic promotion, no trading or tuning. */
import {createHash} from 'node:crypto';
import {plans} from './bitunix-v5-training-campaign.mjs';
import {MANIFEST_SHA,verifySaved} from './v6-seven-training-campaign.mjs';
import {PROTOCOL as V6,SPECS} from './v6-seven-prototypes.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const PROTOCOL='CJ_V6_COMPARATIVE_REVIEW_V1';
const need=(x,m)=>{if(!x)throw Error(m)},sha=x=>createHash('sha256').update(x).digest('hex'),key=p=>p.symbol+'|'+p.timeframe,finite=x=>typeof x==='number'&&Number.isFinite(x);
const round=x=>Math.round(x*1e4)/1e4;
const stats=a=>{const n=a.length,s=[...a].sort((x,y)=>x-y);return {n,mean:n?round(a.reduce((t,x)=>t+x,0)/n):null,median:n?round((s[(n-1)>>1]+s[n>>1])/2):null,improved:a.filter(x=>x>1e-9).length,equal:a.filter(x=>Math.abs(x)<=1e-9).length,worsened:a.filter(x=>x< -1e-9).length};};
const policy={trainingOnly:true,holdoutUsed:false,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false,noBacktestReplay:true,equalWeightPairs:true,notPortfolioReturns:true};
const costs=['zero','base','stress'];
function sim(x,cost){
 const s=x.simulations?.find(t=>t.cost===cost);
 need(x.simulations?.length===3&&new Set(x.simulations.map(t=>t.cost)).size===3&&s&&Number.isSafeInteger(s.trades)&&s.trades>=0&&Number.isSafeInteger(s.wins)&&s.wins>=0&&s.wins<=s.trades&&finite(s.markedReturnPct)&&finite(s.maxCloseDrawdownPct)&&s.maxCloseDrawdownPct>=0&&s.maxCloseDrawdownPct<=100&&typeof s.insolvent==='boolean'&&(s.trades?finite(s.meanNetBps):s.meanNetBps===null)&&s.sampleStatus===(s.trades>=30?'MIN_SAMPLE_MET':'INSUFFICIENT_TRADES'),'REVIEW_SIMULATION_INVALID');
 return s;
}
function compare(pair,c){
 const b=c.baseline.metrics,v=c.candidate.metrics;
 need([b.precisionPct,v.precisionPct,b.coveragePct,v.coveragePct].every(finite)&&[b.missed,v.missed,c.counts.suppressed,c.counts.target].every(x=>Number.isSafeInteger(x)&&x>=0)&&c.counts.suppressed<=c.counts.target,'REVIEW_METRIC_INVALID');
 const sims=Object.fromEntries(costs.map(cost=>{
  const a=sim(c.baseline,cost),z=sim(c.candidate,cost);
  return [cost,{baseline:{trades:a.trades,meanNetBps:a.meanNetBps,markedReturnPct:a.markedReturnPct,maxCloseDrawdownPct:a.maxCloseDrawdownPct,insolvent:a.insolvent},candidate:{trades:z.trades,meanNetBps:z.meanNetBps,markedReturnPct:z.markedReturnPct,maxCloseDrawdownPct:z.maxCloseDrawdownPct,insolvent:z.insolvent},adequate:a.trades>=30&&z.trades>=30,deltaNetBps:finite(a.meanNetBps)&&finite(z.meanNetBps)?z.meanNetBps-a.meanNetBps:null,deltaReturnPct:z.markedReturnPct-a.markedReturnPct,drawdownReductionPct:a.maxCloseDrawdownPct-z.maxCloseDrawdownPct}];
 }));
 return {pair,precisionDelta:v.precisionPct-b.precisionPct,coverageDelta:v.coveragePct-b.coveragePct,missedDelta:v.missed-b.missed,suppressed:c.counts.suppressed,target:c.counts.target,sims};
}
function aggregate(rows,cost){
 const a=rows.map(r=>r.sims[cost]),q=a.filter(x=>x.adequate);
 return {pairs:a.length,adequatePairs:q.length,netBpsDelta:stats(q.map(x=>x.deltaNetBps)),returnPctDelta:stats(q.map(x=>x.deltaReturnPct)),drawdownReductionPct:stats(q.map(x=>x.drawdownReductionPct)),baselineNetBps:stats(q.map(x=>x.baseline.meanNetBps)),candidateNetBps:stats(q.map(x=>x.candidate.meanNetBps)),baselineTrades:a.reduce((n,x)=>n+x.baseline.trades,0),candidateTrades:a.reduce((n,x)=>n+x.candidate.trades,0),candidatePositiveNetPairs:q.filter(x=>x.candidate.meanNetBps>0).length,baselinePositiveNetPairs:q.filter(x=>x.baseline.meanNetBps>0).length,newInsolvencies:a.filter(x=>!x.baseline.insolvent&&x.candidate.insolvent).length,baselineInsolvencies:a.filter(x=>x.baseline.insolvent).length,candidateInsolvencies:a.filter(x=>x.candidate.insolvent).length};
}
export function review(rows){
 need(rows.length===25&&plans.length===25,'REVIEW_INCOMPLETE_25');
 const by=new Map(rows.map(r=>[r.pair,r]));need(by.size===25,'REVIEW_DUPLICATE_PAIR');
 const parsed=plans.map(p=>{const r=by.get(key(p));return {pair:key(p),sha:r?.sha,report:verifySaved(r,p)};}).sort((a,b)=>a.pair.localeCompare(b.pair));
 const receipts=parsed.map(({pair,sha})=>({pair,sha}));
 const candidates=SPECS.map((s,i)=>{
  const pairs=parsed.map(p=>compare(p.pair,p.report.comparisons[i]));
  const byCost=Object.fromEntries(costs.map(cost=>[cost,aggregate(pairs,cost)]));
  const byTimeframe=['15m','30m','1h','4h','1d'].map(tf=>{const a=pairs.filter(p=>p.pair.endsWith('|'+tf));return {tf,base:aggregate(a,'base'),stress:aggregate(a,'stress')};});
  const base=byCost.base,stress=byCost.stress,precision=stats(pairs.map(p=>p.precisionDelta)),coverage=stats(pairs.map(p=>p.coverageDelta));
  // Deliberately conservative exploratory screen, not promotion criterion.
  // Require coverage loss <=3 percentage points and paired majority gains
  // after both cost assumptions, no new insolvency, median drawdown not worse.
  const checks={coverage:coverage.mean>=-3,precision:precision.median>0,sample:base.adequatePairs>=15&&stress.adequatePairs>=15,netBase:base.netBpsDelta.median>0&&base.netBpsDelta.improved>base.adequatePairs/2,netStress:stress.netBpsDelta.median>0&&stress.netBpsDelta.improved>stress.adequatePairs/2,drawdown:base.drawdownReductionPct.median>=0&&stress.drawdownReductionPct.median>=0,insolvency:base.newInsolvencies===0&&stress.newInsolvencies===0};
  return {id:s.id,agent:s.agent,side:s.side,tag:s.tag,feature:s.feature,precision,coverage,missedDelta:pairs.reduce((n,p)=>n+p.missedDelta,0),suppressed:pairs.reduce((n,p)=>n+p.suppressed,0),target:pairs.reduce((n,p)=>n+p.target,0),byCost,byTimeframe,checks,disposition:Object.values(checks).every(Boolean)?'INDEPENDENT_VALIDATION_CANDIDATE':'RESEARCH_REVIEW_REQUIRED',pairs};
 });
 return {protocol:PROTOCOL,manifestSha256:MANIFEST_SHA,receipts,sourceSha256:sha(JSON.stringify(receipts)),comparisons:175,candidates,...policy,selectionRule:'Exploratory screen: median precision positive, mean coverage loss <=3pp, >=15 adequate pairs each base/stress, majority and median paired net bps gain both, median drawdown non-worsening both, zero new insolvencies. No parameter fit.'};
}
function summary(report,status,digest){return {status,reportSha256:digest,sourceSha256:report.sourceSha256,comparisons:175,...policy,candidates:report.candidates.map(c=>({id:c.id,agent:c.agent,side:c.side,tag:c.tag,precision:c.precision,coverage:c.coverage,missedDelta:c.missedDelta,base:c.byCost.base,stress:c.byCost.stress,zero:c.byCost.zero,checks:c.checks,disposition:c.disposition}))};}
export async function runComparativeReview(pool,{approved=false}={}){
 if(!approved)return {status:'V6_REVIEW_DISABLED'};
 if(process.memoryUsage().rss>=200*1048576)return {status:'V6_REVIEW_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261218) AS acquired')).rows[0].acquired;if(!locked)return {status:'V6_REVIEW_BUSY'};
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const q=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_v6_training_reports WHERE protocol=$1 AND manifest_sha=$2 ORDER BY pair',[V6,MANIFEST_SHA]);
  if(q.rowCount!==25){await db.query('COMMIT');tx=false;return {status:'V6_REVIEW_WAIT_25',pairs:q.rowCount};}
  const report=review(q.rows),body=JSON.stringify(report),digest=sha(body);
  need(Buffer.byteLength(body)<2*1048576,'V6_REVIEW_SIZE');
  await db.query('COMMIT');tx=false;
  const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  if(storageState(Number(cap.rows[0].bytes),undefined,2*Buffer.byteLength(body)).warning)return {status:'V6_REVIEW_STORAGE_PAUSED'};
  await db.query('BEGIN');tx=true;
  await db.query('CREATE TABLE IF NOT EXISTS cj_v6_comparative_review(protocol text NOT NULL,source_sha char(64) NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,source_sha))');
  const ins=await db.query('INSERT INTO cj_v6_comparative_review(protocol,source_sha,report_sha,report) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING source_sha',[PROTOCOL,report.sourceSha256,digest,body]);
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_comparative_review WHERE protocol=$1 AND source_sha=$2',[PROTOCOL,report.sourceSha256]);
  need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'V6_REVIEW_READBACK');
  await db.query('COMMIT');tx=false;
  return summary(report,ins.rowCount?'V6_REVIEW_VERIFIED':'V6_REVIEW_ALREADY_VERIFIED',digest);
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261218)')}catch{discard=true;}db.release(discard);}
}

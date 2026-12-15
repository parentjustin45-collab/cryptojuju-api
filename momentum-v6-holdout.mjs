/* Fixed Momentum long V6: historical holdout relative to V6 selection only.
 * Other older research may have seen these prices. This is NOT fresh prospective
 * validation. No tuning, no orders, no promotion, no production signal changes.
 * A separate future, after-freeze experiment is required before any promotion. */
import {createHash} from 'node:crypto';
import {plans,PROTOCOL as TRAINING,verifyReport} from './bitunix-v5-training-campaign.mjs';
import {PLAN as PILOT} from './bitunix-v5-training-pilot.mjs';
import {MANIFEST_SHA,verifySaved} from './v6-seven-training-campaign.mjs';
import {PROTOCOL as V6,SPECS,createFilter} from './v6-seven-prototypes.mjs';
import {PROTOCOL as REVIEW} from './v6-comparative-review.mjs';
import {createStreamingReplay} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-originals.mjs';
import {createExperimentalStream} from './vendor/cryptojuju-charts/backtest/agents/render/experimental-generation-v5.mjs';
import {signature} from './vector-technical-signatures.mjs';
import {describeWindow} from './technical-learning.mjs';
import {atr14,findPivots} from './vendor/cryptojuju-charts/backtest/agents/render/state-pivot-observer.mjs';
import {scoreFold} from './vendor/cryptojuju-charts/backtest/agents/render/historical-single-change-experiments.mjs';
import {createTradeStream} from './vendor/cryptojuju-charts/backtest/agents/render/streaming-frozen.mjs';
import {PROTOCOL as COSTS} from './vendor/cryptojuju-charts/backtest/agents/render/prospective-validation.mjs';
import {historicalTargetFor,loadHistoricalPeriod} from './vendor/cryptojuju-charts/backtest/agents/render/historical-period.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const PROTOCOL='CJ_MOMENTUM_V6_HISTORICAL_HOLDOUT_V1';
export const CANDIDATE='84eddc4dca289b3431e745e0d7d57256becba1261c7925e025693a86208e0206';
export const REVIEW_SHA='1d1a7cedfa4b68973a12b625c65358b0ffde0e4dbdc13302a9eec9f4261a0655';
const SOURCE_SHA='395067dd509d5a5968a5e99afa7cd9a4880fd56b5dfb6255b9ba3c87583b04ee';
const spec=SPECS.find(s=>s.id===CANDIDATE),need=(x,m)=>{if(!x)throw Error(m)},sha=x=>createHash('sha256').update(x).digest('hex'),key=p=>p.symbol+'|'+p.timeframe;
need(spec?.agent==='momfusion'&&spec.side==='long'&&spec.feature==='rangeAtr'&&spec.rule.window===32&&spec.rule.minSamples===16,'MOMENTUM_FROZEN_RULE');
const policy={holdoutUsed:true,unseenByV6Selection:true,independentOfAllPriorResearch:false,freshProspective:false,prospectiveRequired:true,noTuning:true,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false,flatAtBoundary:true};
const hashEvents=a=>sha(a.map(e=>JSON.stringify(e)+'\n').join(''));
export function replayMomentum(bars,config,tf){
 const x=createStreamingReplay({...config,includeState:true}),v=createExperimentalStream(config),f=createFilter(spec),ring=[],base=[],candidate=[];
 for(const b of bars){
  const state=x.consume(b),next=v.consume(b);ring.push(signature(b,state,next));if(ring.length>6)ring.shift();
  const features=ring.length===6?describeWindow(ring,tf,b.time):{};
  const events=next.events['momentum|v5'];base.push(...events);candidate.push(...f.consume(b.time,events,features));
 }
 x.finish();v.finish();const counts=f.finish();
 need(base.length-candidate.length===counts.suppressed,'MOMENTUM_REMOVAL_COUNT');
 let i=0;for(const e of base){if(JSON.stringify(e)===JSON.stringify(candidate[i]))i++;else need(e.side===spec.side&&e.tag===spec.tag,'MOMENTUM_UNRELATED_CHANGE');}
 need(i===candidate.length,'MOMENTUM_EVENT_ADDED_OR_RETIMED');
 return {base,candidate,counts};
}
export function evaluateMomentum(bars,config,tf,warmup){
 need(Number.isInteger(warmup)&&warmup>=150&&bars.length>warmup+30,'MOMENTUM_HOLDOUT_LENGTH');
 const all=replayMomentum(bars,config,tf);
 for(const cut of [Math.floor(bars.length/3),Math.floor(bars.length*2/3)]){
  const a=replayMomentum(bars.slice(0,cut),config,tf),end=bars[cut-1].time;
  for(const k of ['base','candidate'])need(hashEvents(a[k])===hashEvents(all[k].filter(e=>e.time<=end)),'MOMENTUM_PREFIX_PARITY');
 }
 const atr=atr14(bars),idx=new Map(bars.map((b,i)=>[b.time,i])),end=bars.length,pivots=findPivots(bars,atr,warmup,end);
 function study(signals){
  const bySide=scoreFold(bars,atr,idx,pivots,{signals},warmup,end),sum=k=>Object.values(bySide).reduce((n,x)=>n+x[k],0);
  const eligible=sum('eligible'),matched=sum('early')+sum('on')+sum('late'),p=sum('pivots');
  const perBar=new Map();for(const e of signals){const a=perBar.get(e.time)??[];a.push(e);perBar.set(e.time,a);}
  const simulations=COSTS.costs.map(cost=>{const sim=createTradeStream({startIndex:warmup,cost});for(const b of bars)sim.consume(b,perBar.get(b.time)??[]);return sim.finish();});
  return {eventSha256:hashEvents(signals),metrics:{events:sum('events'),eligible,matched,pivots:p,precisionPct:eligible?100*matched/eligible:null,coveragePct:p?100*matched/p:null,early:sum('early'),on:sum('on'),late:sum('late'),redundant:sum('redundant'),missed:sum('missed'),bySide},simulations};
 }
 return {baseline:study(all.base),candidate:study(all.candidate),counts:all.counts,prefixChecks:2,contextBars:warmup,holdoutBars:bars.length-warmup,...policy};
}
export function verifyPinnedReview(row){
 need(row?.sha===REVIEW_SHA&&sha(row.report)===REVIEW_SHA,'MOMENTUM_REVIEW_HASH');
 const r=JSON.parse(row.report),selected=r.candidates?.filter(c=>c.disposition==='INDEPENDENT_VALIDATION_CANDIDATE');
 need(r.protocol===REVIEW&&r.sourceSha256===SOURCE_SHA&&r.manifestSha256===MANIFEST_SHA&&r.comparisons===175&&r.holdoutUsed===false&&r.noPromotion===true&&selected?.length===1&&selected[0].id===CANDIDATE&&Object.values(selected[0].checks).every(Boolean),'MOMENTUM_REVIEW_SCOPE');
 return r;
}
const digestOf=(symbol,tf,b)=>sha(JSON.stringify([symbol,tf,b.time,b.open,b.high,b.low,b.close,b.volume]));
export async function saveHoldout(db,report){
 const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<512*1024,'MOMENTUM_REPORT_SIZE');
 const ins=await db.query('INSERT INTO cj_momentum_v6_holdout(protocol,pair,report_sha,report) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING pair',[PROTOCOL,report.pair,digest,body]);
 const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_momentum_v6_holdout WHERE protocol=$1 AND pair=$2',[PROTOCOL,report.pair]);
 need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'MOMENTUM_HOLDOUT_READBACK');
 return {digest,inserted:ins.rowCount===1};
}
export async function runMomentumHoldout(pool,{approved=false}={}){
 if(!approved)return {status:'MOMENTUM_HOLDOUT_DISABLED'};
 if(process.memoryUsage().rss>=200*1048576)return {status:'MOMENTUM_HOLDOUT_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261219) AS acquired')).rows[0].acquired;if(!locked)return {status:'MOMENTUM_HOLDOUT_BUSY'};
  const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  if(storageState(Number(cap.rows[0].bytes),undefined,1048576).warning)return {status:'MOMENTUM_HOLDOUT_STORAGE_PAUSED'};
  await db.query('CREATE TABLE IF NOT EXISTS cj_momentum_v6_holdout(protocol text NOT NULL,pair text NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,pair))');
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const review=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_comparative_review WHERE protocol=$1 AND source_sha=$2 AND report_sha=$3',[REVIEW,SOURCE_SHA,REVIEW_SHA]);need(review.rowCount===1,'MOMENTUM_REVIEW_MISSING');const pinned=verifyPinnedReview(review.rows[0]);
  const done=new Set();
  for(const row of (await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_momentum_v6_holdout WHERE protocol=$1',[PROTOCOL])).rows){
   const p=JSON.parse(row.report),plan=plans.find(x=>key(x)===row.pair);
   need(plan&&!done.has(row.pair)&&sha(row.report)===row.sha&&p.protocol===PROTOCOL&&p.pair===row.pair&&p.candidateId===CANDIDATE&&p.reviewSha256===REVIEW_SHA&&p.sourceSequenceSha256===plan.sourceSequenceSha256&&p.holdoutBars===plan.bars-plan.trainingBars&&p.prefixChecks===2&&p.noPromotion===true&&p.freshProspective===false,'MOMENTUM_SAVED_SCOPE');done.add(row.pair);
  }
  const order={'4h':0,'1d':1,'1h':2,'30m':3,'15m':4};
  const plan=[...plans].sort((a,b)=>Number(key(b)===key(PILOT))-Number(key(a)===key(PILOT))||order[a.timeframe]-order[b.timeframe]||a.symbol.localeCompare(b.symbol)).find(p=>!done.has(key(p)));
  if(!plan){await db.query('COMMIT');tx=false;return {status:'MOMENTUM_HOLDOUT_COMPLETE',completedPairs:done.size,targetPairs:25,...policy};}
  const pair=key(plan);
  const q=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_training_reports WHERE protocol=$1 AND manifest_sha=$2 AND pair=$3',[V6,MANIFEST_SHA,pair]);
  need(q.rowCount===1&&pinned.receipts.some(r=>r.pair===pair&&r.sha===q.rows[0].sha),'MOMENTUM_TRAINING_RECEIPT');
  const v6=verifySaved(q.rows[0],plan);
  const isPilot=pair===key(PILOT),old=isPilot?await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_pilot WHERE protocol=$1',[PILOT.protocol]):await db.query('SELECT trim(report_sha) AS sha,report FROM cj_bitunix_v5_training_campaign WHERE protocol=$1 AND symbol=$2 AND timeframe=$3',[TRAINING,plan.symbol,plan.timeframe]);
  need(old.rowCount===1&&sha(old.rows[0].report)===old.rows[0].sha&&old.rows[0].sha===v6.v5ReportSha256,'MOMENTUM_V5_RECEIPT');
  const v5=JSON.parse(old.rows[0].report);if(isPilot)need(v5.status==='V5_TRAINING_PILOT_VERIFIED','MOMENTUM_PILOT_SCOPE');else verifyReport(v5,plan);
  const target=historicalTargetFor(plan.symbol,plan.timeframe);
  const src=await loadHistoricalPeriod(db,{symbol:plan.symbol,timeframe:plan.timeframe,...target});
  need(src.barCount===plan.bars&&src.sequenceSha256===plan.sourceSequenceSha256,'MOMENTUM_FULL_SOURCE_HASH');
  const n=plan.trainingBars,step=src.historyWindow.intervalMs,warmup=plan.warmup,holdoutStart=target.startMs+n*step;
  need(v6.trainingEndExclusive===holdoutStart&&v5.holdoutStartTime===holdoutStart&&src.candles[n].time===holdoutStart&&Number.isFinite(v5.priceStep)&&v5.priceStep>0,'MOMENTUM_HOLDOUT_BOUNDARY');
  const h=createHash('sha256');for(let i=0;i<n;i++)h.update(digestOf(plan.symbol,plan.timeframe,src.candles[i])+'\n');need(h.digest('hex')===v6.sourceSequenceSha256,'MOMENTUM_TRAINING_PREFIX_HASH');
  const bars=src.candles.slice(n-warmup);
  const result=evaluateMomentum(bars,{priceStep:v5.priceStep,intervalMs:step},plan.timeframe,warmup);
  const report={protocol:PROTOCOL,pair,candidateId:CANDIDATE,reviewSha256:REVIEW_SHA,v6ReportSha256:q.rows[0].sha,sourceSequenceSha256:src.sequenceSha256,contextStart:bars[0].time,holdoutStart,holdoutEndExclusive:target.endMs,priceStep:v5.priceStep,...result};
  await db.query('COMMIT');tx=false;
  await db.query('BEGIN');tx=true;
  const saved=await saveHoldout(db,report);
  await db.query('COMMIT');tx=false;done.add(pair);
  return {status:'MOMENTUM_HOLDOUT_PAIR_VERIFIED',pair,completedPairs:done.size,targetPairs:25,reportSha256:saved.digest,holdoutBars:result.holdoutBars,holdoutStart,holdoutEndExclusive:target.endMs,baseline:result.baseline,candidate:result.candidate,...policy};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261219)')}catch{discard=true;}db.release(discard);}
}

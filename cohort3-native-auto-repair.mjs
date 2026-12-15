/* Bounded native-only recovery for frozen Bitunix cohort 3.
 * Same canonical ingest and receipt gate as collector. No reconstruction,
 * no bypass of quality, no changes to verified rows or blocked windows.
 * Retry priority, expired lease only, max five attempts including collector.
 */
import {randomUUID} from 'node:crypto';
import {COHORT3_VERSION,cohort3Windows,cohort3Allowed} from './vendor/cryptojuju-charts/backtest/agents/render/bitunix-cohort3-plan.mjs';
import {fetchHourlyVerifiedWindow} from './vendor/cryptojuju-charts/backtest/agents/hourly-bitunix-recovery.mjs';
import {fetchBitunixDataPilot} from './vendor/cryptojuju-charts/backtest/agents/bitunix-data-pilot.mjs';
import {compareBitunixReadbacks} from './vendor/cryptojuju-charts/backtest/agents/bitunix-readback-consistency.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
import {validateHistoricalSource,ingestVerifiedHistoricalSource} from './vendor/cryptojuju-charts/backtest/agents/render/historical-library.mjs';
import {readStoredWindow} from './vendor/cryptojuju-charts/backtest/agents/render/older-history-worker.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const PROTOCOL='CJ_COHORT3_NATIVE_AUTO_REPAIR_V1';
export const ERROR='EXPANSION_SOURCE_ONE_OR_BOTH_SNAPSHOTS_NOT_VERIFIED';
export const LINK_TARGET='ba43f1adaad86305c45a7f7d76b3e44550d9c690e8e2e1f95fb2ad29c6daa6db';
export const LINK_ERROR='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED';
export const TARGET='780189f04f3c1b748aba30e8663b68456a426346f341d180b0c5baff7bc0e133';
export const LTC_TARGET='c41f08861bc4be3ab5412174a413ab68914bb2f985c315aa40f102162d02b0e4';
const excluded=['378e78c686a8f7c7b8dc7454fb05ce78010310025ec5799ec74de4f858b8e249','fd3e5a5005cd6acf25ecabaeda55d57561f873dd5b5cac26bfeea649fb883d23','4e52a7b0685d1053c7f975ce5a95f0e1dc0e42be468ae69406bd16a604be50f3','22bbd4d3c9a83a0d9f12f73881370ffc6f4aa80d3c8e37b5186f141bd011d29e','2b18b7e4e1b6afd1c0223c066540e7f0449e61667032a9ba35a860f21f2bdc23'];
const jobs=new Map(cohort3Windows().map(j=>[j.id,j])),need=(x,m)=>{if(!x)throw Error(m)};
const target=jobs.get(TARGET);need(target?.symbol==='DOTUSDT'&&target.timeframe==='15m'&&target.startMs===1758285900000&&target.endMs===1758717900000&&target.bars===480,'AUTO_REPAIR_TARGET_SCOPE');
const link=jobs.get(LINK_TARGET);need(link?.symbol==='LINKUSDT'&&link.timeframe==='15m'&&link.startMs===1728045900000&&link.endMs===1728477900000&&link.bars===480,'LINK_REPAIR_TARGET_SCOPE');
const ltc=jobs.get(LTC_TARGET);need(ltc?.symbol==='LTCUSDT'&&ltc.timeframe==='15m'&&ltc.startMs===1731069900000&&ltc.endMs===1731501900000&&ltc.bars===480,'LTC_PREFIX_TARGET_SCOPE');
const policy={protocol:PROTOCOL,nativeOnly:true,noTrading:true,noPromotion:true,paidCalls:0};
export function exactPlan(row){
 const j=jobs.get(row?.id);
 need(j&&!excluded.includes(j.id)&&row.protocol===COHORT3_VERSION&&row.symbol===j.symbol&&row.timeframe===j.timeframe&&Number(row.start_ms)===j.startMs&&Number(row.end_ms)===j.endMs&&Number(row.bars)===j.bars&&cohort3Allowed(j.symbol,j.timeframe,j.startMs,j.endMs,3),'AUTO_REPAIR_QUEUE_SCOPE');
 return j;
}
export function verifyNative(j,a,b){
 const repeat=compareBitunixReadbacks(a,b),reverse=compareBitunixReadbacks(b,a);
 const v=validateHistoricalSource(a,repeat,{expansionOnly:true,cohort3Only:true}),v2=validateHistoricalSource(b,reverse,{expansionOnly:true,cohort3Only:true});
 need([v,v2].every(p=>p.symbol===j.symbol&&p.timeframe===j.timeframe&&p.startMs===j.startMs&&p.endMs===j.endMs&&p.rows.length===j.bars)&&Number.isInteger(a.provenance.anchorBars)&&a.provenance.anchorBars>=3&&a.provenance.anchorBars<=(j.timeframe==='15m'?12:3)&&b.provenance.anchorBars===a.provenance.anchorBars&&cohort3Allowed(j.symbol,j.timeframe,j.startMs,j.endMs,a.provenance.anchorBars)&&repeat.checkedRaw===j.bars+a.provenance.anchorBars&&reverse.checkedRaw===j.bars+a.provenance.anchorBars&&v.derivedSha===v2.derivedSha&&repeat.overlapRawSha256First===repeat.overlapRawSha256Second,'AUTO_REPAIR_SOURCE_PROOF');
 return {v,repeat};
}
// Exact LTC case: the observed open-only chain spans three reference bars
// and the first two target bars. Extend genuine prior context, never modify
// target extent or waive native double-read, continuity or receipt checks.
export async function readLtcPrefix(j,o,fetchWindow){
 need(j.id===LTC_TARGET,'LTC_PREFIX_SCOPE');
 const read=anchorBars=>{
  need(cohort3Allowed(j.symbol,j.timeframe,j.startMs,j.endMs,anchorBars),'LTC_ANCHOR_SCOPE');
  return fetchWindow({...o,anchorBars,pageBars:150,nowMs:Date.now()});
 };
 const original=await read(3);
 if(original.status==='DATA_READY_FOR_RESEARCH_ONLY'){
   const b=await fetchWindow({...o,pageBars:100,anchorBars:3,nowMs:Date.now()});
   return {a:original,b,anchorProof:{attempts:[],second:b}};
 }
 const q=original.quality,issues=original.normalizationIssues;
 need(original.reason==='OHLC_PROVENANCE_OR_CONTINUITY_FAILED'&&q?.rawCount===483&&q.rawMissing===0&&q.rawDuplicates===0&&q.rawOutOfRange===0&&q.unresolved===5&&issues?.length===5&&!original.requests?.some(x=>x.error),'LTC_PREFIX_DIAGNOSTIC_CHANGED');
 need(issues.every((x,i)=>{
  const r=x.raw;
  return x.time===j.startMs-2700000+i*900000&&x.reason==='UNCONFIRMED_OPEN_ENVELOPE'&&r&&['open','high','low','close'].every(k=>Number.isFinite(r[k])&&r[k]>0)&&r.high>=r.low&&((r.high<r.open&&r.high>=r.close&&r.low<=r.close)||(r.low>r.open&&r.low<=r.close&&r.high>=r.close))&&(i===0?x.previousClose===null:Number.isFinite(x.previousClose)&&Math.abs(r.open-x.previousClose)<=0.000001);
 }),'LTC_PREFIX_NOT_OPEN_ONLY');
 const attempts=[{anchorBars:3,first:original}];
 for(const anchorBars of [6,8,12]){
  const a=await read(anchorBars),map=new Map((a.rawRows??[]).map(x=>[x.time,JSON.stringify(x)]));
  need(original.rawRows.every(x=>map.get(x.time)===JSON.stringify(x)),'LTC_PREFIX_RAW_OVERLAP_CHANGED');
  if(a.status==='DATA_READY_FOR_RESEARCH_ONLY'){
    const b=await fetchWindow({...o,pageBars:100,anchorBars,nowMs:Date.now()});
    return {a,b,anchorProof:{attempts,second:b}};
  }
  // An unsuccessful extension may not admit unrelated issues or missing bars.
  need(a.reason==='OHLC_PROVENANCE_OR_CONTINUITY_FAILED'&&a.quality?.rawCount===j.bars+anchorBars&&a.quality.rawMissing===0&&a.quality.rawDuplicates===0&&a.quality.rawOutOfRange===0&&a.normalizationIssues?.every(x=>x.time<=j.startMs+900000&&x.reason==='UNCONFIRMED_OPEN_ENVELOPE'),'LTC_PREFIX_EXTENSION_UNSAFE');
  attempts.push({anchorBars,first:a});
 }
 throw Error('LTC_PREFIX_EXTENSION_UNRESOLVED');
}
export async function runNativeAutoRepair(db,{approved=false,fetchWindow=fetchBitunixDataPilot}={}){
 if(!approved)return {...policy,status:'AUTO_REPAIR_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {...policy,status:'AUTO_REPAIR_MEMORY_PAUSED'};
 const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(size.rows[0]?.bytes),undefined,2000000).warning)return {...policy,status:'AUTO_REPAIR_STORAGE_PAUSED'};
 const q=await db.query("SELECT trim(id) AS id,protocol,symbol,timeframe,start_ms,end_ms,bars,status,attempts,error FROM cj_l6_expansion_windows WHERE protocol=$1 AND status='RETRY' AND (error=$2 OR (timeframe='15m' AND error=$4)) AND attempts>=1 AND attempts<5 AND lease_token IS NULL AND lease_until<=now() AND NOT(id=ANY($3::char(64)[])) ORDER BY lease_until,id LIMIT 1",[COHORT3_VERSION,ERROR,excluded,LINK_ERROR]);
 if(!q.rowCount)return {...policy,status:'AUTO_REPAIR_NO_DUE_WINDOW'};
 const row=q.rows[0],j=exactPlan(row),token=randomUUID(),base={...policy,windowId:j.id,symbol:j.symbol,timeframe:j.timeframe,bars:j.bars,startMs:j.startMs,endMs:j.endMs};
 const key='cohort3-bitunix|'+j.symbol+'|'+j.timeframe+'|'+j.startMs;
 const lease=await db.query("UPDATE cj_l6_expansion_windows SET status='RUNNING',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '15 minutes',updated_at=now() WHERE id=$1 AND protocol=$3 AND symbol=$4 AND timeframe=$5 AND start_ms=$6 AND end_ms=$7 AND bars=$8 AND status='RETRY' AND attempts=$9 AND lease_token IS NULL AND lease_until<=now() AND error=$10 RETURNING attempts",[j.id,token,COHORT3_VERSION,j.symbol,j.timeframe,j.startMs,j.endMs,j.bars,Number(row.attempts),row.error]);
 if(!lease.rowCount)return {...base,status:'AUTO_REPAIR_LEASE_NOT_ACQUIRED'};
 const attempts=Number(lease.rows[0].attempts);
 try{
  const existing=await readStoredWindow(db,j,key);
  let rawSha=existing,insertedBars=0,derivedSha=null,normalizations=null,anchorBars=null;
  if(!existing){
   const fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})});
   const o={symbol:j.symbol,timeframe:j.timeframe,closedBars:j.bars,historicalEndExclusiveMs:j.endMs,anchorBars:3,retries:1,expansionOnly:true,olderExpansionOnly:false,cohort3Only:true,fetchPage};
   let a,b,anchorProof=null;
   if(j.id===LTC_TARGET&&row.error===LINK_ERROR){
     ({a,b,anchorProof}=await readLtcPrefix(j,o,fetchWindow));
   }else if(j.timeframe==='15m'&&row.error===LINK_ERROR){
     const z=await fetchHourlyVerifiedWindow({...o,pageBars:150,nowMs:Date.now()},{allowAnchorChain:true,fetchWindow:async opts=>{
       need(cohort3Allowed(j.symbol,j.timeframe,j.startMs,j.endMs,opts.anchorBars),'AUTO_ANCHOR_SCOPE');
       return fetchWindow(opts);
     }});
     need(z.readback.status==='STABLE_TWO_READS','AUTO_ANCHOR_EXTENSION_UNRESOLVED');
     a=z.first;b=await fetchWindow({...o,anchorBars:z.anchorBars,pageBars:100,nowMs:Date.now()});
     anchorProof={attempts:z.attempts,second:z.second};
   }else{a=await fetchWindow({...o,pageBars:150,nowMs:Date.now()});b=await fetchWindow({...o,pageBars:100,nowMs:Date.now()});}
   const {v,repeat}=verifyNative(j,a,b);rawSha=v.rawSha;derivedSha=v.derivedSha;normalizations=a.corrections.length;anchorBars=a.provenance.anchorBars;
   const saved=await ingestVerifiedHistoricalSource(db,{first:a,repeat:{...repeat,secondSnapshot:b,anchorProof},sourceKey:key,archiveEvidence:true,expansionOnly:true,cohort3Only:true});
   insertedBars=saved.insertedBars;
  }
  need(await readStoredWindow(db,j,key)===rawSha,'AUTO_REPAIR_READBACK');
  const done=await db.query("UPDATE cj_l6_expansion_windows SET status='VERIFIED',source_sha256=$3,inserted_bars=$4,lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 AND status='RUNNING' RETURNING id",[j.id,token,rawSha,insertedBars]);
  need(done.rowCount===1,'AUTO_REPAIR_LEASE_LOST');
  return {...base,status:'AUTO_REPAIR_CANONICAL_VERIFIED',attempts,checkedBars:j.bars,insertedBars,rawSha,derivedSha,normalizations,anchorBars,existingReceiptReused:!!existing};
 }catch(e){
  const code=/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'AUTO_REPAIR_VALIDATION_FAILED';
  // Preserve safety, count failed attempts, follow original exponential backoff.
  const conflict=/CONFLICT|READBACK|RECEIPT|SOURCE_KEY/.test(code);
  const r=await db.query("UPDATE cj_l6_expansion_windows SET status=CASE WHEN attempts>=5 OR $4::boolean THEN 'BLOCKED' ELSE 'RETRY' END,error=$3,lease_token=NULL,lease_until=now()+interval '1 hour'*power(2,LEAST(attempts-1,4)),updated_at=now() WHERE id=$1 AND lease_token=$2 RETURNING status",[j.id,token,conflict?'HISTORICAL_OHLC_CONFLICT_OR_READBACK_MISSING':row.error,conflict]);
  return {...base,status:'AUTO_REPAIR_UNRESOLVED',attempts,queueStatus:r.rows[0]?.status??'LEASE_LOST',code};
 }
}

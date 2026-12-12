/* Exact DOT 15m window; native double-read proof CI 48974720345. */
import {randomUUID} from 'node:crypto';
import {cohort3Windows,COHORT3_VERSION,cohort3Allowed} from './vendor/cryptojuju-charts/backtest/agents/render/bitunix-cohort3-plan.mjs';
import {fetchBitunixDataPilot} from './vendor/cryptojuju-charts/backtest/agents/bitunix-data-pilot.mjs';
import {compareBitunixReadbacks} from './vendor/cryptojuju-charts/backtest/agents/bitunix-readback-consistency.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
import {validateHistoricalSource,ingestVerifiedHistoricalSource} from './vendor/cryptojuju-charts/backtest/agents/render/historical-library.mjs';
import {readStoredWindow} from './vendor/cryptojuju-charts/backtest/agents/render/older-history-worker.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const ID='2b18b7e4e1b6afd1c0223c066540e7f0449e61667032a9ba35a860f21f2bdc23';
export const RAW='eb1f47f9014ac09851546b7f3196197a60e16b738797e7d4d6e147a32e2abb54';
export const DERIVED='3107922abc92ed6000b72314659c8037b72e9ac92ea722a702adf53242097c24';
const need=(x,m)=>{if(!x)throw Error(m)};
const j=cohort3Windows().find(x=>x.id===ID);
need(j?.symbol==='DOTUSDT'&&j.timeframe==='15m'&&j.startMs===1726317900000&&j.endMs===1726749900000&&j.bars===480,'DOT15_FROZEN_SCOPE');
const key='cohort3-bitunix|'+j.symbol+'|'+j.timeframe+'|'+j.startMs;
export function exactQueue(row){
 return row?.protocol===COHORT3_VERSION&&row.symbol===j.symbol&&row.timeframe===j.timeframe&&Number(row.start_ms)===j.startMs&&Number(row.end_ms)===j.endMs&&Number(row.bars)===480;
}
export function verifyProof(a,b){
 const repeat=compareBitunixReadbacks(a,b),v=validateHistoricalSource(a,repeat,{expansionOnly:true,cohort3Only:true});
 need(v.symbol===j.symbol&&v.timeframe===j.timeframe&&v.startMs===j.startMs&&v.endMs===j.endMs&&v.rows.length===480&&a.provenance.anchorBars===3&&b.provenance.anchorBars===3&&cohort3Allowed(j.symbol,j.timeframe,j.startMs,j.endMs,3)&&v.rawSha===RAW&&v.derivedSha===DERIVED&&b.provenance.rawSha256==='a9ddba671dfa051b5062bc07a0fb9822e2326a53cc4c1ffcb714896c5e138dd5'&&b.provenance.derivedSha256===DERIVED&&repeat.checkedRaw===483&&repeat.overlapRawSha256First==='c838610ff31491d4b82d47ecc2c9321e1acd5f1abb85ba39dfbd7af1a7ca5eac'&&repeat.overlapRawSha256Second===repeat.overlapRawSha256First,'DOT15_PROOF_CHANGED');
 return {repeat,v};
}
export async function runDot15Repair(db,{fetchWindow=fetchBitunixDataPilot}={}){
 const base={windowId:ID,symbol:j.symbol,timeframe:j.timeframe,bars:j.bars,noTrading:true,noPromotion:true,paidCalls:0};
 const q=await db.query('SELECT protocol,symbol,timeframe,start_ms,end_ms,bars,status,error,attempts,lease_token,lease_until FROM cj_l6_expansion_windows WHERE id=$1',[ID]);
 if(!q.rowCount)return {...base,status:'DOT15_NOT_PRESENT'};
 const row=q.rows[0];need(exactQueue(row),'DOT15_QUEUE_SCOPE');
 if(row.status==='VERIFIED'){
   need(await readStoredWindow(db,j,key),'DOT15_VERIFIED_WITHOUT_RECEIPT');
   return {...base,status:'DOT15_ALREADY_VERIFIED'};
 }
 if(row.status!=='RETRY'||row.lease_token!=null||Number(row.attempts)>=5||!['EXPANSION_SOURCE_ONE_OR_BOTH_SNAPSHOTS_NOT_VERIFIED'].includes(row.error))return {...base,status:'DOT15_NOT_ELIGIBLE',queueStatus:row.status};
 if(process.memoryUsage().rss>240*1048576)return {...base,status:'DOT15_PAUSED_MEMORY'};
 const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(size.rows[0]?.bytes)).warning)return {...base,status:'DOT15_PAUSED_STORAGE'};
 const fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})});
 const options={symbol:j.symbol,timeframe:j.timeframe,closedBars:480,nowMs:Date.now(),historicalEndExclusiveMs:j.endMs,anchorBars:3,pageBars:150,retries:1,expansionOnly:true,olderExpansionOnly:false,cohort3Only:true,fetchPage};
 // Verify both reads before taking a lease. No state changed if source proof changes.
 const a=await fetchWindow(options),b=await fetchWindow({...options,pageBars:100,nowMs:Date.now()});
 const {repeat}=verifyProof(a,b);
 const token=randomUUID();
 const lease=await db.query("UPDATE cj_l6_expansion_windows SET status='RUNNING',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '15 minutes',updated_at=now() WHERE id=$1 AND protocol=$3 AND symbol='DOTUSDT' AND timeframe='15m' AND start_ms=$4 AND end_ms=$5 AND bars=480 AND status='RETRY' AND attempts=$6 AND lease_token IS NULL AND error=$7 RETURNING id",[ID,token,COHORT3_VERSION,j.startMs,j.endMs,Number(row.attempts),row.error]);
 if(!lease.rowCount)return {...base,status:'DOT15_LEASE_NOT_ACQUIRED'};
 try{
   const saved=await ingestVerifiedHistoricalSource(db,{first:a,repeat,sourceKey:key,archiveEvidence:true,expansionOnly:true,cohort3Only:true});
   need(await readStoredWindow(db,j,key)===RAW,'DOT15_READBACK');
   const done=await db.query("UPDATE cj_l6_expansion_windows SET status='VERIFIED',source_sha256=$3,inserted_bars=$4,lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 RETURNING id",[ID,token,RAW,saved.insertedBars]);
   need(done.rowCount===1,'DOT15_LEASE_LOST');
   return {...base,status:'DOT15_CANONICAL_VERIFIED',anchorBars:3,rawSha:RAW,derivedSha:DERIVED,insertedBars:saved.insertedBars,checkedBars:480};
 }catch(e){
   // Restore original error and attempt count only for our exact still-held lease.
   await db.query("UPDATE cj_l6_expansion_windows SET status='RETRY',attempts=$3,lease_token=NULL,lease_until=$4,error=$5,updated_at=now() WHERE id=$1 AND lease_token=$2",[ID,token,Number(row.attempts),row.lease_until,row.error]);
   throw e;
 }
}

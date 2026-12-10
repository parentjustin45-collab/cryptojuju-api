/* Exact ATOM listing-edge repair approved 2026-12-10. No generic retry reset.
 * Native source, 2 valid post-listing anchors; 480 target bars unchanged.
 * CI source proof 48640388939. All existing ingestion/readback gates retained. */
import {randomUUID} from 'node:crypto';
import {cohort3Windows,COHORT3_VERSION,cohort3Allowed} from './vendor/cryptojuju-charts/backtest/agents/render/bitunix-cohort3-plan.mjs';
import {fetchBitunixDataPilot} from './vendor/cryptojuju-charts/backtest/agents/bitunix-data-pilot.mjs';
import {compareBitunixReadbacks} from './vendor/cryptojuju-charts/backtest/agents/bitunix-readback-consistency.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
import {validateHistoricalSource,ingestVerifiedHistoricalSource} from './vendor/cryptojuju-charts/backtest/agents/render/historical-library.mjs';
import {readStoredWindow} from './vendor/cryptojuju-charts/backtest/agents/render/older-history-worker.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const ID='378e78c686a8f7c7b8dc7454fb05ce78010310025ec5799ec74de4f858b8e249';
export const RAW='b2ebe3aa9f7f15c83683105d9f73bb1bc91f03d3287ec4d9a30cbc747e1c61e2';
export const DERIVED='9e97695d081ebb60a1c6c002d7f379692dc5fdd7785967c29e8014b5afdb090e';
const need=(x,m)=>{if(!x)throw Error(m)};
const j=cohort3Windows().find(x=>x.id===ID);
need(j?.symbol==='ATOMUSDT'&&j.timeframe==='15m'&&j.startMs===1712133900000&&j.endMs===1712565900000&&j.bars===480&&j.startMs-j.launchMs===2700000,'ATOM15_FROZEN_SCOPE');
const key='cohort3-bitunix|'+j.symbol+'|'+j.timeframe+'|'+j.startMs;
export function exactQueue(row){
 return row?.protocol===COHORT3_VERSION&&row.symbol===j.symbol&&row.timeframe===j.timeframe&&Number(row.start_ms)===j.startMs&&Number(row.end_ms)===j.endMs&&Number(row.bars)===480;
}
export function verifyProof(a,b){
 const repeat=compareBitunixReadbacks(a,b),v=validateHistoricalSource(a,repeat,{expansionOnly:true,cohort3Only:true});
 need(v.symbol===j.symbol&&v.timeframe===j.timeframe&&v.startMs===j.startMs&&v.endMs===j.endMs&&v.rows.length===480&&a.provenance.anchorBars===2&&b.provenance.anchorBars===2&&cohort3Allowed(j.symbol,j.timeframe,j.startMs,j.endMs,2)&&v.rawSha===RAW&&v.derivedSha===DERIVED&&b.provenance.rawSha256===RAW&&b.provenance.derivedSha256===DERIVED&&repeat.checkedRaw===482&&repeat.overlapRawSha256First===repeat.overlapRawSha256Second,'ATOM15_PROOF_CHANGED');
 return {repeat,v};
}
export async function runAtom15Repair(db,{fetchWindow=fetchBitunixDataPilot}={}){
 const base={windowId:ID,symbol:j.symbol,timeframe:j.timeframe,bars:j.bars,noTrading:true,noPromotion:true,paidCalls:0};
 const q=await db.query('SELECT protocol,symbol,timeframe,start_ms,end_ms,bars,status,error,attempts,lease_token,lease_until FROM cj_l6_expansion_windows WHERE id=$1',[ID]);
 if(!q.rowCount)return {...base,status:'ATOM15_NOT_PRESENT'};
 const row=q.rows[0];need(exactQueue(row),'ATOM15_QUEUE_SCOPE');
 if(row.status==='VERIFIED'){
   need(await readStoredWindow(db,j,key),'ATOM15_VERIFIED_WITHOUT_RECEIPT');
   return {...base,status:'ATOM15_ALREADY_VERIFIED'};
 }
 if(row.status!=='RETRY'||row.lease_token!=null||Number(row.attempts)>=5||!['EXPANSION_SOURCE_UNHANDLED_FETCH_OR_VALIDATION_ERROR','EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED'].includes(row.error))return {...base,status:'ATOM15_NOT_ELIGIBLE',queueStatus:row.status};
 if(process.memoryUsage().rss>240*1048576)return {...base,status:'ATOM15_PAUSED_MEMORY'};
 const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(size.rows[0]?.bytes)).warning)return {...base,status:'ATOM15_PAUSED_STORAGE'};
 const fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})});
 const options={symbol:j.symbol,timeframe:j.timeframe,closedBars:480,nowMs:Date.now(),historicalEndExclusiveMs:j.endMs,anchorBars:2,pageBars:150,retries:1,expansionOnly:true,olderExpansionOnly:false,cohort3Only:true,fetchPage};
 // Verify both reads before taking a lease. No state changed if source proof changes.
 const a=await fetchWindow(options),b=await fetchWindow({...options,nowMs:Date.now()});
 const {repeat}=verifyProof(a,b);
 const token=randomUUID();
 const lease=await db.query("UPDATE cj_l6_expansion_windows SET status='RUNNING',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '15 minutes',updated_at=now() WHERE id=$1 AND protocol=$3 AND symbol='ATOMUSDT' AND timeframe='15m' AND start_ms=$4 AND end_ms=$5 AND bars=480 AND status='RETRY' AND attempts=$6 AND lease_token IS NULL AND error=$7 RETURNING id",[ID,token,COHORT3_VERSION,j.startMs,j.endMs,Number(row.attempts),row.error]);
 if(!lease.rowCount)return {...base,status:'ATOM15_LEASE_NOT_ACQUIRED'};
 try{
   const saved=await ingestVerifiedHistoricalSource(db,{first:a,repeat,sourceKey:key,archiveEvidence:true,expansionOnly:true,cohort3Only:true});
   need(await readStoredWindow(db,j,key)===RAW,'ATOM15_READBACK');
   const done=await db.query("UPDATE cj_l6_expansion_windows SET status='VERIFIED',source_sha256=$3,inserted_bars=$4,lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 RETURNING id",[ID,token,RAW,saved.insertedBars]);
   need(done.rowCount===1,'ATOM15_LEASE_LOST');
   return {...base,status:'ATOM15_CANONICAL_VERIFIED',anchorBars:2,rawSha:RAW,derivedSha:DERIVED,insertedBars:saved.insertedBars,checkedBars:480};
 }catch(e){
   // Restore original error and attempt count only for our exact still-held lease.
   await db.query("UPDATE cj_l6_expansion_windows SET status='RETRY',attempts=$3,lease_token=NULL,lease_until=$4,error=$5,updated_at=now() WHERE id=$1 AND lease_token=$2",[ID,token,Number(row.attempts),row.lease_until,row.error]);
   throw e;
 }
}

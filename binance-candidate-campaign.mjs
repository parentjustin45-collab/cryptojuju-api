/* One immutable descriptive comparison per previously idle Binance slot.
 * Existing supervisor busy gate; session advisory lock across read/write;
 * original receipts are never recalculated or overwritten.
 */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gzipSync,gunzipSync} from 'node:zlib';
import {runCandidateCase,SPEC} from './binance-frozen-candidate-pilot.mjs';
import {storageState,storageBudget} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const inventory=JSON.parse(await readFile(new URL('./research/binance-baseline-receipts-2026-12-07.json',import.meta.url)));
const pilots=JSON.parse(await readFile(new URL('./research/binance-candidate-pilot-receipts-2026-12-07.json',import.meta.url)));
const PROTOCOL='CJ_FROZEN_CANDIDATE_COMPARISON_CAMPAIGN_V1_20261207',key=x=>x.symbol+'|'+x.timeframe;
const TF=['1d','4h','1h','30m','15m'],hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const configSha=sha(JSON.stringify(SPEC));
const candidates=SPEC.candidates.map(x=>x.join('|'));
const cases=inventory.cases;
need(cases.length===75&&new Set(cases.map(key)).size===75,'CANDIDATE_INVENTORY');
export function restorePilot(doc){
 const {candidateCount,reportSha256,...receipt}=doc.receipt;
 // Reconstruct the exact report emitted before the log-only split.
 const result={};
 for(const [k,v] of Object.entries(receipt)){
  if(k==='originalParity')result.comparisons=doc.comparisons.map(({symbol,timeframe,readOnly,noSelection,noPromotion,...x})=>{need(symbol===receipt.symbol&&timeframe===receipt.timeframe&&readOnly&&noSelection&&noPromotion,'CANDIDATE_PILOT_LOG_SCOPE');return x;});
  result[k]=v;
 }
 need(candidateCount===7&&sha(JSON.stringify(result))===reportSha256,'CANDIDATE_PILOT_HASH');
 return {...result,reportSha256};
}
export function validateComparison(r,e){
 need(r.status==='BINANCE_FROZEN_CANDIDATE_PILOT_VERIFIED'&&r.symbol===e.symbol&&r.timeframe===e.timeframe&&r.bars===e.bars&&r.baselineReportSha256===e.reportSha256&&r.sourceSequenceSha256===e.sourceSequenceSha256&&r.originalParity===true&&r.readOnly===true&&r.noTuning===true&&r.noSelection===true&&r.noTrainingExport===true&&r.noTrading===true&&r.noPromotion===true&&r.paidCalls===0,'CANDIDATE_REPORT_SCOPE');
 const {reportSha256,...body}=r;
 need(hex(reportSha256)&&sha(JSON.stringify(body))===reportSha256,'CANDIDATE_REPORT_SHA');
 need(r.spec.sourcePin===SPEC.sourcePin&&JSON.stringify(r.spec.candidates)===JSON.stringify(SPEC.candidates)&&r.spec.noSelection===true&&r.spec.noTrainingExport===true,'CANDIDATE_CONFIG_SCOPE');
 need(r.comparisons.length===7&&new Set(r.comparisons.map(x=>x.channel+'|'+x.version)).size===7&&r.comparisons.every(x=>candidates.includes(x.channel+'|'+x.version)&&hex(x.candidateEventSha256)&&x.baseline.events===e.counts[x.channel]&&x.candidate.pivots===x.baseline.pivots&&x.candidate.eligible===x.candidate.matched+x.candidate.redundant+x.candidate.outsidePivot&&x.simulations.baseline.length===3&&x.simulations.candidate.length===3),'CANDIDATE_METRIC_SCOPE');
 return r;
}
export function remaining(done){return cases.filter(e=>!done.has(key(e))).sort((a,b)=>TF.indexOf(a.timeframe)-TF.indexOf(b.timeframe)||a.symbol.localeCompare(b.symbol));}
async function capacity(c,extra=0){const r=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(r.rows[0].bytes),storageBudget(),extra).warning,'CANDIDATE_STORAGE_GUARD');}
async function init(c){await c.query("CREATE TABLE IF NOT EXISTS cj_binance_candidate_comparisons (protocol text NOT NULL,config_sha char(64) NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,baseline_sha char(64) NOT NULL,report_sha char(64) NOT NULL,raw_bytes integer NOT NULL,report_gzip bytea NOT NULL,origin text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,config_sha,symbol,timeframe))");}
async function save(c,r,e,origin){
 validateComparison(r,e);const raw=Buffer.from(JSON.stringify(r)),z=gzipSync(raw);
 await capacity(c,z.length);await c.query('BEGIN');
 try{
 const q=await c.query("INSERT INTO cj_binance_candidate_comparisons(protocol,config_sha,symbol,timeframe,baseline_sha,report_sha,raw_bytes,report_gzip,origin) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING",[PROTOCOL,configSha,e.symbol,e.timeframe,e.reportSha256,r.reportSha256,raw.length,z,origin]);
 const saved=await c.query("SELECT trim(report_sha) AS sha,raw_bytes,report_gzip,origin FROM cj_binance_candidate_comparisons WHERE protocol=$1 AND config_sha=$2 AND symbol=$3 AND timeframe=$4",[PROTOCOL,configSha,e.symbol,e.timeframe]);
 need(saved.rowCount===1&&saved.rows[0].sha===r.reportSha256&&saved.rows[0].origin===origin&&Number(saved.rows[0].raw_bytes)===raw.length&&gunzipSync(saved.rows[0].report_gzip,{maxOutputLength:16*1048576}).equals(raw),'CANDIDATE_SAVE_READBACK');
 await c.query('COMMIT');return q.rowCount;
 }catch(err){try{await c.query('ROLLBACK')}catch{}throw err;}
}
export async function runCandidateCampaign(pool,{approved=false}={}){
 if(!approved)return {status:'CANDIDATE_CAMPAIGN_DISABLED'};
 const c=await pool.connect();let lock=false;
 try{
 const q=await c.query("SELECT pg_try_advisory_lock(19428061,20261207) AS acquired");lock=q.rows[0].acquired;if(!lock)return {status:'CANDIDATE_BUSY'};
 need(process.memoryUsage().rss<240*1048576,'CANDIDATE_MEMORY_GUARD');await capacity(c);await init(c);
 const seed=pilots.map(restorePilot);
 need(seed.length===2&&seed.every(r=>r.symbol==='BTCUSDT'&&['1d','15m'].includes(r.timeframe))&&new Set(seed.map(key)).size===2,'CANDIDATE_PILOT_SET');
 for(const r of seed){const e=cases.find(x=>key(x)===key(r));validateComparison(r,e);
 const q=await c.query("SELECT trim(report_sha) AS sha FROM cj_binance_candidate_comparisons WHERE protocol=$1 AND config_sha=$2 AND symbol=$3 AND timeframe=$4",[PROTOCOL,configSha,r.symbol,r.timeframe]);if(!q.rowCount)await save(c,r,e,'ARCHIVED_PILOT');else need(q.rowCount===1&&q.rows[0].sha===r.reportSha256,'CANDIDATE_PILOT_CHANGED');}
 const q2=await c.query("SELECT symbol,timeframe,trim(report_sha) AS sha,trim(baseline_sha) AS baseline_sha,raw_bytes,report_gzip,origin FROM cj_binance_candidate_comparisons WHERE protocol=$1 AND config_sha=$2 ORDER BY symbol,timeframe",[PROTOCOL,configSha]);
 const done=new Set();let completed=0;
 for(const x of q2.rows){const e=cases.find(r=>key(r)===key(x));need(e&&!done.has(key(x))&&x.baseline_sha===e.reportSha256,'CANDIDATE_EXISTING_SCOPE');
 const raw=gunzipSync(x.report_gzip,{maxOutputLength:16*1048576});need(raw.length===Number(x.raw_bytes),'CANDIDATE_EXISTING_LENGTH');const r=validateComparison(JSON.parse(raw),e);need(r.reportSha256===x.sha&&x.origin===(seed.some(p=>key(p)===key(x))?'ARCHIVED_PILOT':'CAMPAIGN'),'CANDIDATE_EXISTING_SHA');done.add(key(x));completed+=7;}
 const next=remaining(done)[0];
 if(!next)return {status:'BINANCE_CANDIDATE_CAMPAIGN_COMPLETE',completedPairs:75,completedComparisons:525,priorPilotsPreserved:2,noSelection:true,noTrainingExport:true,noTrading:true,paidCalls:0};
 // Reuse the same locked session, but run original replay in its own READ ONLY transaction.
 const single={connect:async()=>({query:(...a)=>c.query(...a),release(){}})};
 const r=await runCandidateCase(single,next.symbol,next.timeframe);
 await save(c,r,next,'CAMPAIGN');
 return {status:'BINANCE_CANDIDATE_CASE_VERIFIED',symbol:r.symbol,timeframe:r.timeframe,bars:r.bars,reportSha256:r.reportSha256,baselineSha256:r.baselineReportSha256,originalParity:true,completedPairs:done.size+1,targetPairs:75,completedComparisons:completed+7,targetComparisons:525,comparisons:r.comparisons.map(x=>({channel:x.channel,version:x.version,delta:x.delta,baselineNetBps:x.simulations.baseline[1].meanNetBps,candidateNetBps:x.simulations.candidate[1].meanNetBps})),noSelection:true,noTrainingExport:true,noTrading:true,paidCalls:0};
 }finally{if(lock)try{await c.query("SELECT pg_advisory_unlock(19428061,20261207)")}catch{c.release(true);throw Error('CANDIDATE_LOCK_RELEASE_FAILED');}c.release();}
}

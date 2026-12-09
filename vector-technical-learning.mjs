/* Vector adapter for shared technical learning. Immutable evidence snapshots and
 * stable hypothesis identities. No claim of causal inference or validation.
 * Other indicators must provide their own verified annotation adapters. */
import {createHash} from 'node:crypto';
import {learn,PROTOCOL,POLICY} from './technical-learning.mjs';
import {ADMISSION,PROTOCOL as FIRST} from './vector-technical-signatures.mjs';
import {PROTOCOL as EXPANSION} from './vector-review-expansion.mjs';
import {PROTOCOL as POST,verifySaved} from './vector-post-archive-signatures.mjs';
import {planRanges} from './vector-post-archive-preflight.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
const INVENTORY='4a00d37028880836702c5af1a1563fafbb1069eab0da91dd60720fd126598889';
const sha=s=>createHash('sha256').update(s).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const key=x=>x.symbol+'|'+x.timeframe;
const matched=x=>x.status.startsWith('MATCHED_HUMAN_');
export function readReports(rows,protocol,expected,scope){
 need(rows.length===expected&&new Set(rows.map(r=>r.pair)).size===expected,'LEARNING_REPORT_COUNT');
 const examples=[],receipts=[];
 for(const r of [...rows].sort((a,b)=>a.pair.localeCompare(b.pair))){
  need(sha(r.report)===r.sha,'LEARNING_REPORT_HASH');const p=JSON.parse(r.report);
  need(p.protocol===protocol&&p.pair===r.pair&&scope(p)&&Array.isArray(p.examples)&&p.examples.every(e=>key(e)===r.pair),'LEARNING_REPORT_SCOPE');
  examples.push(...p.examples);receipts.push({protocol,pair:r.pair,sha256:r.sha});
 }
 need(new Set(examples.map(e=>e.reviewSha256)).size===examples.length,'LEARNING_REPORT_DUPLICATE');
 return {examples,receipts};
}
export async function runVectorLearning(pool,{approved=false,full=false}={}){
 if(!approved)return {status:'LEARNING_DISABLED'};
 if(process.memoryUsage().rss>=240*1048576)return {status:'LEARNING_MEMORY_PAUSED'};
 const db=await pool.connect();let locked=false,tx=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261212) AS acquired')).rows[0].acquired;if(!locked)return {status:'LEARNING_BUSY'};
  await db.query('CREATE TABLE IF NOT EXISTS cj_technical_learning_reports (protocol text NOT NULL,indicator text NOT NULL,evidence_sha char(64) NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,indicator,evidence_sha))');
  await db.query("CREATE TABLE IF NOT EXISTS cj_technical_hypotheses (hypothesis_id char(64) PRIMARY KEY,indicator text NOT NULL,definition text NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
  await db.query("CREATE TABLE IF NOT EXISTS cj_technical_hypothesis_evidence (hypothesis_id char(64) REFERENCES cj_technical_hypotheses(hypothesis_id),evidence_sha char(64),report_sha char(64) NOT NULL,status text NOT NULL CHECK(status IN ('PROPOSED_UNVALIDATED','VALIDATED_INDEPENDENT','REJECTED_INDEPENDENT')),evidence text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(hypothesis_id,evidence_sha))");
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const a=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_technical_signatures WHERE protocol=$1 AND admission_sha=$2',[FIRST,ADMISSION]);
  const b=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_review_expansion WHERE protocol=$1 AND inventory_sha=$2',[EXPANSION,INVENTORY]);
  const first=readReports(a.rows,FIRST,3,p=>p.admissionSha256===ADMISSION&&p.originalParity===true&&p.v5Parity===true&&p.holdoutUsed===false);
  const expansion=readReports(b.rows,EXPANSION,13,p=>p.inventorySha256===INVENTORY&&p.admissionSha256===ADMISSION&&p.policy?.exploratoryOnly===true&&p.examples.every(e=>!matched(e)||p.originalParity===true));
  need(first.examples.length===25&&first.examples.every(matched)&&expansion.examples.length===140&&expansion.examples.filter(matched).length===62,'LEARNING_BASE_COUNTS');
  const outside=expansion.examples.filter(e=>e.status==='AFTER_VERIFIED_ARCHIVE'),mismatch=expansion.examples.filter(e=>e.status==='ORIGINAL_SIGNAL_MISMATCH');
  need(outside.length===75&&mismatch.length===3&&new Set([...first.examples,...expansion.examples].map(x=>x.reviewSha256)).size===165,'LEARNING_BASE_INVENTORY');
  let extra=[],receipts=[...first.receipts,...expansion.receipts];
  if(full){
   const c=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM cj_vector_post_archive_signatures WHERE protocol=$1 AND inventory_sha=$2',[POST,INVENTORY]);
   if(c.rowCount<10){await db.query('COMMIT');tx=false;return {status:'LEARNING_WAITING_FOR_FULL_EXTRACTION',completedPairs:c.rowCount,targetPairs:10};}
   const ranges=planRanges(outside);need(c.rowCount===10&&new Set(c.rows.map(x=>x.pair)).size===10,'LEARNING_POST_COUNT');
   for(const row of [...c.rows].sort((a,b)=>a.pair.localeCompare(b.pair))){const range=ranges.find(r=>r.pair===row.pair);need(range,'LEARNING_POST_PAIR');const p=verifySaved(row,range,outside.filter(x=>key(x)===row.pair));extra.push(...p.examples);receipts.push({protocol:POST,pair:row.pair,sha256:row.sha});}
   need(extra.length===75&&new Set(extra.map(x=>x.reviewSha256)).size===75,'LEARNING_POST_INVENTORY');
  }
  const examples=[...first.examples,...expansion.examples.filter(e=>e.status!=='AFTER_VERIFIED_ARCHIVE'),...extra];
  const evidenceSha256=sha(JSON.stringify({protocol:PROTOCOL,indicator:'vector',full,receipts}));
  const existing=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_technical_learning_reports WHERE protocol=$1 AND indicator=$2 AND evidence_sha=$3',[PROTOCOL,'vector',evidenceSha256]);
  if(existing.rowCount){const r=existing.rows[0];need(existing.rowCount===1&&sha(r.report)===r.sha,'LEARNING_SAVED_HASH');const p=JSON.parse(r.report);need(p.protocol===PROTOCOL&&p.indicator==='vector'&&p.evidenceSha256===evidenceSha256&&p.full===full&&p.noPromotion===true&&p.exploratoryOnly===true,'LEARNING_SAVED_SCOPE');await db.query('COMMIT');tx=false;return {status:'LEARNING_ALREADY_VERIFIED',full,evidenceSha256,reportSha256:r.sha,labels:p.labels,hypotheses:p.hypotheses.length};}
  const result=learn('vector',examples);
  const report={...result,full,evidenceSha256,sourceReceipts:receipts,previousSignaturesPreserved:87,pendingOutside:full?0:75,originalThreeExcluded:true};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<2*1048576,'LEARNING_REPORT_SIZE');
  await db.query('COMMIT');tx=false;
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(size.rows[0].bytes),undefined,Buffer.byteLength(body)*2).warning)return {status:'LEARNING_STORAGE_PAUSED'};
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_technical_learning_reports(protocol,indicator,evidence_sha,report_sha,report) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING evidence_sha',[PROTOCOL,'vector',evidenceSha256,digest,body]);need(ins.rowCount===1,'LEARNING_INSERT');
  for(const h of report.hypotheses){const {hypothesisId,indicator,contrast,feature,direction,method}=h;const def=JSON.stringify({indicator,contrast,feature,direction,method});need(sha(def)===hypothesisId,'LEARNING_HYPOTHESIS_ID');
   await db.query('INSERT INTO cj_technical_hypotheses(hypothesis_id,indicator,definition) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[hypothesisId,indicator,def]);
   const hq=await db.query('SELECT indicator,definition FROM cj_technical_hypotheses WHERE hypothesis_id=$1',[hypothesisId]);need(hq.rowCount===1&&hq.rows[0].indicator===indicator&&hq.rows[0].definition===def,'LEARNING_HYPOTHESIS_CONFLICT');
   await db.query('INSERT INTO cj_technical_hypothesis_evidence(hypothesis_id,evidence_sha,report_sha,status,evidence) VALUES($1,$2,$3,$4,$5)',[hypothesisId,evidenceSha256,digest,'PROPOSED_UNVALIDATED',JSON.stringify(h)]);
  }
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_technical_learning_reports WHERE protocol=$1 AND indicator=$2 AND evidence_sha=$3',[PROTOCOL,'vector',evidenceSha256]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'LEARNING_READBACK');
  await db.query('COMMIT');tx=false;
  return {status:'LEARNING_REPORT_VERIFIED',full,evidenceSha256,reportSha256:digest,labels:result.labels,excluded:result.excluded,comparisons:result.comparisons.length,hypotheses:result.hypotheses.length,topHypotheses:result.hypotheses.slice(0,10),...POLICY};
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true;}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261212)')}catch{discard=true;}db.release(discard);}
}

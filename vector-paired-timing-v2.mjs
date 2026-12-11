/* Second Vector mission: existing paired human annotations, not fresh replay.
 * Compare desired vs original within the same review; orient directional
 * features toward the intended side, never pool absolute price levels.
 * No new labels, no significance or performance claims. */
import {createHash} from 'node:crypto';
import {describeWindow} from './technical-learning.mjs';
export const PROTOCOL='CJ_VECTOR_PAIRED_TIMING_V2';
export const SOURCE_SHA='4e1263ca23fddabee255bc4f39b6460e9187b24d59e83fa7eed2437cf2dd6e92';
const SOURCE_PROTOCOL='CJ_TECHNICAL_LEARNING_V1';
const need=(x,m)=>{if(!x)throw Error(m)},sha=x=>createHash('sha256').update(x).digest('hex'),valid=x=>typeof x==='number'&&Number.isFinite(x),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const step={'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400};
const FEATURES=['rsi14','stochRsi','momentumRank','momentumComposite','vectorVolumeRatio','rangeAtr','bodyRatio','strengthBalance','ema8_21SpreadPct','ema21_55SpreadPct','waveTrendGap','frankOscillator'];
const directional=new Set(['rsi14','stochRsi','momentumRank','momentumComposite','strengthBalance','ema8_21SpreadPct','ema21_55SpreadPct','waveTrendGap','frankOscillator']);
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?(s[(s.length-1)>>1]+s[s.length>>1])/2:null;};
export const POLICY=Object.freeze({exploratoryOnly:true,noNewReplay:true,noPromotion:true,noTrading:true,paidCalls:0,liveSignalsChanged:false,independentValidation:false,noThresholdFitting:true});
export function analyzePaired(examples,{strict=true}={}){
 const seen=new Set(),labels={},excluded={},timing={},missing={},strata={},paired=[],coverage={};
 const add=(obj,key,feature,val)=>{const g=obj[key]??={};const a=g[feature]??=[];a.push(val);};
 for(const e of examples){
  need(hex(e.reviewSha256)&&!seen.has(e.reviewSha256)&&/^[A-Z0-9]+USDT$/.test(e.symbol)&&step[e.timeframe]&&['LONG','SHORT'].includes(e.direction),'VECTOR_TIMING_SCOPE');seen.add(e.reviewSha256);
  if(e.status!=='MATCHED_HUMAN_'+String(e.rating).toUpperCase()||!['excellent','wrong','late','early','move','missing'].includes(e.rating)){excluded[e.status]=(excluded[e.status]??0)+1;continue;}
  labels[e.rating]=(labels[e.rating]??0)+1;
  const key=[e.symbol,e.timeframe,e.direction].join('|'),sign=e.direction==='LONG'?1:-1,g=strata[key]??={};g[e.rating]=(g[e.rating]??0)+1;
  const original=e.original?describeWindow(e.original,e.timeframe,e.originalTime*1000):null,desired=e.desired?describeWindow(e.desired,e.timeframe,e.desiredTime*1000):null;
  if(e.rating==='missing'){
   need(!original&&desired,'VECTOR_TIMING_MISSING');for(const f of FEATURES)if(valid(desired[f]))add(missing,key,f,desired[f]);continue;
  }
  need(original,'VECTOR_TIMING_ORIGINAL');
  if(!['late','early','move'].includes(e.rating))continue;
  need(desired&&Number.isInteger((e.desiredTime-e.originalTime)/step[e.timeframe]),'VECTOR_TIMING_DESIRED');
  const shiftBars=(e.desiredTime-e.originalTime)/step[e.timeframe];
  paired.push({reviewSha256:e.reviewSha256,stratum:key,rating:e.rating,shiftBars});
  for(const f of FEATURES){
   if(!valid(desired[f])||!valid(original[f]))continue;
   const delta=(desired[f]-original[f])*(directional.has(f)?sign:1);
   add(timing,key+'|'+e.rating,f,delta);add(coverage,e.rating,f,delta);
  }
 }
 if(strict)need(seen.size===165&&labels.excellent===33&&labels.wrong===28&&labels.late===57&&labels.missing===34&&labels.early===5&&labels.move===2&&excluded.ORIGINAL_SIGNAL_MISMATCH===4&&excluded.DESIRED_ALREADY_HAS_SIGNAL===2,'VECTOR_TIMING_INVENTORY');
 const describe=a=>({n:a.length,median:median(a),positive:a.filter(x=>x>0).length,negative:a.filter(x=>x<0).length,unchanged:a.filter(x=>x===0).length});
 const summaries=obj=>Object.fromEntries(Object.entries(obj).sort(([a],[b])=>a.localeCompare(b)).map(([k,g])=>[k,Object.fromEntries(Object.entries(g).map(([f,a])=>[f,describe(a)]))]));
 const ranked=[];
 // Independent units here are descriptive strata, not individual signals.
 // A minimum of three reviews per stratum; no forced cross-market hypothesis.
 for(const f of FEATURES){
  const rows=Object.entries(timing).filter(([k,g])=>k.endsWith('|late')&&g[f]?.length>=3).map(([k,g])=>({stratum:k.slice(0,-5),...describe(g[f])}));
  const d=Math.sign(rows[0]?.median??0);
  if(rows.length>=3&&new Set(rows.map(r=>r.stratum.split('|')[0])).size>=2&&d&&rows.every(r=>Math.sign(r.median)===d&&Math.max(r.positive,r.negative)/r.n>=2/3&&Math.sign(r.positive-r.negative)===d))ranked.push({feature:f,direction:d,status:'DESCRIPTIVE_TIMING_PISTE_UNVALIDATED',strata:rows});
 }
 return {input:seen.size,admitted:Object.values(labels).reduce((a,b)=>a+b,0),labels,excluded,pairedCount:paired.length,paired,shiftByRating:Object.fromEntries(['late','early','move'].map(k=>[k,describe(paired.filter(p=>p.rating===k).map(p=>p.shiftBars))])),strata,timing:summaries(timing),missing:summaries(missing),coverage:summaries(coverage),ranked,notes:{missingProfilesAreNotNegativeControls:true,pooledDeltaCoverageDescriptiveOnly:true,notIndependentEvidence:true,selectionBias:true},...POLICY};
}
const tables={CJ_VECTOR_TECHNICAL_SIGNATURES_V1:'cj_vector_technical_signatures',CJ_VECTOR_REVIEW_EXPANSION_EXPLORATORY_V1:'cj_vector_review_expansion',CJ_VECTOR_POST_ARCHIVE_SIGNATURES_V1:'cj_vector_post_archive_signatures'};
export async function readVectorTiming(db){
 const q=await db.query("SELECT trim(report_sha) AS sha,report FROM cj_technical_learning_reports WHERE protocol=$1 AND indicator='vector' AND report_sha=$2",[SOURCE_PROTOCOL,SOURCE_SHA]);
 need(q.rowCount===1&&sha(q.rows[0].report)===SOURCE_SHA,'VECTOR_TIMING_SOURCE_HASH');const p=JSON.parse(q.rows[0].report);
 need(p.protocol===SOURCE_PROTOCOL&&p.indicator==='vector'&&p.full===true&&p.inputCount===165&&p.exploratoryOnly===true&&p.noPromotion===true&&p.sourceReceipts?.length===26,'VECTOR_TIMING_SOURCE_SCOPE');
 const examples=[];
 for(const r of p.sourceReceipts){
  const table=tables[r.protocol];need(table&&hex(r.sha256),'VECTOR_TIMING_RECEIPT_SCOPE');
  const q=await db.query('SELECT pair,trim(report_sha) AS sha,report FROM '+table+' WHERE protocol=$1 AND pair=$2 AND report_sha=$3',[r.protocol,r.pair,r.sha256]);
  need(q.rowCount===1&&sha(q.rows[0].report)===r.sha256,'VECTOR_TIMING_RECEIPT_HASH');
  const body=JSON.parse(q.rows[0].report);need(body.protocol===r.protocol&&body.pair===r.pair&&Array.isArray(body.examples),'VECTOR_TIMING_RECEIPT_BODY');
  for(const e of body.examples)if(e.status!=='AFTER_VERIFIED_ARCHIVE')examples.push(e);
 }
 return {protocol:PROTOCOL,sourceSha256:SOURCE_SHA,...analyzePaired(examples)};
}

/* V6 stage 1: deterministic screening of the immutable 344-piste inventory.
 * No threshold fitting, no holdout access, no signal modifications. A shortlist
 * is NOT a strategy or a validated improvement. Every source ID is retained. */
import {createHash} from 'node:crypto';
export const PROTOCOL='CJ_V6_CANDIDATE_SELECTION_V1';
export const SOURCE_PROTOCOL='CJ_FIVE_AGENT_EVIDENCE_SYNTHESIS_V1';
export const SOURCE_SHA='24a509f7f9f5d84871764c3cef59fe5610262ce27484f7ed213cefa83e52ea82';
const SOURCE_EVIDENCE='62171bcb3b9692caa9a4c8d9b6f47edaff44f0ad6715c4d05b26516e1673e6bd';
const COUNTS={speed:224,frank:0,momfusion:66,cipher:54};
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const safe=x=>typeof x==='string'&&/^[A-Za-z0-9_+.-]{1,100}$/.test(x);
const median=xs=>{const a=[...xs].sort((a,b)=>a-b);return (a[(a.length-1)>>1]+a[a.length>>1])/2;};
export const RULES=Object.freeze({maxPerAgent:3,maxPerAgentSideTag:1,minPairs:5,minSymbols:3,minTimeframes:2,minAbsMedianEffect:.75,grouping:'SAME_AGENT_SIDE_TAG_CONTRAST_FEATURE_FAMILY',ranking:'PAIR_COUNT_THEN_SYMBOL_COUNT_THEN_TIMEFRAME_COUNT_THEN_ABS_MEDIAN_EFFECT_THEN_ID',notIndependentEvidence:true});
export const POLICY=Object.freeze({exploratoryOnly:true,holdoutUsed:false,thresholdsFitted:false,signalChanges:false,noPromotion:true,noTrading:true,paidCalls:0,freshProspectiveAfterFreezeRequired:true});
/* Only explicit semantic families; no empirical correlation inferred from aggregate reports. */
const familyMap=Object.freeze({
 rsi14:'rsi',frankRsi:'rsi',stochRsi:'stoch_rsi',frankStochK:'frank_stoch',frankStochD:'frank_stoch',
 momentumRank:'momentum',momentumComposite:'momentum',frankMomentum:'momentum',
 vectorVolumeRatio:'volume',speedVolumePct:'volume',rangeAtr:'atr_range',vectorSpreadRatio:'spread',speedRangePct:'range_pct',rangePct:'range_pct',
 bullStrength:'strength',bearStrength:'strength',strengthBalance:'strength',
 vectorCommon:'vector_state',priorVectorDirection:'vector_state',vectorDirection:'vector_state',
 ema8_21SpreadPct:'ema_spread',ema21_55SpreadPct:'ema_spread',waveTrend1:'wavetrend',waveTrend2:'wavetrend',waveTrendGap:'wavetrend',
 frankOscillator:'frank_oscillator',upperWickRatio:'wick',lowerWickRatio:'wick',bodyRatio:'body',candleReturnPct:'return',
 volumeTimesRangeAtr:'volume_atr_interaction',rsiStochGap:'rsi_stoch_interaction'
});
export function featureFamily(feature){const base=feature.replace(/_delta5$/,'');need(Object.hasOwn(familyMap,base),'V6_UNKNOWN_FEATURE');return familyMap[base];}
const order=(a,b)=>b.pairCount-a.pairCount||b.symbolCount-a.symbolCount||b.timeframeCount-a.timeframeCount||Math.abs(b.medianEffect)-Math.abs(a.medianEffect)||a.id.localeCompare(b.id);
export function validateCandidate(x,agent){
 need(x?.protocol===SOURCE_PROTOCOL&&x.agent===agent&&x.variant==='v5'&&['long','short'].includes(x.side)&&safe(x.tag)&&safe(x.feature)&&['early','late','redundant','outside'].includes(x.contrast)&&[1,-1].includes(x.direction)&&x.status==='DESCRIPTIVE_CANDIDATE_NOT_VALIDATED'&&hex(x.id)&&Array.isArray(x.evidence),'V6_SOURCE_CANDIDATE');
 const identity={protocol:x.protocol,agent:x.agent,variant:x.variant,side:x.side,tag:x.tag,contrast:x.contrast,feature:x.feature,direction:x.direction};
 need(sha(JSON.stringify(identity))===x.id,'V6_CANDIDATE_ID');
 const pairs=new Set(),symbols=new Set(),tfs=new Set();
 for(const e of x.evidence){need(/^[A-Z0-9]+USDT\|(15m|30m|1h|4h|1d)$/.test(e.pair)&&!pairs.has(e.pair)&&Number.isFinite(e.effect)&&Math.sign(e.effect)===x.direction&&Math.abs(e.effect)>=.5&&Number.isInteger(e.nOn)&&e.nOn>=10&&Number.isInteger(e.nContrast)&&e.nContrast>=10,'V6_SOURCE_EVIDENCE');pairs.add(e.pair);const [s,t]=e.pair.split('|');symbols.add(s);tfs.add(t);}
 need(pairs.size===x.pairCount&&symbols.size===x.symbolCount&&tfs.size===x.timeframeCount&&pairs.size>=3&&symbols.size>=2&&tfs.size>=2&&Math.abs(median(x.evidence.map(e=>e.effect))-x.medianEffect)<1e-12,'V6_SOURCE_COUNTS');
 featureFamily(x.feature);return x;
}
export function selectCandidates(inventory,{strict=true}={}){
 const grouped=new Map(),byExact=new Map(),all=new Map(),decisions=new Map(),shortlist=[];
 for(const agent of Object.keys(COUNTS)){
  const a=inventory[agent];need(Array.isArray(a)&&(!strict||a.length===COUNTS[agent]),'V6_INVENTORY_COUNT');
  for(const v of a){const x=validateCandidate(v,agent);need(!all.has(x.id),'V6_DUPLICATE_ID');all.set(x.id,x);
   const key=[agent,x.side,x.tag,x.contrast,featureFamily(x.feature)].join('|'),g=grouped.get(key)??[];g.push(x);grouped.set(key,g);
   const k=[agent,x.side,x.tag,x.feature].join('|'),exact=byExact.get(k)??[];exact.push(x);byExact.set(k,exact);
  }
 }
 // Opposite directions across different contrasts are possible real tradeoffs,
 // not logically invalid findings. Flag the exact-feature rule as needing review.
 const conflicts=new Set();for(const rows of byExact.values())if(new Set(rows.map(x=>x.direction)).size>1)for(const x of rows)conflicts.add(x.id);
 const representatives=[],clusters=[];
 for(const [key,rows] of [...grouped].sort(([a],[b])=>a.localeCompare(b))){
  const sorted=[...rows].sort(order),clusterId=sha(JSON.stringify([PROTOCOL,key]));
  const eligible=sorted.filter(x=>!conflicts.has(x.id)&&x.pairCount>=RULES.minPairs&&x.symbolCount>=RULES.minSymbols&&x.timeframeCount>=RULES.minTimeframes&&Math.abs(x.medianEffect)>=RULES.minAbsMedianEffect);
  const rep=eligible[0]??null;
  clusters.push({clusterId,key,members:sorted.map(x=>x.id),representative:rep?.id??null});
  if(rep)representatives.push({x:rep,clusterId});
  for(const x of sorted){
   const status=conflicts.has(x.id)?'DEFER_DIRECTION_TRADEOFF':!eligible.includes(x)?'DEFER_SCREENING_SUPPORT':x.id===rep?.id?'REPRESENTATIVE_PENDING':'DEFER_RELATED_FAMILY';
   decisions.set(x.id,{id:x.id,agent:x.agent,clusterId,status,representative:rep?.id??null});
  }
 }
 for(const agent of Object.keys(COUNTS)){
  const used=new Set();let count=0;
  for(const {x,clusterId} of representatives.filter(r=>r.x.agent===agent).sort((a,b)=>order(a.x,b.x))){
   const key=[x.side,x.tag].join('|'),d=decisions.get(x.id);
   if(count>=RULES.maxPerAgent||used.has(key)){d.status='DEFER_PILOT_CAP';continue;}
   count++;used.add(key);d.status='SHORTLIST_TRAINING_DESIGN';
   shortlist.push({sourceId:x.id,clusterId,agent:x.agent,side:x.side,tag:x.tag,contrast:x.contrast,feature:x.feature,family:featureFamily(x.feature),direction:x.direction,pairCount:x.pairCount,symbolCount:x.symbolCount,timeframeCount:x.timeframeCount,medianEffect:x.medianEffect,status:'DESIGN_REQUIRED_NOT_BACKTESTED'});
  }
 }
 need(decisions.size===all.size&&[...decisions.values()].every(x=>x.status!=='REPRESENTATIVE_PENDING'),'V6_ACCOUNTING');
 const byAgent=Object.fromEntries(Object.keys(COUNTS).map(a=>[a,{input:inventory[a].length,shortlisted:shortlist.filter(x=>x.agent===a).length,statusCounts:Object.fromEntries([...new Set([...decisions.values()].filter(x=>x.agent===a).map(x=>x.status))].sort().map(s=>[s,[...decisions.values()].filter(x=>x.agent===a&&x.status===s).length]))}]));
 return {inputCount:all.size,clusterCount:clusters.length,shortlist,byAgent,decisions:[...decisions.values()].sort((a,b)=>a.id.localeCompare(b.id)),clusters,limits:RULES,...POLICY};
}
export function replaySource(row){
 need(row?.sha===SOURCE_SHA&&typeof row.report==='string'&&Buffer.byteLength(row.report)<=4*1048576&&sha(row.report)===SOURCE_SHA,'V6_SOURCE_RECEIPT');
 const p=JSON.parse(row.report);
 need(p.protocol===SOURCE_PROTOCOL&&p.evidenceSha256===SOURCE_EVIDENCE&&p.historical?.pairs===25&&p.vector?.admitted===159&&p.holdoutUsed===false&&p.exploratoryOnly===true&&p.noPromotion===true&&p.noTrading===true,'V6_SOURCE_SCOPE');
 return {selection:selectCandidates(p.historical.candidates),unresolvedAgents:{frank:'PIVOT_ON_CLASS_EMPTY_REVIEW_REQUIRED',vector:p.vector.reason}};
}
export async function runV6Selection(pool,{approved=false}={}){
 if(!approved)return {status:'V6_SELECTION_DISABLED'};
 if(process.memoryUsage().rss>=200*1048576)return {status:'V6_SELECTION_MEMORY_PAUSED'};
 const db=await pool.connect();let tx=false,locked=false,discard=false;
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(19428061,20261215) AS acquired')).rows[0].acquired;if(!locked)return {status:'V6_SELECTION_BUSY'};
  await db.query('CREATE TABLE IF NOT EXISTS cj_v6_candidate_selection (protocol text NOT NULL,source_sha char(64) NOT NULL,report_sha char(64) NOT NULL,report text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(protocol,source_sha))');
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const source=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_five_agent_evidence_synthesis WHERE protocol=$1 AND evidence_sha=$2 AND report_sha=$3',[SOURCE_PROTOCOL,SOURCE_EVIDENCE,SOURCE_SHA]);
  need(source.rowCount===1,'V6_SOURCE_MISSING');
  const {selection,unresolvedAgents}=replaySource(source.rows[0]);
  const report={protocol:PROTOCOL,sourceSha256:SOURCE_SHA,...selection,unresolvedAgents};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<2*1048576,'V6_REPORT_LIMIT');
  const prior=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_candidate_selection WHERE protocol=$1 AND source_sha=$2',[PROTOCOL,SOURCE_SHA]);
  const brief=status=>({status,reportSha256:digest,sourceSha256:SOURCE_SHA,inputCount:selection.inputCount,clusterCount:selection.clusterCount,shortlisted:selection.shortlist.length,byAgent:selection.byAgent,shortlist:selection.shortlist,unresolvedAgents,...POLICY});
  if(prior.rowCount){need(prior.rowCount===1&&prior.rows[0].sha===digest&&prior.rows[0].report===body,'V6_SAVED_CONFLICT');await db.query('COMMIT');tx=false;return brief('V6_SELECTION_ALREADY_VERIFIED');}
  await db.query('COMMIT');tx=false;
  const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(Number(cap.rows[0].bytes)+2*Buffer.byteLength(body)<7000000000,'V6_STORAGE_GUARD');
  await db.query('BEGIN');tx=true;
  const ins=await db.query('INSERT INTO cj_v6_candidate_selection(protocol,source_sha,report_sha,report) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING protocol',[PROTOCOL,SOURCE_SHA,digest,body]);need(ins.rowCount===1,'V6_INSERT');
  const back=await db.query('SELECT trim(report_sha) AS sha,report FROM cj_v6_candidate_selection WHERE protocol=$1 AND source_sha=$2',[PROTOCOL,SOURCE_SHA]);need(back.rowCount===1&&back.rows[0].sha===digest&&back.rows[0].report===body,'V6_READBACK');
  await db.query('COMMIT');tx=false;return brief('V6_SELECTION_VERIFIED');
 }catch(e){if(tx)try{await db.query('ROLLBACK')}catch{discard=true}throw e;}
 finally{if(locked&&!discard)try{await db.query('SELECT pg_advisory_unlock(19428061,20261215)')}catch{discard=true}db.release(discard);}
}

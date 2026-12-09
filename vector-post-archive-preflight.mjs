/* Read-only preflight for the 75 reviews beyond the immutable V5 archive.
 * No data acquisition, no DDL, no indicator promotion, no paid calls.
 * Exact extension context is anchored to the frozen end; original prefix
 * sequence and event parity must be rechecked by a subsequent replay. */
import {createHash} from 'node:crypto';
export const PROTOCOL='CJ_VECTOR_POST_ARCHIVE_PREFLIGHT_V1';
const PRIOR='CJ_VECTOR_REVIEW_EXPANSION_EXPLORATORY_V1';
const ADMISSION='5ac6ad17fae666f65858c918a4e40b2d091dc8c6d00e118544889845059bc8a3';
export const END=Date.UTC(2026,10,24);
const STEP={'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000};
const sha=x=>createHash('sha256').update(x).digest('hex');
const need=(x,m)=>{if(!x)throw Error(m)};
export function planRanges(examples,now=Date.now()){
 const groups=new Map(),seen=new Set();
 for(const e of examples){
  need(e.status==='AFTER_VERIFIED_ARCHIVE'&&/^[a-f0-9]{64}$/.test(e.reviewSha256)&&!seen.has(e.reviewSha256),'POST_ARCHIVE_REVIEW');
  seen.add(e.reviewSha256);
  const d=STEP[e.timeframe];need(d&&/^[A-Z0-9]+USDT$/.test(e.symbol),'POST_ARCHIVE_PAIR');
  const times=[e.originalTime,e.desiredTime].filter(t=>t!==null).map(t=>t*1000);
  need(times.length&&times.every(t=>Number.isSafeInteger(t)&&t%d===0),'POST_ARCHIVE_TIME');
  const end=Math.max(...times)+d;
  need(end>END&&end<=Math.floor(now/d)*d&&(end-END)/d<=20000,'POST_ARCHIVE_BOUNDS');
  const k=e.symbol+'|'+e.timeframe;
  const g=groups.get(k)??{pair:k,symbol:e.symbol,timeframe:e.timeframe,startMs:END,endMs:END,annotations:0,pilot:['BTCUSDT','ETHUSDT'].includes(e.symbol)&&['15m','30m'].includes(e.timeframe)};
  g.endMs=Math.max(g.endMs,end);g.annotations++;groups.set(k,g);
 }
 return [...groups.values()].map(g=>({...g,expectedBars:(g.endMs-g.startMs)/STEP[g.timeframe]})).sort((a,b)=>Number(b.pilot)-Number(a.pilot)||a.pair.localeCompare(b.pair));
}
export function inspectRows(range,rows){
 const d=STEP[range.timeframe],byTime=new Map(),hash=createHash('sha256');
 for(const row of rows){
  const t=Number(row.open_ms);need(Number.isSafeInteger(t)&&t>=range.startMs&&t<range.endMs&&t%d===0&&!byTime.has(t),'POST_ARCHIVE_ROW_SCOPE');
  byTime.set(t,row);
 }
 let verified=0,missing=0,unverified=0;const gaps=[];
 const add=(t,reason)=>{const g=gaps.at(-1);if(g&&g.reason===reason&&g.endMs===t)g.endMs=t+d;else gaps.push({startMs:t,endMs:t+d,reason});};
 for(let t=range.startMs;t<range.endMs;t+=d){
  const r=byTime.get(t);
  if(!r){missing++;add(t,'MISSING');continue;}
  const v=[r.open_price,r.high_price,r.low_price,r.close_price,r.volume].map(Number);
  const [o,h,l,c,vol]=v;
  const fingerprint=sha(JSON.stringify([range.symbol,range.timeframe,t,...v]));
  if(!r.has_receipt||r.fingerprint!==fingerprint||v.some(x=>!Number.isFinite(x))||o<=0||l<=0||c<=0||h<Math.max(o,c)||l>Math.min(o,c)||vol<0){unverified++;add(t,'UNVERIFIED');continue;}
  verified++;hash.update(fingerprint+'\n');
 }
 return {verified,missing,unverified,gaps,extensionSequenceSha256:verified===range.expectedBars?hash.digest('hex'):null};
}
export async function runPostArchivePreflight(pool,{approved=false,now=Date.now()}={}){
 if(!approved)return {status:'POST_ARCHIVE_PREFLIGHT_DISABLED'};
 const db=await pool.connect();let tx=false;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
  const q=await db.query('SELECT pair,trim(inventory_sha) AS inventory,trim(report_sha) AS sha,report FROM cj_vector_review_expansion WHERE protocol=$1 ORDER BY pair',[PRIOR]);
  need(q.rowCount===13&&new Set(q.rows.map(r=>r.inventory)).size===1,'POST_ARCHIVE_PRIOR_INVENTORY');
  const all=[],pairs=new Set();
  for(const r of q.rows){
   need(sha(r.report)===r.sha&&!pairs.has(r.pair),'POST_ARCHIVE_PRIOR_HASH');pairs.add(r.pair);
   const p=JSON.parse(r.report);
   need(p.protocol===PRIOR&&p.inventorySha256===r.inventory&&p.admissionSha256===ADMISSION&&p.pair===r.pair&&p.policy?.exploratoryOnly===true&&Array.isArray(p.examples)&&p.examples.every(e=>e.symbol+'|'+e.timeframe===r.pair),'POST_ARCHIVE_PRIOR_SCOPE');
   all.push(...p.examples);
  }
  need(all.length===140&&new Set(all.map(e=>e.reviewSha256)).size===140&&all.filter(e=>e.status.startsWith('MATCHED_HUMAN_')).length===62&&all.filter(e=>e.status==='ORIGINAL_SIGNAL_MISMATCH').length===3,'POST_ARCHIVE_PRIOR_COUNTS');
  const targets=all.filter(e=>e.status==='AFTER_VERIFIED_ARCHIVE');need(targets.length===75,'POST_ARCHIVE_TARGET_COUNT');
  const ranges=planRanges(targets,now),results=[];
  for(const range of ranges){
   const rows=[];
   for(let start=range.startMs;start<range.endMs;){
    const end=Math.min(range.endMs,start+1000*STEP[range.timeframe]);
    const page=await db.query("SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,trim(c.candle_sha256) AS fingerprint,EXISTS(SELECT 1 FROM cj_historical_source_receipts s WHERE s.symbol=c.symbol AND s.timeframe=c.timeframe AND s.raw_sha256=c.original_source_sha256 AND s.start_ms<=c.open_ms AND s.end_ms>c.open_ms AND s.status='VERIFIED_TWO_READS') AS has_receipt FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2 AND c.open_ms >= $3 AND c.open_ms < $4 ORDER BY c.open_ms",[range.symbol,range.timeframe,start,end]);
    rows.push(...page.rows);start=end;
   }
   results.push({...range,...inspectRows(range,rows)});
  }
  await db.query('COMMIT');tx=false;
  const body={protocol:PROTOCOL,status:'POST_ARCHIVE_PREFLIGHT_VERIFIED',inventorySha256:q.rows[0].inventory,annotations:75,pilotAnnotations:ranges.filter(r=>r.pilot).reduce((n,r)=>n+r.annotations,0),previousSignaturesPreserved:87,signalMismatchesExcluded:3,ranges:results,noPromotion:true,noTrading:true,paidCalls:0,readOnly:true,prefixParityStillRequired:true};
  return {...body,reportSha256:sha(JSON.stringify(body))};
 }catch(e){if(tx)await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}

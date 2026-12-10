/* ATOM 30m exact composite receipt. Native 30m originals are never overwritten
 * or described as a native complete read. 15m + 5m corroborate one absent bar.
 * Proof runs 48640388939 and 48640828007, 2026-12-10. */
import {createHash} from 'node:crypto';
import {cohort3Windows,COHORT3_VERSION} from './vendor/cryptojuju-charts/backtest/agents/render/bitunix-cohort3-plan.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
import {normalizeBitunixOpenEnvelope} from './vendor/cryptojuju-charts/backtest/ohlc-bitunix-open-envelope.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const ID='fd3e5a5005cd6acf25ecabaeda55d57561f873dd5b5cac26bfeea649fb883d23';
export const KIND='VERIFIED_COMPOSITE_15M_5M';
const VERSION='CJ_ATOM30_OFFICIAL_COMPOSITE_V1',gap=1716085800000,step=1800000;
const NATIVE='f3fa1508e1ab7c80122260e5d98eda0348e74c4729031e99959435ccbb0c52eb',FINE='b004652ad61be2f907c104d92631b5e4414475a44b4f6a638d0a6c7c5ee75e69',FIVE='b86d6dec8f6fd134be2228ef7af73d4d864fd90a44334108b25b79b66e12f03b',DERIVED='da8d73e9ef9b708f35062f4d5e01ec92936969d46ce399a125292d15a133c24c';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)},fields=['open','high','low','close','volume'];
const j=cohort3Windows().find(x=>x.id===ID);
need(j?.symbol==='ATOMUSDT'&&j.timeframe==='30m'&&j.startMs===1715592600000&&j.endMs===1716456600000&&j.bars===480,'ATOM30_FROZEN_SCOPE');
const start=j.startMs-3*step,end=j.endMs,key='cohort3-bitunix|ATOMUSDT|30m|'+j.startMs;
const num=r=>({time:r.time,...Object.fromEntries(fields.map(k=>[k,Number(r[k])]))});
const agg=rs=>({time:rs[0].time,open:rs[0].open,high:Math.max(...rs.map(r=>r.high)),low:Math.min(...rs.map(r=>r.low)),close:rs.at(-1).close,volume:rs.reduce((n,r)=>n+r.volume,0)});
const same=(a,b,ignoreOpen=false)=>fields.every(k=>ignoreOpen&&k==='open'||Math.abs(a[k]-b[k])<=(k==='volume'?1e-7:1e-9));
const sorted=rows=>[...rows].sort((a,b)=>a.time-b.time);
export function replayAtom30Evidence(e){
 need(e?.version===VERSION&&e.windowId===ID&&e.gap===gap&&e.priceType==='LAST_PRICE'&&e.explicitComposite===true&&e.nativeNeighborPreserved===true,'ATOM30_EVIDENCE_SCOPE');
 const {nativeA,nativeB,fineA,fineB,fiveA,fiveB}=e;
 const expected=Array.from({length:483},(_,i)=>start+i*step).filter(t=>t!==gap);
 need(Array.isArray(nativeA)&&Array.isArray(nativeB)&&nativeA.length===482&&nativeA.every((r,i)=>r.time===expected[i])&&sha(nativeA)===NATIVE&&sha(nativeB)===NATIVE,'ATOM30_NATIVE_PROOF_CHANGED');
 for(const [a,b,n,s,d] of [[fineA,fineB,12,900000,FINE],[fiveA,fiveB,36,300000,FIVE]]){
   need(Array.isArray(a)&&Array.isArray(b)&&a.length===n&&a.every((r,i)=>r.time===gap-3*step+i*s)&&sha(a)===d&&sha(b)===d,'ATOM30_FINE_PROOF_CHANGED');
 }
 const f=normalizeBitunixOpenEnvelope(fineA,{intervalMs:900000}),m=normalizeBitunixOpenEnvelope(fiveA,{intervalMs:300000});
 need(f.issues.length===0&&m.issues.length===0,'ATOM30_FINE_INVALID');
 const pick=(rows,t)=>rows.filter(r=>r.time>=t&&r.time<t+step);
 const bars=pick(f.candles,gap),sub=pick(m.candles,gap);
 need(bars.length===2&&sub.length===6,'ATOM30_FINE_GAP');
 const reconstructed=agg(bars),from5=agg(sub);
 need(same(reconstructed,from5)&&reconstructed.open===8.566&&reconstructed.high===8.579&&reconstructed.low===8.553&&reconstructed.close===8.575&&reconstructed.volume===42901.85,'ATOM30_RECONSTRUCTION_CHANGED');
 const merged=sorted([...nativeA.map(num),reconstructed]),v=normalizeBitunixOpenEnvelope(merged,{intervalMs:step});
 need(v.issues.length===0&&v.candles.length===483,'ATOM30_COMPOSITE_INVALID');
 for(const t of [gap-2*step,gap-step,gap+step,gap+2*step]){
   const x=pick(f.candles,t),y=pick(m.candles,t),native=v.candles.find(r=>r.time===t);
   need(x.length===2&&y.length===6&&same(agg(x),agg(y)),'ATOM30_CROSS_RESOLUTION');
   const discrepancy=t===gap+step;
   need(same(native,agg(x),discrepancy)&&(!discrepancy||native.open===8.566&&agg(x).open===8.575),'ATOM30_NEIGHBOR_CHANGED');
 }
 const candles=v.candles.filter(r=>r.time>=j.startMs);
 need(candles.length===480&&candles.every((r,i)=>r.time===j.startMs+i*step)&&sha(candles)===DERIVED,'ATOM30_DERIVED_PROOF_CHANGED');
 const rows=candles.map(c=>({open_ms:c.time,...Object.fromEntries(fields.map(k=>[k,c[k]])),candle_sha256:sha([j.symbol,j.timeframe,c.time,...fields.map(k=>c[k])])}));
 return {rows,candles,rawSha:sha(e),derivedSha:DERIVED,reconstructed};
}
export async function captureAtom30Evidence(fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})})){
 const get=(interval,s,e,limit)=>fetchPage({symbol:j.symbol,interval,startTime:s,endTime:e,limit});
 const native=async size=>{let rows=[];for(let s=start;s<end;s+=size*step){const e=Math.min(s+size*step,end);rows.push(...await get('30m',s,e,(e-s)/step));}return sorted(rows)};
 const fine=async(tf,n)=>sorted(await get(tf,gap-3*step,gap+3*step,n));
 return {version:VERSION,windowId:ID,gap,priceType:'LAST_PRICE',explicitComposite:true,nativeNeighborPreserved:true,nativeA:await native(150),nativeB:await native(100),fineA:await fine('15m',12),fineB:await fine('15m',12),fiveA:await fine('5m',36),fiveB:await fine('5m',36)};
}
const exact=r=>r?.protocol===COHORT3_VERSION&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&Number(r.start_ms)===j.startMs&&Number(r.end_ms)===j.endMs&&Number(r.bars)===480;
async function readback(db,p){
 const r=await db.query("SELECT trim(raw_sha256) AS raw,trim(derived_sha256) AS derived,checked_bars,status FROM cj_historical_source_receipts WHERE source_key=$1 AND symbol=$2 AND timeframe=$3 AND start_ms=$4 AND end_ms=$5",[key,j.symbol,j.timeframe,j.startMs,j.endMs]);
 need(r.rowCount===1&&r.rows[0].status===KIND&&r.rows[0].raw===p.rawSha&&r.rows[0].derived===p.derivedSha&&Number(r.rows[0].checked_bars)===480,'ATOM30_RECEIPT_READBACK');
 const q=await db.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume,trim(candle_sha256) AS sha,trim(original_source_sha256) AS source FROM cj_historical_candles WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms",[j.symbol,j.timeframe,j.startMs,j.endMs]);
 need(q.rowCount===480&&q.rows.every((r,i)=>Number(r.open_ms)===p.rows[i].open_ms&&r.sha===p.rows[i].candle_sha256&&r.source===p.rawSha&&sha([j.symbol,j.timeframe,Number(r.open_ms),...['open_price','high_price','low_price','close_price','volume'].map(k=>Number(r[k]))])===r.sha),'ATOM30_CANONICAL_READBACK');
}
export async function runAtom30Repair(db,{capture=captureAtom30Evidence}={}){
 const base={windowId:ID,symbol:j.symbol,timeframe:j.timeframe,bars:480,receiptKind:KIND,noTrading:true,noPromotion:true,paidCalls:0};
 const q=await db.query('SELECT protocol,symbol,timeframe,start_ms,end_ms,bars,status,error,attempts,lease_token FROM cj_l6_expansion_windows WHERE id=$1',[ID]);
 if(!q.rowCount)return {...base,status:'ATOM30_NOT_PRESENT'};
 const row=q.rows[0];need(exact(row),'ATOM30_QUEUE_SCOPE');
 if(row.status==='VERIFIED'){
   const a=await db.query('SELECT evidence,trim(evidence_sha256) AS sha FROM cj_atom30_composite_evidence WHERE window_id=$1',[ID]);
   need(a.rowCount===1,'ATOM30_MANIFEST_MISSING');const e=JSON.parse(a.rows[0].evidence),p=replayAtom30Evidence(e);
   need(a.rows[0].sha===p.rawSha,'ATOM30_MANIFEST_SHA');await readback(db,p);
   return {...base,status:'ATOM30_ALREADY_VERIFIED'};
 }
 if(row.status!=='RETRY'||row.lease_token!=null||Number(row.attempts)>=5||row.error!=='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED')return {...base,status:'ATOM30_NOT_ELIGIBLE',queueStatus:row.status};
 if(process.memoryUsage().rss>240*1048576)return {...base,status:'ATOM30_PAUSED_MEMORY'};
 const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(size.rows[0]?.bytes),undefined,2000000).warning)return {...base,status:'ATOM30_PAUSED_STORAGE'};
 const evidence=await capture(),p=replayAtom30Evidence(evidence),body=JSON.stringify(evidence);
 need(Buffer.byteLength(body)<1000000,'ATOM30_EVIDENCE_SIZE');
 const c=await db.connect();
 try{
   await c.query('BEGIN');await c.query("SELECT pg_advisory_xact_lock(hashtext('CJ_HISTORICAL_LIBRARY_V1'))");
   const lock=await c.query('SELECT protocol,symbol,timeframe,start_ms,end_ms,bars,status,error,attempts,lease_token FROM cj_l6_expansion_windows WHERE id=$1 FOR UPDATE',[ID]);
   const l=lock.rows[0];need(exact(l)&&l.status==='RETRY'&&l.lease_token==null&&l.error===row.error&&Number(l.attempts)===Number(row.attempts),'ATOM30_LEASE_SCOPE_CHANGED');
   const sz=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(sz.rows[0]?.bytes),undefined,2000000).warning,'ATOM30_CAPACITY');
   await c.query("CREATE TABLE IF NOT EXISTS cj_atom30_composite_evidence(window_id char(64) PRIMARY KEY REFERENCES cj_l6_expansion_windows(id),evidence text NOT NULL,evidence_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
   const ins=await c.query("INSERT INTO cj_historical_candles(symbol,timeframe,open_ms,open_price,high_price,low_price,close_price,volume,candle_sha256,original_source_sha256) SELECT $2,$3,r.open_ms,r.open,r.high,r.low,r.close,r.volume,r.candle_sha256,$4 FROM jsonb_to_recordset($1::jsonb) AS r(open_ms bigint,open double precision,high double precision,low double precision,close double precision,volume double precision,candle_sha256 text) ON CONFLICT(symbol,timeframe,open_ms) DO NOTHING RETURNING open_ms",[JSON.stringify(p.rows),j.symbol,j.timeframe,p.rawSha]);
   need(ins.rowCount===480,'ATOM30_EXISTING_CANDLE_CONFLICT');
   await c.query("INSERT INTO cj_historical_source_receipts(source_key,symbol,timeframe,start_ms,end_ms,raw_sha256,derived_sha256,checked_bars,inserted_bars,status) VALUES($1,$2,$3,$4,$5,$6,$7,480,480,$8)",[key,j.symbol,j.timeframe,j.startMs,j.endMs,p.rawSha,p.derivedSha,KIND]);
   await c.query('INSERT INTO cj_atom30_composite_evidence(window_id,evidence,evidence_sha256) VALUES($1,$2,$3)',[ID,body,p.rawSha]);
   const a=await c.query('SELECT evidence,trim(evidence_sha256) AS sha FROM cj_atom30_composite_evidence WHERE window_id=$1',[ID]);
   need(a.rowCount===1&&a.rows[0].sha===p.rawSha&&replayAtom30Evidence(JSON.parse(a.rows[0].evidence)).rawSha===p.rawSha,'ATOM30_MANIFEST_READBACK');
   await readback(c,p);
   const done=await c.query("UPDATE cj_l6_expansion_windows SET status='VERIFIED',source_sha256=$2,inserted_bars=480,attempts=attempts+1,lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$1 AND status='RETRY' RETURNING id",[ID,p.rawSha]);need(done.rowCount===1,'ATOM30_QUEUE_UPDATE');
   await c.query('COMMIT');
   return {...base,status:'ATOM30_COMPOSITE_CANONICAL_VERIFIED',checkedBars:480,insertedBars:480,recoveredBars:1,rawSha:p.rawSha,derivedSha:p.derivedSha,readerReplayVerified:true,nativeNeighborPreserved:true};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release()}
}

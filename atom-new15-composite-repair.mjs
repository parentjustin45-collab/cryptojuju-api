/* Exact new ATOM15 repair: missing native and invalid adjacent native.
 * Both rows are reconstructed using independently double-read 1m and 3m Bitunix bars;
 * all raw native data and other native discrepancies are retained, never relabeled native.
 * Proof CI 48669920334. */
import {createHash} from 'node:crypto';
import {cohort3Windows,COHORT3_VERSION} from './vendor/cryptojuju-charts/backtest/agents/render/bitunix-cohort3-plan.mjs';
import {makeBitunixFetchPage} from './vendor/cryptojuju-charts/backtest/bitunix-adapter.mjs';
import {normalizeBitunixOpenEnvelope} from './vendor/cryptojuju-charts/backtest/ohlc-bitunix-open-envelope.mjs';
import {storageState} from './vendor/cryptojuju-charts/backtest/agents/render/storage-policy.mjs';
export const ID='22bbd4d3c9a83a0d9f12f73881370ffc6f4aa80d3c8e37b5186f141bd011d29e';
export const KIND='VERIFIED_COMPOSITE_1M_3M';
const VERSION='CJ_ATOM15_OFFICIAL_COMPOSITE_V1',gap=1717085700000,step=900000;
const NATIVE='020084945976cc3a35f7d2dfa6e795075eabb3214e08bbd5dc90091f007fc0d2',MINUTE='d39aa05188139cdb00328b0903b98fd60af9c880534885554f5b2584fd34324e',THREE='a27a47c5c8e9b3d7e4f04fe1541a810ace3839e37e321a05b1bdc62e8f068ef0',FIVE='629fb2868dc4f6729359a84a4629ed20b29fc25335f6d02c7137a0a7bfc00f28';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)},fields=['open','high','low','close','volume'];
const j=cohort3Windows().find(x=>x.id===ID);
need(j?.symbol==='ATOMUSDT'&&j.timeframe==='15m'&&j.startMs===1716885900000&&j.endMs===1717317900000&&j.bars===480,'ATOM_NEW15_FROZEN_SCOPE');
const start=j.startMs-3*step,end=j.endMs,key='cohort3-bitunix|ATOMUSDT|15m|'+j.startMs;
const num=r=>({time:r.time,...Object.fromEntries(fields.map(k=>[k,Number(r[k])]))});
const agg=rs=>({time:rs[0].time,open:rs[0].open,high:Math.max(...rs.map(r=>r.high)),low:Math.min(...rs.map(r=>r.low)),close:rs.at(-1).close,volume:rs.reduce((n,r)=>n+r.volume,0)});
const same=(a,b,ignoreOpen=false)=>fields.every(k=>ignoreOpen&&k==='open'||Math.abs(a[k]-b[k])<=(k==='volume'?1e-7:1e-9));
const sorted=rows=>[...rows].sort((a,b)=>a.time-b.time);
export function replayAtomNew15Evidence(e){
 need(e?.version===VERSION&&e.windowId===ID&&e.gap===gap&&e.priceType==='LAST_PRICE'&&e.explicitComposite===true,'ATOM_NEW15_EVIDENCE_SCOPE');
 const {nativeA,nativeB,minuteA,minuteB,threeA,threeB,fiveA,fiveB}=e;
 const expected=Array.from({length:483},(_,i)=>start+i*step).filter(t=>t!==gap);
 need(Array.isArray(nativeA)&&Array.isArray(nativeB)&&nativeA.length===482&&nativeA.every((r,i)=>r.time===expected[i])&&sha(nativeA)===NATIVE&&sha(nativeB)===NATIVE,'ATOM_NEW15_NATIVE_CHANGED');
 for(const [a,b,n,s,d] of [[minuteA,minuteB,90,60000,MINUTE],[threeA,threeB,30,180000,THREE]]){
  need(Array.isArray(a)&&Array.isArray(b)&&a.length===n&&a.every((r,i)=>r.time===gap-3*step+i*s)&&sha(a)===d&&sha(b)===d,'ATOM_NEW15_FINE_CHANGED');
 }
 need(Array.isArray(fiveA)&&fiveA.length===17&&sha(fiveA)===FIVE&&sha(fiveB)===FIVE,'ATOM_NEW15_FIVE_CHANGED');
 const m=normalizeBitunixOpenEnvelope(minuteA,{intervalMs:60000}),t=normalizeBitunixOpenEnvelope(threeA,{intervalMs:180000}),f=normalizeBitunixOpenEnvelope(fiveA,{intervalMs:300000});
 need(m.issues.length===0&&t.issues.length===0&&f.issues.length===1&&f.issues[0].reason==='GAP_OR_ORDER'&&f.issues[0].time===gap+300000,'ATOM_NEW15_FINE_INVALID');
 const pick=(rows,x)=>rows.filter(r=>r.time>=x&&r.time<x+step);
 const recovered=[];
 for(const x of [gap,gap+step]){
  const a=pick(m.candles,x),b=pick(t.candles,x);
  need(a.length===15&&b.length===5&&same(agg(a),agg(b)),'ATOM_NEW15_CROSS_RESOLUTION');
  recovered.push(agg(a));
 }
 const missing=recovered[0],neighbor=recovered[1],rawNeighbor=nativeA.find(r=>r.time===gap+step);
 need(missing.open===8.59&&missing.high===8.608&&missing.low===8.586&&missing.close===8.596&&missing.volume===47578.23,'ATOM_NEW15_GAP_CHANGED');
 need(rawNeighbor&&Number(rawNeighbor.open)===8.59&&Number(rawNeighbor.low)===8.593&&Number(rawNeighbor.close)===8.596&&neighbor.open===missing.close&&neighbor.open===8.596&&neighbor.close===8.595&&neighbor.volume===21264.65,'ATOM_NEW15_NEIGHBOR_SCOPE');
 const five=pick(f.candles,gap+step);need(five.length===3&&same(neighbor,agg(five)),'ATOM_NEW15_NEIGHBOR_THIRD_RESOLUTION');
 // Prove why native adjacent row cannot remain in a valid OHLC series.
 const bad=normalizeBitunixOpenEnvelope(sorted([...nativeA.map(num),missing]),{intervalMs:step});
 need(bad.issues.length===1&&bad.issues[0].time===gap+step&&bad.issues[0].reason==='UNCONFIRMED_OPEN_ENVELOPE','ATOM_NEW15_UNEXPECTED_NATIVE_ISSUE');
 const merged=sorted([...nativeA.filter(r=>r.time!==gap+step).map(num),...recovered]);
 const v=normalizeBitunixOpenEnvelope(merged,{intervalMs:step});
 need(v.issues.length===0&&v.candles.length===483,'ATOM_NEW15_COMPOSITE_INVALID');
 const candles=v.candles.filter(r=>r.time>=j.startMs);
 need(candles.length===480&&candles.every((r,i)=>r.time===j.startMs+i*step),'ATOM_NEW15_COMPOSITE_SCOPE');
 const rows=candles.map(c=>({open_ms:c.time,...Object.fromEntries(fields.map(k=>[k,c[k]])),candle_sha256:sha([j.symbol,j.timeframe,c.time,...fields.map(k=>c[k])])}));
 return {rows,candles,rawSha:sha(e),derivedSha:sha(candles),recovered,rawNeighbor};
}
export async function captureAtomNew15Evidence(fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})})){
 const get=(interval,s,e,limit)=>fetchPage({symbol:j.symbol,interval,startTime:s,endTime:e,limit});
 const read=async(tf,s,e,ms,size)=>{let rows=[];for(let p=s;p<e;p+=size*ms){const q=Math.min(p+size*ms,e);rows.push(...await get(tf,p,q,(q-p)/ms));}return sorted(rows)};
 const lo=gap-3*step,hi=gap+3*step;
 return {version:VERSION,windowId:ID,gap,priceType:'LAST_PRICE',explicitComposite:true,nativeA:await read('15m',start,end,step,150),nativeB:await read('15m',start,end,step,100),minuteA:await read('1m',lo,hi,60000,90),minuteB:await read('1m',lo,hi,60000,30),threeA:await read('3m',lo,hi,180000,30),threeB:await read('3m',lo,hi,180000,10),fiveA:await read('5m',lo,hi,300000,18),fiveB:await read('5m',lo,hi,300000,6)};
}
const exact=r=>r?.protocol===COHORT3_VERSION&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&Number(r.start_ms)===j.startMs&&Number(r.end_ms)===j.endMs&&Number(r.bars)===480;
async function readback(db,p){
 const r=await db.query("SELECT trim(raw_sha256) AS raw,trim(derived_sha256) AS derived,checked_bars,status FROM cj_historical_source_receipts WHERE source_key=$1 AND symbol=$2 AND timeframe=$3 AND start_ms=$4 AND end_ms=$5",[key,j.symbol,j.timeframe,j.startMs,j.endMs]);
 need(r.rowCount===1&&r.rows[0].status===KIND&&r.rows[0].raw===p.rawSha&&r.rows[0].derived===p.derivedSha&&Number(r.rows[0].checked_bars)===480,'ATOM_NEW15_RECEIPT_READBACK');
 const q=await db.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume,trim(candle_sha256) AS sha,trim(original_source_sha256) AS source FROM cj_historical_candles WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms",[j.symbol,j.timeframe,j.startMs,j.endMs]);
 need(q.rowCount===480&&q.rows.every((r,i)=>Number(r.open_ms)===p.rows[i].open_ms&&r.sha===p.rows[i].candle_sha256&&r.source===p.rawSha&&sha([j.symbol,j.timeframe,Number(r.open_ms),...['open_price','high_price','low_price','close_price','volume'].map(k=>Number(r[k]))])===r.sha),'ATOM_NEW15_CANONICAL_READBACK');
}
export async function runAtomNew15Repair(db,{capture=captureAtomNew15Evidence}={}){
 const base={windowId:ID,symbol:j.symbol,timeframe:j.timeframe,bars:480,receiptKind:KIND,noTrading:true,noPromotion:true,paidCalls:0};
 const q=await db.query('SELECT protocol,symbol,timeframe,start_ms,end_ms,bars,status,error,attempts,lease_token FROM cj_l6_expansion_windows WHERE id=$1',[ID]);
 if(!q.rowCount)return {...base,status:'ATOM_NEW15_NOT_PRESENT'};
 const row=q.rows[0];need(exact(row),'ATOM_NEW15_QUEUE_SCOPE');
 if(row.status==='VERIFIED'){
   const a=await db.query('SELECT evidence,trim(evidence_sha256) AS sha FROM cj_atom_new15_composite_evidence WHERE window_id=$1',[ID]);
   need(a.rowCount===1,'ATOM_NEW15_MANIFEST_MISSING');const e=JSON.parse(a.rows[0].evidence),p=replayAtomNew15Evidence(e);
   need(a.rows[0].sha===p.rawSha,'ATOM_NEW15_MANIFEST_SHA');await readback(db,p);
   return {...base,status:'ATOM_NEW15_ALREADY_VERIFIED'};
 }
 if(row.status!=='RETRY'||row.lease_token!=null||Number(row.attempts)>=5||row.error!=='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED')return {...base,status:'ATOM_NEW15_NOT_ELIGIBLE',queueStatus:row.status};
 if(process.memoryUsage().rss>240*1048576)return {...base,status:'ATOM_NEW15_PAUSED_MEMORY'};
 const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(size.rows[0]?.bytes),undefined,2000000).warning)return {...base,status:'ATOM_NEW15_PAUSED_STORAGE'};
 const evidence=await capture(),p=replayAtomNew15Evidence(evidence),body=JSON.stringify(evidence);
 need(Buffer.byteLength(body)<1000000,'ATOM_NEW15_EVIDENCE_SIZE');
 const c=await db.connect();
 try{
   await c.query('BEGIN');await c.query("SELECT pg_advisory_xact_lock(hashtext('CJ_HISTORICAL_LIBRARY_V1'))");
   const lock=await c.query('SELECT protocol,symbol,timeframe,start_ms,end_ms,bars,status,error,attempts,lease_token FROM cj_l6_expansion_windows WHERE id=$1 FOR UPDATE',[ID]);
   const l=lock.rows[0];need(exact(l)&&l.status==='RETRY'&&l.lease_token==null&&l.error===row.error&&Number(l.attempts)===Number(row.attempts),'ATOM_NEW15_LEASE_SCOPE_CHANGED');
   const sz=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(sz.rows[0]?.bytes),undefined,2000000).warning,'ATOM_NEW15_CAPACITY');
   await c.query("CREATE TABLE IF NOT EXISTS cj_atom_new15_composite_evidence(window_id char(64) PRIMARY KEY REFERENCES cj_l6_expansion_windows(id),evidence text NOT NULL,evidence_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
   const ins=await c.query("INSERT INTO cj_historical_candles(symbol,timeframe,open_ms,open_price,high_price,low_price,close_price,volume,candle_sha256,original_source_sha256) SELECT $2,$3,r.open_ms,r.open,r.high,r.low,r.close,r.volume,r.candle_sha256,$4 FROM jsonb_to_recordset($1::jsonb) AS r(open_ms bigint,open double precision,high double precision,low double precision,close double precision,volume double precision,candle_sha256 text) ON CONFLICT(symbol,timeframe,open_ms) DO NOTHING RETURNING open_ms",[JSON.stringify(p.rows),j.symbol,j.timeframe,p.rawSha]);
   need(ins.rowCount===480,'ATOM_NEW15_EXISTING_CANDLE_CONFLICT');
   await c.query("INSERT INTO cj_historical_source_receipts(source_key,symbol,timeframe,start_ms,end_ms,raw_sha256,derived_sha256,checked_bars,inserted_bars,status) VALUES($1,$2,$3,$4,$5,$6,$7,480,480,$8)",[key,j.symbol,j.timeframe,j.startMs,j.endMs,p.rawSha,p.derivedSha,KIND]);
   await c.query('INSERT INTO cj_atom_new15_composite_evidence(window_id,evidence,evidence_sha256) VALUES($1,$2,$3)',[ID,body,p.rawSha]);
   const a=await c.query('SELECT evidence,trim(evidence_sha256) AS sha FROM cj_atom_new15_composite_evidence WHERE window_id=$1',[ID]);
   need(a.rowCount===1&&a.rows[0].sha===p.rawSha&&replayAtomNew15Evidence(JSON.parse(a.rows[0].evidence)).rawSha===p.rawSha,'ATOM_NEW15_MANIFEST_READBACK');
   await readback(c,p);
   const done=await c.query("UPDATE cj_l6_expansion_windows SET status='VERIFIED',source_sha256=$2,inserted_bars=480,attempts=attempts+1,lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$1 AND status='RETRY' RETURNING id",[ID,p.rawSha]);need(done.rowCount===1,'ATOM_NEW15_QUEUE_UPDATE');
   await c.query('COMMIT');
   return {...base,status:'ATOM_NEW15_COMPOSITE_CANONICAL_VERIFIED',checkedBars:480,insertedBars:480,recoveredBars:1,invalidNativeReconstructed:1,rawSha:p.rawSha,derivedSha:p.derivedSha,readerReplayVerified:true,nativeOriginalEvidencePreserved:true,otherNativeRowsPreserved:true};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release()}
}

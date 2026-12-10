/* Bounded, read-only evidence for the remaining Bitunix expansion retries.
 * No arbitrary SQL, no credentials, no raw candles, no queue mutation.
 * Original ATOM repair IDs are inspected independently of current retry IDs. */
const ORIGINAL=['378e78c686a8f7c7b8dc7454fb05ce78010310025ec5799ec74de4f858b8e249','fd3e5a5005cd6acf25ecabaeda55d57561f873dd5b5cac26bfeea649fb883d23'];
const knownErrors=new Set(['EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED','EXPANSION_SOURCE_UNHANDLED_FETCH_OR_VALIDATION_ERROR','EXPANSION_SOURCE_ONE_OR_BOTH_SNAPSHOTS_NOT_VERIFIED','FINAL_LEASE_EXPIRED','EXPANSION_SOURCE_FIRST_READ_NOT_READY','EXPANSION_SOURCE_CLOSED_CANDLE_REVISION_OR_MISMATCH','EXPANSION_SOURCE_ANCHOR_EXTENSION_CHANGED_OR_MISSING_RAW_ROWS','EXPANSION_RECEIPT_MISSING','HISTORICAL_OHLC_CONFLICT_OR_READBACK_MISSING']);
const need=(x,m)=>{if(!x)throw Error(m)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=x=>x==null?null:new Date(x).toISOString();
export function sanitizeWindow(x){
 const startMs=Number(x.start_ms),endMs=Number(x.end_ms),bars=Number(x.bars),attempts=Number(x.attempts);
 const step={'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000}[x.timeframe];
 need(hex(x.id)&&['CJ_LEVEL6_EXPANSION_V1','CJ_LEVEL6_EXPANSION_OLDER_V1','CJ_BITUNIX_COHORT3_20261205_V1'].includes(x.protocol)&&/^[A-Z0-9_]{3,40}$/.test(x.symbol)&&step&&Number.isSafeInteger(startMs)&&Number.isSafeInteger(endMs)&&startMs%step===0&&endMs-startMs===bars*step&&Number.isInteger(bars)&&bars>=4&&bars<=480&&Number.isInteger(attempts)&&attempts>=0&&['RETRY','BLOCKED','VERIFIED','RUNNING','PENDING'].includes(x.status),'RETRY_SNAPSHOT_SCOPE');
 return {id:x.id,protocol:x.protocol,symbol:x.symbol,timeframe:x.timeframe,startMs,endMs,bars,attempts,status:x.status,error:x.error==null?null:knownErrors.has(x.error)?x.error:'OTHER_ERROR',leaseUntil:iso(x.lease_until),updatedAt:iso(x.updated_at),sourceSha256:hex(x.source_sha)?x.source_sha:null};
}
export async function readRetrySnapshot(db){
 const t=await db.query("SELECT to_regclass('public.cj_l6_expansion_windows') AS t");
 if(!t.rows[0]?.t)return null;
 // Same snapshot for totals and rows, in a single SQL statement even outside health transaction.
 const q=await db.query(`WITH selected AS (
 SELECT trim(id) AS id,protocol,symbol,timeframe,start_ms,end_ms,bars,attempts,status,error,lease_until,updated_at,trim(source_sha256) AS source_sha
 FROM cj_l6_expansion_windows WHERE status IN ('RETRY','BLOCKED') OR id=ANY($1::char(64)[])
 ), remaining AS (SELECT * FROM selected WHERE status IN ('RETRY','BLOCKED') ORDER BY protocol,id LIMIT 21)
 SELECT (SELECT count(*)::int FROM selected WHERE status='RETRY') AS retries,
 (SELECT count(*)::int FROM selected WHERE status='BLOCKED') AS blocked,
 (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.protocol,r.id),'[]'::jsonb) FROM remaining r) AS remaining,
 (SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.id),'[]'::jsonb) FROM selected o WHERE o.id=ANY($1::text[])) AS originals`,[ORIGINAL]);
 const r=q.rows[0];need(r&&Number.isInteger(r.retries)&&Number.isInteger(r.blocked)&&Array.isArray(r.remaining)&&Array.isArray(r.originals),'RETRY_SNAPSHOT_SHAPE');
 const remaining=r.remaining.slice(0,20).map(sanitizeWindow),originals=r.originals.map(sanitizeWindow);
 return {observedAt:new Date().toISOString(),retryCount:r.retries,blockedCount:r.blocked,complete:r.retries+r.blocked<=20,remaining,originals,readOnly:true};
}

// Candidate only: read-only reconciliation, never a training label or signal verification.
import {createHash} from 'node:crypto';
import {validateReview} from './call-review-contract.mjs';
const BUILD='273babf30d1fc4b8e5b04871eeb90f78ccc2403a4c36fb1c60d407bd7e3d165c';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fields=['open','high','low','close','volume'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const result=(status,extra={})=>({version:'CJ_HUMAN_RECONCILIATION_V1',status,...extra,signalVerified:false,trainingEligible:false,noPromotion:true,noTrading:true,paidCalls:0});
export async function reconcileReview(pool,id,{now=Date.now()}={}){
 if(typeof id!=='string'||!uuid.test(id))throw Error('INVALID_REVIEW_ID');
 const db=await pool.connect();
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL statement_timeout='5s'");
  const q=await db.query('SELECT payload,trim(payload_sha256) AS sha,status FROM cj_human_call_reviews WHERE id=$1',[id]);
  let out;
  if(q.rowCount!==1)out=result('REVIEW_NOT_FOUND');
  else{
   const row=q.rows[0];let r;
   try{r=validateReview(row.payload,now);}catch{}
   if(!r||r.id!==id||hash(r)!==row.sha)out=result('REVIEW_HASH_OR_CONTRACT_MISMATCH');
   else if(r.buildSha256!==BUILD)out=result('BUILD_NOT_ADMITTED');
   else if(row.status!=='PENDING_REVIEW')out=result('REVIEW_NOT_PENDING');
   else{
    const matches=[];
    for(const role of ['original','desired']){
     const selected=r[role];if(!selected)continue;
     // Browser seconds versus canonical DB milliseconds. No rounding or fuzzy matching.
     const ms=selected.time*1000;
     const c=await db.query(`SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,
       trim(c.candle_sha256) AS fingerprint,trim(c.original_source_sha256) AS source_sha,
       EXISTS(SELECT 1 FROM cj_historical_source_receipts s WHERE s.symbol=c.symbol AND s.timeframe=c.timeframe
         AND s.raw_sha256=c.original_source_sha256 AND s.status='VERIFIED_TWO_READS'
         AND s.start_ms<=c.open_ms AND s.end_ms>c.open_ms) AS verified_source
       FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2 AND c.open_ms=$3`,[r.symbol,r.timeframe,ms]);
     if(c.rowCount!==1){matches.push({role,timeMs:ms,status:'AWAITING_CANONICAL_CANDLE'});continue;}
     const b=c.rows[0],vals=[b.open_price,b.high_price,b.low_price,b.close_price,b.volume].map(Number);
     const fingerprint=hash([r.symbol,r.timeframe,ms,...vals]);
     const valid=Number(b.open_ms)===ms&&vals.every(Number.isFinite)&&vals[0]>0&&vals[2]>0&&vals[3]>0&&vals[4]>=0&&vals[1]>=Math.max(vals[0],vals[2],vals[3])&&vals[2]<=Math.min(vals[0],vals[3]);
     let status='CANDLE_MATCHED';
     if(!valid||fingerprint!==b.fingerprint)status='CANONICAL_HASH_MISMATCH';
     else if(!hex.test(b.source_sha)||b.verified_source!==true)status='AWAITING_SOURCE_RECEIPT';
     else if(!fields.every((k,i)=>selected[k]===vals[i]))status='OHLCV_MISMATCH';
     matches.push({role,timeMs:ms,status,...(status==='CANDLE_MATCHED'?{candleSha256:fingerprint,sourceSha256:b.source_sha}:{})});
    }
    const ready=matches.length>0&&matches.every(x=>x.status==='CANDLE_MATCHED');
    const packet={reviewSha256:row.sha,buildSha256:r.buildSha256,exchange:r.exchange,symbol:r.symbol,timeframe:r.timeframe,indicator:r.indicator,indicatorVersion:r.indicatorVersion,direction:r.direction,rating:r.rating,matches};
    out=result(ready?'CANDLES_MATCHED_SIGNAL_REPLAY_REQUIRED':'CANDLE_RECONCILIATION_PENDING',{...packet,evidenceSha256:hash(packet)});
   }
  }
  await db.query('COMMIT');return out;
 }catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}
}

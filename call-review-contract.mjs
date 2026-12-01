// Browser/server shared contract. Human observations are not verified research labels.
export const VERSION='CJ_CALL_REVIEW_V1';
export const INDICATORS=Object.freeze({vector:'Vector Always In Trade V1.1',speed:'CJ SPEED Candle V3.0',frank:'Frank Test v2.2',momfusion:'Momentum Fusion',cipher:'CJ Cipher WT V1.0'});
const STEPS={'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400};
const K=['time','open','high','low','close','volume'];
const need=(v,m)=>{if(!v)throw Error(m)};
export function candle(b,tf,now){
 need(b&&Number.isSafeInteger(b.time)&&b.time%STEPS[tf]===0&&b.time+STEPS[tf]<=Math.floor(now/1000)&&K.every(k=>Number.isFinite(b[k]))&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close,b.high)&&b.low>0&&b.volume>=0,'CANDLE_NOT_CLOSED_OR_INVALID');
 return Object.fromEntries(K.map(k=>[k,b[k]]));
}
export function validateReview(r,now=Date.now()){
 need(r&&r.protocol===VERSION&&/^[a-f0-9]{64}$/.test(r.buildSha256)&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(r.id),'REVIEW_ID');
 need(r.exchange==='BITUNIX'&&['BTCUSDT','ETHUSDT','SOLUSDT'].includes(r.symbol)&&Object.hasOwn(STEPS,r.timeframe)&&Object.hasOwn(INDICATORS,r.indicator)&&r.indicatorVersion===INDICATORS[r.indicator]&&['LONG','SHORT'].includes(r.direction),'REVIEW_SCOPE');
 need(['excellent','early','late','wrong','move','missing'].includes(r.rating)&&Number.isSafeInteger(r.createdAt)&&r.createdAt>0&&r.createdAt<=now+60000&&typeof r.comment==='string'&&r.comment.length<=500,'REVIEW_FIELDS');
 const original=r.original===null?null:candle(r.original,r.timeframe,now),desired=r.desired===null?null:candle(r.desired,r.timeframe,now);
 need(r.rating==='missing'?(!original&&desired):(!!original&&(['early','late','move'].includes(r.rating)?!!desired:!desired)),'REVIEW_SELECTION');
 if(r.rating==='early')need(desired.time>original.time,'REVIEW_EARLY_ORDER');
 if(r.rating==='late')need(desired.time<original.time,'REVIEW_LATE_ORDER');
 if(r.rating==='move')need(desired.time!==original.time,'REVIEW_MOVE_ORDER');
 return {protocol:VERSION,id:r.id,buildSha256:r.buildSha256,exchange:r.exchange,symbol:r.symbol,timeframe:r.timeframe,indicator:r.indicator,indicatorVersion:r.indicatorVersion,direction:r.direction,rating:r.rating,original,desired,createdAt:r.createdAt,comment:r.comment,source:'HUMAN_REPORTED',status:'PENDING_REVIEW',noPromotion:true,noTrading:true};
}
export function selectedCandle(o,time,now=Date.now()){
 need(!o.cjLoading&&!o.cjSuspended&&o.historySource?.startsWith('Bitunix')&&['CLEAN_RAW','DERIVED_WITH_RAW_PROVENANCE'].includes(o.cjHistoryQuality?.status),'HISTORY_NOT_VERIFIED');
 const b=o.data.find(x=>x.time===time),h=o.cjCipherHistory,step=STEPS[o.interval];
 need(h?.prep?.audited&&Number.isFinite(h.requestedAt)&&step,'HISTORY_EVIDENCE_MISSING');
 const proof=h.prep.data.find(x=>x.time===time&&x.time+step<=Math.floor(h.requestedAt/1000))??o.cjCipherVerified?.find(x=>x.time===time);
 need(b&&proof&&K.every(k=>b[k]===proof[k]),'CANDLE_EVIDENCE_MISMATCH');
 return candle(b,o.interval,now);
}

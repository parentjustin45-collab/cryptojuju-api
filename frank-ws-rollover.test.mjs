import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createObserver,parseMarket,STEP,SYMBOLS,assessLongCoverage} from './frank-ws-rollover.mjs';
const now=1797375600000;
const row=(time,close=100,high=102,low=98,volume=10)=>({time,open:100,high,low,close,volume});
const prefix=Array.from({length:480},(_,i)=>row(now-(480-i)*STEP));
const event=(time,id,kind='PROVISIONAL',observedTime=time)=>({id,kind,anchorTime:time,observedTime,side:'long',tag:'R+'});
function p(time,delta,close,volume){return {eventTime:time+delta,row:row(time,close,102,98,volume)}}
test('market parser isolates symbols, rejects boundary and malformed price',()=>{
 const msg={symbol:'ETHUSDT',ch:'market_kline_15min',ts:now+10000,data:{o:'100',h:'102',l:'98',c:'101',b:'12'}};
 assert.equal(parseMarket(msg,now+10001,'BTCUSDT'),null);
 assert.equal(parseMarket(msg,now+10001,'ETHUSDT').row.time,now);
 assert.throws(()=>parseMarket({...msg,ts:now+50},now+51,'ETHUSDT'),/FRANK_WS_TIME_SCOPE/);
 assert.throws(()=>parseMarket({...msg,data:{...msg.data,l:'102'}},now+10001,'ETHUSDT'),/FRANK_WS_OHLC/);
 assert.equal(SYMBOLS.length,5);
});
test('live disappearance, reappearance, independent close and later confirmation',()=>{
 const replay=bars=>{
  const b=bars.at(-1),t=b.time;
  const events=[];
  if(t===now&&b.close>100)events.push(event(now,'same'));
  if(t===now+2*STEP)events.push(event(now,'same','CONFIRMED',t));
  return {events};
 };
 const o=createObserver(prefix,'BTCUSDT',{replay});
 o.observe(p(now,10000,101,10),now+10001);
 o.observe(p(now,11000,99,11),now+11001);
 o.observe(p(now,12000,101,12),now+12001);
 o.close(row(now,101,103,97,13),now+STEP+7000);
 assert.equal(o.ledger.get('same').state,'UNRESOLVED');
 assert.equal(o.anchor,now+STEP);
 o.observe(p(now+STEP,10000,101,10),now+STEP+10001);
 o.close(row(now+STEP,101,103,97,13),now+2*STEP+7000);
 o.close(row(now+2*STEP,101,103,97,13),now+3*STEP+7000);
 assert.equal(o.ledger.get('same').resolvedAt,now+3*STEP+7000);
 assert.deepEqual(o.transitions.map(e=>e.kind),['APPEARED','DISAPPEARED','APPEARED','AT_CLOSE','CONFIRMED']);
 assert.equal(o.report().confirmed,1);assert.equal(o.report().uniqueProvisional,1);
});
test('native-only marker never counted as live; missing at close distinguished from observed disappearance',()=>{
 const replay=bars=>{const b=bars.at(-1);return {events:b.time===now?[event(now,b.close>100?'live':'native')]:[]}};
 const o=createObserver(prefix,'ETHUSDT',{replay});
 o.observe(p(now,10000,101,10),now+10001);
 o.close(row(now,99,103,97,13),now+STEP+7000);
 assert.equal(o.report().notAtClose,1);assert.equal(o.report().disappeared,0);
 assert.deepEqual(o.closures[0].closeOnlyMarkers,['native']);
 assert.equal(o.ledger.has('native'),false);
});
test('no future close, no cross-boundary stale or regressing snapshot, no mismatched native close',()=>{
 const o=createObserver(prefix,'SOLUSDT',{replay:()=>({events:[]})});
 o.observe(p(now,10000,101,10),now+10001);
 assert.throws(()=>o.observe(p(now,11000,101,9),now+11001),/FRANK_ROLL_REGRESSION/);
 assert.throws(()=>o.observe(p(now+STEP,10000,101,10),now+STEP+10001),/FRANK_ROLL_SCOPE/);
 assert.throws(()=>o.close(row(now),now+STEP-1),/FRANK_ROLL_CLOSE_TIME/);
 assert.throws(()=>o.close(row(now,101,101,99,9),now+STEP+5000),/FRANK_ROLL_CLOSE_MISMATCH/);
 assert.equal(o.anchor,now);
});
test('real Frank replay runs without substituting the indicator',()=>{
 const o=createObserver(prefix,'HYPEUSDT');
 o.observe(p(now,10000,101,10),now+10001);
 o.close(row(now,101,103,97,13),now+STEP+7000);
 assert.equal(o.report().observations,1);assert.equal(o.report().closedBars,1);
});

const sourceFixture=JSON.parse(readFileSync(new URL('./fixtures/frank-ws-rejected-155.json',import.meta.url),'utf8'));
for(const evidence of sourceFixture.evidence){
 test('archived real '+evidence.symbol+' rejects: previous close proves open-only envelope',()=>{
  let total=0;
  for(const group of evidence.groups){
   let previousDerived=null;
   for(const [ts,receivedAt,o,h,l,c,b,q] of group.frames){
    const msg={ch:'market_kline_15min',symbol:group.symbol,ts,data:{o,h,l,c,b,q}},raw=JSON.stringify(msg);
    assert.throws(()=>parseMarket(msg,receivedAt,group.symbol),/FRANK_WS_OHLC/);
    const result=parseMarket(msg,receivedAt,group.symbol,group.previous);
    assert.equal(result.row.time,group.anchor);
    assert.equal(result.row.open,group.previous.close);
    assert.equal(result.row.low,Number(o));assert.equal(result.row.high,Number(h));
    assert.equal(result.row.close,Number(c));assert.equal(result.row.volume,Number(b));
    assert.equal(result.normalization.reason,'PREVIOUS_CLOSE_CONFIRMS_OPEN_OUTSIDE_EXCHANGE_HL');
    assert.equal(result.normalization.original.low,Number(l));
    assert.equal(result.normalization.derived.low,Number(o));
    assert.equal(JSON.stringify(msg),raw);
    if(previousDerived){
     assert.ok(result.row.high>=previousDerived.high);
     assert.ok(result.row.low<=previousDerived.low);
     assert.ok(result.row.volume>=previousDerived.volume);
    }
    previousDerived=result.row;total++;
   }
  }
  assert.equal(total,evidence.symbol==='ETHUSDT'?18:137);
 });
}
test('no repair for unknown prior close, close outside range, stale time, invalid basic OHLC or nonconsecutive prior',()=>{
 const prev=row(now-STEP,100),base={ch:'market_kline_15min',symbol:'ETHUSDT',ts:now+10000,data:{o:'100',h:'103',l:'101',c:'102',b:'10'}};
 const parse=(m,p=prev,at=now+10001)=>parseMarket(m,at,'ETHUSDT',p);
 assert.equal(parse(base).row.low,100);
 const high={...base,data:{...base.data,h:'99',l:'97',c:'98'}};
 assert.equal(parse(high).row.high,100);
 assert.throws(()=>parse(base,{...prev,close:99.9999999}),/FRANK_WS_OHLC/);
 assert.throws(()=>parse(base,{...prev,time:now-2*STEP}),/FRANK_WS_OHLC/);
 assert.throws(()=>parse(base,null),/FRANK_WS_OHLC/);
 assert.throws(()=>parse({...base,data:{...base.data,c:'104'}}),/FRANK_WS_OHLC/);
 assert.throws(()=>parse({...base,data:{...base.data,b:'-1'}}),/FRANK_WS_OHLC/);
 assert.throws(()=>parse({...base,data:{...base.data,l:'104'}}),/FRANK_WS_OHLC/);
 assert.throws(()=>parse(base,prev,now+17000),/FRANK_WS_TIME_SCOPE/);
 assert.throws(()=>parse({...base,data:{...base.data,b:''}}),/FRANK_WS_PAYLOAD/);
 const good={...base,data:{...base.data,l:'99'}};
 assert.equal(parse(good).normalization,undefined);
});

test('lead times are measured from real observed appearances, original parity and exact confirmation candle',()=>{
 const replay=bars=>{
  const b=bars.at(-1),t=b.time;
  const events=[],confirmed=[];
  if(t===now&&b.close>100)events.push(event(now,'live'));
  if(t===now+2*STEP){
   events.push(event(now,'live','CONFIRMED',t));
   confirmed.push({anchorTime:now,time:t,side:'long',tag:'R+'});
  }
  return {events,confirmed};
 };
 const o=createObserver(prefix,'BTCUSDT',{replay});
 o.observe(p(now,10000,101,10),now+10001);
 o.observe(p(now,11000,99,11),now+11001);
 o.observe(p(now,12000,101,12),now+12001);
 o.close(row(now,101,103,97,13),now+STEP+7000);
 o.close(row(now+STEP,101,103,97,13),now+2*STEP+7000);
 o.close(row(now+2*STEP,101,103,97,13),now+3*STEP+7000);
 const report=o.report(),timing=report.confirmedTiming[0];
 assert.equal(report.confirmed,1);assert.equal(report.exactOriginalConfirmed,1);assert.equal(report.confirmedWithoutExactOriginal,0);
 assert.equal(timing.appearances,2);assert.equal(timing.resolvedAt,now+3*STEP+7000);
 assert.equal(timing.leadToAnchorCloseMs,STEP-10001);
 assert.equal(timing.leadToConfirmationCloseMs,3*STEP-10001);
 assert.equal(timing.lastAppearanceLeadToConfirmationCloseMs,3*STEP-12001);
 assert.equal(report.bars[0].maxGapMs,1000);
});
test('long-run coverage requires eight completed bars, next forming bar, full time and no unexplained data gaps',()=>{
 const start=now+80000,end=start+8*STEP;
 const bars=Array.from({length:9},(_,i)=>({anchor:now+i*STEP,observations:400,changed:399,maxGapMs:2500,firstAt:now+i*STEP+(i===0?80001:8000),lastAt:i===8?end-1000:now+(i+1)*STEP-6000}));
 assert.equal(assessLongCoverage(bars,start,end),true);
 assert.equal(assessLongCoverage(bars,start,end-1),false);
 assert.equal(assessLongCoverage(bars.slice(0,8),start,end),false);
 for(const patch of [{maxGapMs:21000},{firstAt:now+STEP+71000},{lastAt:now+2*STEP-21000},{observations:1},{changed:0}]){
  assert.equal(assessLongCoverage(bars.map((b,i)=>i===1?{...b,...patch}:b),start,end),false);
 }
});

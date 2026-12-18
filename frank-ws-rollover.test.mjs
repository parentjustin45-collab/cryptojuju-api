import test from 'node:test';
import assert from 'node:assert/strict';
import {createObserver,parseMarket,STEP,SYMBOLS} from './frank-ws-rollover.mjs';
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

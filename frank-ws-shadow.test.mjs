import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePush,subscription,CHANNEL,SYMBOL,captureWebSocket} from './frank-ws-shadow.mjs';
const anchor=1797375600000,t=anchor+100000;
const msg={ch:CHANNEL,symbol:SYMBOL,ts:t,data:{o:'100',h:'102',l:'99',c:'101',b:'12.5',q:'1262'}};
test('official subscription and push schema, base volume and strict candle boundary',()=>{assert.deepEqual(subscription(),{op:'subscribe',args:[{symbol:'BTCUSDT',ch:'market_kline_15min'}]});assert.deepEqual(parsePush(msg,t+20,anchor),{eventTime:t,row:{time:anchor,open:100,high:102,low:99,close:101,volume:12.5}});assert.equal(parsePush({...msg,ch:'mark_kline_15min'},t,anchor),null);assert.equal(parsePush({...msg,symbol:'ETHUSDT'},t,anchor),null);assert.throws(()=>parsePush(msg,t+6000,anchor),/FRANK_WS_TIME_SCOPE/);assert.throws(()=>parsePush({...msg,ts:anchor+100},anchor+100,anchor),/FRANK_WS_TIME_SCOPE/);assert.throws(()=>parsePush({...msg,data:{...msg.data,b:''}},t,anchor),/FRANK_WS_PAYLOAD/);assert.throws(()=>parsePush({...msg,data:{...msg.data,h:'98'}},t,anchor),/FRANK_WS_OHLC/);});
test('bounded public-only capture with immutable closed context and changed snapshots',async()=>{
 let clock=t;const step=900000;
 const fetchPage=async({symbol,interval,startTime,endTime})=>{assert.equal(symbol,SYMBOL);assert.equal(interval,'15m');return Array.from({length:(endTime-startTime)/step},(_,i)=>({time:startTime+i*step,open:100,high:102,low:99,close:101,volume:10}));};
 class Mock extends EventTarget{
  constructor(url){super();assert.equal(url,'wss://fapi.bitunix.com/public/');queueMicrotask(()=>this.dispatchEvent(new Event('open')));}
  send(raw){assert.deepEqual(JSON.parse(raw),subscription());queueMicrotask(()=>{for(let i=0;i<3;i++){clock=t+i*500;this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({...msg,ts:clock,data:{...msg.data,c:String(101+i*.1),b:String(12.5+i)}})}));}this.dispatchEvent(new Event('close'));});}
  close(){}
 }
 const {report,evidence}=await captureWebSocket({fetchPage,now:()=>clock,Socket:Mock,durationMs:5000});assert.equal(report.status,'FRANK_WS_LIVE_VERIFIED');assert.equal(report.observations,3);assert.equal(report.changedSnapshots,2);assert.equal(report.tickTested,false);assert.equal(evidence.closedA.length,492);
});

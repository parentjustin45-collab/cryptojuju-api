import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {once} from 'node:events';import express from 'express';import pg from 'pg';import {createReviewIngress,probeReviewStore} from './call-review-ingress.mjs';import {VERSION,INDICATORS} from './call-review-contract.mjs';
const secret='a'.repeat(64),now=Date.now(),t=Math.floor(now/900000)*900-900;
const record={protocol:VERSION,id:randomUUID(),buildSha256:'273babf30d1fc4b8e5b04871eeb90f78ccc2403a4c36fb1c60d407bd7e3d165c',exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'15m',indicator:'vector',indicatorVersion:INDICATORS.vector,direction:'LONG',rating:'excellent',original:{time:t,open:100,high:102,low:99,close:101,volume:1},desired:null,createdAt:now,comment:'fixture'};
test('PostgreSQL18 durable receipt, duplicate, conflict, scope and auth', {skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 const pool=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2}),legacy=express();legacy.get('/healthz',(_q,r)=>r.json({ok:true}));
 const ingress=createReviewIngress(express,legacy,{pool,secret,clock:()=>now});assert.equal(ingress.enabled,true);
 const server=ingress.app.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const send=(body,headers={},method='POST',path='/internal/beta/call-review')=>fetch(base+path,{method,headers:{authorization:'Bearer '+secret,'content-type':'application/json',...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})});
 try{
  const body={actor:'operator',record};
  assert.equal((await send(body)).status,503);
  const p=await ingress.prepare();assert.equal(p.rollbackVerified,true);assert.equal(p.permanentTestRows,0);
  assert.equal((await send(body,{authorization:'Bearer '+'b'.repeat(64)})).status,401);
  assert.equal((await send(body,{origin:'https://evil.example'})).status,403);
  assert.equal((await send(body,{},'GET')).status,405);
  assert.equal((await send({...body,actor:'probe_rollback'})).status,400);
  assert.equal((await send({...body,record:{...record,buildSha256:'f'.repeat(64)}})).status,400);
  assert.equal((await send({...body,record:{...record,comment:'x'.repeat(9000)}})).status,413);
  const first=await send(body);assert.equal(first.status,201);const r=await first.json();assert.equal(r.stored,true);assert.equal(r.id,record.id);assert.equal(r.status,'PENDING_REVIEW');
  const second=await send(body);assert.equal(second.status,200);const s=await second.json();assert.equal(s.duplicate,true);assert.equal(s.payloadSha256,r.payloadSha256);
  assert.equal((await send({...body,actor:'other'})).status,409);assert.equal((await send({...body,record:{...record,comment:'different'}})).status,409);
  const q=await pool.query('SELECT count(*)::int AS n FROM cj_human_call_reviews WHERE id=$1',[record.id]);assert.equal(q.rows[0].n,1);
  assert.equal((await fetch(base+'/healthz')).status,200);
  console.log('CJ_CALL_REVIEW_POSTGRES_FIXTURE '+JSON.stringify({stored:1,duplicate:true,conflict:true,rollbackProbe:true,legacyHealthy:true}));
 }finally{await new Promise(r=>server.close(r));await pool.end();}
});
test('missing service token disables ingress',()=>{const app=express();assert.equal(createReviewIngress(express,app,{pool:{},secret:''}).app,app)});

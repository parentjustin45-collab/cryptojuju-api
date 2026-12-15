import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createCjiIngress,readCji,CJI_PATH} from './cji-private-readout.mjs';
import {createHealthIngress,PATH} from './atelier-private-health.mjs';
const secret='b'.repeat(64),old='a'.repeat(64),now=Date.UTC(2026,11,11);
const mock=({role='cji_readout_login',present=true,fail=false}={})=>{
 const sql=[];let released=false;
 const db={query:async q=>{sql.push(q);
  if(q.includes('current_user'))return {rows:[{role,reader:true}]};
  if(q.includes('pg_database_size'))return {rows:[{bytes:'3664549567',sources:present,runs:present,events:present,observations:present}]};
  if(q.includes('count(*)')){if(fail)throw Error('private detail');return {rows:[{sources:'2',event_versions:'15',observation_versions:'5',failed_runs:'0',successful_runs:'2'}]}}
  return {rows:[]};
 },release:()=>{released=true}};
 return {pool:{connect:async()=>db},sql,released:()=>released};
};
test('fixed read-only transaction, bounded queries and aggregate data only',async()=>{
 const m=mock();const r=await readCji(m.pool,now);
 assert.equal(r.counts.event_versions,15);assert.equal(r.counts.observation_versions,5);
 assert.equal(r.dbBytes,3664549567);assert.equal(r.readOnly,true);
 assert.equal(m.sql[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(m.sql.at(-1),'COMMIT');assert.ok(m.released());
 assert.ok(m.sql.every(s=>!(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/i.test(s))));
});
test('missing schema is unknown, not zero',async()=>{
 const m=mock({present:false});const r=await readCji(m.pool,now);
 assert.equal(r.counts,null);assert.equal(r.tables.events,false);
 assert.ok(!m.sql.some(q=>q.includes('count(*)')));
});
test('wrong login and failure roll back and release',async()=>{
 for(const opts of [{role:'owner'},{fail:true}]){
  const m=mock(opts);await assert.rejects(readCji(m.pool,now));
  assert.equal(m.sql.at(-1),'ROLLBACK');assert.ok(m.released());
 }
});
test('disabled returns identical legacy app; enabled preserves existing health and public routes',async()=>{
 const legacy=express();legacy.get('/ping',(_q,res)=>res.json({legacy:true}));
 const previous=createHealthIngress(express,legacy,{pool:{},secret:old,clock:()=>now,read:async()=>({old:true})}).app;
 assert.equal(createCjiIngress(express,previous,{pool:{},secret}).app,previous);
 assert.equal(createCjiIngress(express,previous,{pool:{},secret:'bad',enabled:true}).app,previous);
 let reads=0;
 const app=createCjiIngress(express,previous,{pool:{},secret,enabled:true,clock:()=>now,read:async()=>{reads++;return {cji:true}}}).app;
 const server=app.listen(0,'127.0.0.1');
 try{
  await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
  const headers={authorization:'Bearer '+secret};const oldHeaders={authorization:'Bearer '+old};
  assert.deepEqual(await (await fetch(base+'/ping')).json(),{legacy:true});
  assert.deepEqual(await (await fetch(base+PATH,{headers:oldHeaders})).json(),{old:true});
  assert.equal((await fetch(base+PATH,{headers})).status,401);
  assert.equal((await fetch(base+CJI_PATH)).status,401);
  assert.equal((await fetch(base+CJI_PATH,{headers:oldHeaders})).status,401);
  assert.equal((await fetch(base+CJI_PATH+'?sql=x',{headers})).status,401);
  assert.equal((await fetch(base+CJI_PATH,{headers:{...headers,origin:'https://example.com'}})).status,401);
  assert.equal((await fetch(base+CJI_PATH,{method:'POST',headers})).status,405);
  assert.equal(reads,0);
  const r=await fetch(base+CJI_PATH,{headers});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(await r.json(),{cji:true});
  for(let i=0;i<3;i++)assert.equal((await fetch(base+CJI_PATH,{headers})).status,200);
  assert.equal((await fetch(base+CJI_PATH,{headers})).status,429);
  assert.equal(reads,4);
  assert.deepEqual(await (await fetch(base+PATH,{headers:oldHeaders})).json(),{old:true});
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
});
test('new route failure does not expose SQL errors or break legacy',async()=>{
 const legacy=express();legacy.get('/ping',(_q,res)=>res.send('ok'));
 const app=createCjiIngress(express,legacy,{pool:{},secret,enabled:true,read:async()=>{throw Error('private SQL')}}).app;
 const server=app.listen(0,'127.0.0.1');
 try{await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 const r=await fetch(base+CJI_PATH,{headers:{authorization:'Bearer '+secret}});
 assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'CJI_READOUT_UNAVAILABLE'});
 assert.equal(await (await fetch(base+'/ping')).text(),'ok');
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {readCji} from './cji-private-readout.mjs';
test('PostgreSQL 18 real restricted readout',async()=>{
 const dsn=process.env.CJ_TEST_POSTGRES_URL;
 assert.ok(dsn,'disposable database required');
 const owner=new pg.Pool({connectionString:dsn,max:1});
 let reader;
 try{
  assert.equal((await owner.query('SELECT current_database() AS n')).rows[0].n,'cji_gateway_test');
  await owner.query(`CREATE ROLE cji_reader NOLOGIN;
   CREATE ROLE cji_readout_login LOGIN PASSWORD 'disposable-reader-only' IN ROLE cji_reader;
   CREATE SCHEMA cji;
   CREATE TABLE cji.sources(id int);
   CREATE TABLE cji.collection_runs(status text);
   CREATE TABLE cji.event_versions(id int);
   CREATE TABLE cji.observation_versions(id int);
   INSERT INTO cji.sources VALUES(1),(2);
   INSERT INTO cji.collection_runs VALUES('success'),('error');
   INSERT INTO cji.event_versions VALUES(1),(2);
   INSERT INTO cji.observation_versions VALUES(1);
   CREATE SCHEMA charts_private_fixture;
   CREATE TABLE charts_private_fixture.protected(id int);
   REVOKE ALL ON SCHEMA cji,charts_private_fixture FROM PUBLIC;
   GRANT USAGE ON SCHEMA cji TO cji_reader;
   GRANT SELECT ON ALL TABLES IN SCHEMA cji TO cji_reader;`);
  const url=new URL(dsn);url.username='cji_readout_login';url.password='disposable-reader-only';
  reader=new pg.Pool({connectionString:url.toString(),max:1});
  const r=await readCji(reader);
  assert.deepEqual(r.counts,{sources:2,event_versions:2,observation_versions:1,failed_runs:1,successful_runs:1});
  assert.ok(r.dbBytes>0);
  await assert.rejects(reader.query('DELETE FROM cji.event_versions'),{code:'42501'});
  await assert.rejects(reader.query('SELECT * FROM charts_private_fixture.protected'),{code:'42501'});
  await assert.rejects(readCji(owner),/CJI_ROLE_REQUIRED/);
  console.log('CJI_REAL_PG_PASS counts, write denial, private schema denial, owner rejection');
 }finally{if(reader)await reader.end();await owner.end()}
});

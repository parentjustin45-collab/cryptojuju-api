import assert from 'node:assert/strict';
import pg from 'pg';import fs from 'node:fs';
import {restorePilot,validateComparison,remaining,runCandidateCampaign} from './binance-candidate-campaign.mjs';
const p=JSON.parse(fs.readFileSync('research/binance-candidate-pilot-receipts-2026-12-07.json'));
const inv=JSON.parse(fs.readFileSync('research/binance-baseline-receipts-2026-12-07.json'));
const key=x=>x.symbol+'|'+x.timeframe;
const seeds=p.map(restorePilot);
assert.equal(seeds.length,2);
for(const r of seeds)validateComparison(r,inv.cases.find(e=>key(e)===key(r)));
assert.equal(remaining(new Set(seeds.map(key))).length,73);
assert.throws(()=>restorePilot({...p[0],receipt:{...p[0].receipt,reportSha256:'0'.repeat(64)}}),/CANDIDATE_PILOT_HASH/);
assert.equal((await runCandidateCampaign(null)).status,'CANDIDATE_CAMPAIGN_DISABLED');
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});
try{
 // No production source data in isolated test. Two exact pilots should persist,
 // then new replay must reject missing baseline rather than invent results.
 await db.query("CREATE TABLE cj_binance_baseline_reports(id char(64),protocol text,symbol text,timeframe text,start_ms bigint,end_ms bigint,report_sha char(64),source_sequence_sha char(64),raw_bytes integer,report_gzip bytea)");
 for(let i=0;i<2;i++){
  await assert.rejects(runCandidateCampaign(db,{approved:true}),/CANDIDATE_BASELINE_MISSING/);
  const q=await db.query("SELECT symbol,timeframe,trim(report_sha) AS sha,origin FROM cj_binance_candidate_comparisons ORDER BY timeframe");
  assert.equal(q.rowCount,2);
  for(const x of q.rows){assert.equal(x.origin,'ARCHIVED_PILOT');assert.equal(x.sha,seeds.find(r=>key(r)===key(x)).reportSha256);}
 }
 const c=await db.connect();try{await c.query("SELECT pg_advisory_lock(19428061,20261207)");assert.equal((await runCandidateCampaign(db,{approved:true})).status,'CANDIDATE_BUSY');}finally{await c.query("SELECT pg_advisory_unlock(19428061,20261207)");c.release();}
 console.log('CJ_CANDIDATE_CAMPAIGN_PG_PASS exact two archived pilot hashes, 73 remaining, no duplicate inserts, missing-source rejection, advisory lock');
}finally{await db.end();}

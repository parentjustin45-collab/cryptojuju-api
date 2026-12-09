#!/usr/bin/env bash
set -euo pipefail
# Synthetic DB only; never use a production URL or B2 credentials.
network=cj-guardian-ci
db=cj-guardian-fixture
image=cj-guardian:test
cleanup(){ docker rm -f "$db" >/dev/null 2>&1 || true; docker network rm "$network" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker build -f Dockerfile.backup -t "$image" .
docker network create "$network"
docker run -d --name "$db" --network "$network" -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=source_db postgres:18-bookworm >/dev/null
for attempt in $(seq 1 45); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d source_db >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec -i "$db" psql -v ON_ERROR_STOP=1 -U postgres -d source_db <<'SQL'
CREATE SCHEMA research;
CREATE TABLE research.candles (id integer PRIMARY KEY, payload bytea NOT NULL, price numeric NOT NULL);
INSERT INTO research.candles SELECT i,decode(md5(i::text),'hex'),i*1.25 FROM generate_series(1,2048) i;
CREATE TABLE research.annotations (id integer PRIMARY KEY, candle integer REFERENCES research.candles(id), note text NOT NULL);
INSERT INTO research.annotations VALUES (1,2048,'synthetic review');
CREATE SEQUENCE research.receipt_seq START 91;
SELECT nextval('research.receipt_seq');
CREATE DATABASE restored_db;
SQL
docker run --rm --network "$network" --entrypoint node -e DATABASE_URL=postgresql://postgres:fixture-only@cj-guardian-fixture:5432/source_db "$image" --input-type=module -e '
import {createDump} from "/app/backup-guardian.mjs";
import {execFileSync} from "node:child_process";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const dir=await mkdtemp(join(tmpdir(),"cj-fixture-")),path=join(dir,"synthetic.dump");
try {
 const r=await createDump(path);
 if(!r.archiveListVerified||r.pgMajor!==18) throw Error("ARCHIVE_METADATA");
 const env={...process.env,PGDATABASE:"restored_db",PGHOST:"cj-guardian-fixture",PGUSER:"postgres",PGPASSWORD:"fixture-only"};
 execFileSync("pg_restore",["--exit-on-error","--no-password","--dbname=restored_db",path],{env:{...env,PGHOST:"cj-guardian-fixture",PGUSER:"postgres",PGPASSWORD:"fixture-only"},stdio:"inherit"});
 const check=execFileSync("psql",["-X","-At","-v","ON_ERROR_STOP=1","-c","SELECT count(*)::text || chr(124) || sum(price)::text || chr(124) || count(DISTINCT payload)::text FROM research.candles; SELECT note FROM research.annotations; SELECT last_value FROM research.receipt_seq;"],{env,encoding:"utf8"}).trim();
 if(check!=="2048|2622720.00|2048\nsynthetic review\n91") throw Error("RESTORE_CONTENT_MISMATCH");
 console.log("CJ_SYNTHETIC_POSTGRES18_RESTORE_VERIFIED");
} finally {await rm(dir,{recursive:true,force:true});}
'

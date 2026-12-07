/* Read-only, descriptive quality audit of the 75 immutable Binance reports.
 * No feature export, no tuning, no candidate generation, no public route.
 */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
const sha=x=>createHash('sha256').update(x).digest('hex');
const need=(x,m)=>{if(!x)throw Error(m)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const CH=['vector','momentum','speed','cipher','frank_cross','frank_divergence'],TF=['1d','4h','1h','30m','15m'];
const fields=['events','warmupExcluded','edgeExcluded','eligible','early','onPivot','late','redundant','outsidePivot','pivots','missed','boundaryPivots'];
const manifest=JSON.parse(await readFile(new URL('./research/binance-baseline-receipts-2026-12-07.json',import.meta.url)));
const plan=JSON.parse(await readFile(new URL('./vendor/cryptojuju-charts/backtest/research/binance-15-baseline-campaign-plan-2026-12-06.json',import.meta.url)));
const key=x=>x.symbol+'|'+x.timeframe;
const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0);
const blank=()=>Object.fromEntries(fields.map(f=>[f,0]));
const add=(a,b)=>{for(const f of fields)a[f]+=b[f];};
const metrics=z=>{const matched=z.early+z.onPivot+z.late,usable=z.pivots-z.boundaryPivots;return {...z,matched,matchPct:z.eligible?100*matched/z.eligible:null,pivotCoveragePct:usable?100*matched/usable:null};};
export function verifyReport(row,e,c){
 need(row.symbol===e.symbol&&row.timeframe===e.timeframe&&row.protocol===e.protocol&&row.sha===e.reportSha256&&row.seq===e.sourceSequenceSha256&&Number(row.start_ms)===c.startMs&&Number(row.end_ms)===c.endMs,'QUALITY_ROW_IDENTITY');
 const raw=gunzipSync(row.report_gzip,{maxOutputLength:16*1048576});
 need(raw.length===Number(row.raw_bytes)&&sha(raw)===row.sha,'QUALITY_REPORT_SHA');
 const p=JSON.parse(raw);need(p.id===row.id&&p.protocol===e.protocol&&p.symbol===e.symbol&&p.timeframe===e.timeframe&&p.exchange==='BINANCE_UM'&&p.status==='BINANCE_FROZEN_BASELINE_VERIFIED'&&p.bars===e.bars&&p.startMs===c.startMs&&p.endMs===c.endMs&&p.sourceSequenceSha256===e.sourceSequenceSha256&&p.noTrading===true&&p.noPromotion===true&&p.noTuning===true&&p.noTrainingExport===true&&p.noSyntheticBars===true&&p.indicatorCount===5&&p.warmupBars===480&&p.pages.length===e.pages,'QUALITY_REPORT_SCOPE');
 const q=p.pivots;
 need(q.status==='ORIGINAL_PIVOT_COUNTS_VERIFIED'&&q.noTrainingExport===true&&q.spec.version==='CJ_PIVOT_DIAGNOSTICS_V1'&&q.spec.radius===3&&q.spec.prominenceBars===12&&q.spec.atrPeriod===14&&q.spec.prominenceAtr===2&&q.spec.matchBars===3&&q.spec.segmentWarmup===480&&q.spec.eventEdgeBars===18&&q.spec.pivotMissEdgeBars===21,'QUALITY_PIVOT_SPEC');
 need(Object.keys(q.channels).length===6&&Object.keys(p.counts).length===6,'QUALITY_CHANNEL_SCOPE');
 for(const ch of CH){const z=q.channels[ch];need(z&&fields.every(f=>Number.isSafeInteger(z[f])&&z[f]>=0)&&z.events===p.counts[ch]&&z.events===e.counts[ch]&&hex(p.eventSha256[ch]),'QUALITY_CHANNEL_COUNT');
  need(z.events===z.warmupExcluded+z.edgeExcluded+z.eligible&&z.eligible===z.early+z.onPivot+z.late+z.redundant+z.outsidePivot&&z.pivots===z.early+z.onPivot+z.late+z.missed+z.boundaryPivots,'QUALITY_RECONCILIATION');
 }
 need(CH.every(ch=>q.channels[ch].pivots===q.channels.vector.pivots),'QUALITY_PIVOT_UNIVERSE');
 need(sum(p.pages,x=>x.events)===sum(CH,ch=>e.counts[ch])&&p.pages.every(x=>hex(x.sha)&&typeof x.archiveKey==='string'&&Number.isSafeInteger(x.rawBytes)&&x.rawBytes>0&&Number.isSafeInteger(x.events)&&x.events>=0),'QUALITY_PAGE_MANIFEST');
 return p;
}
export function aggregateQuality(reports){
 const groups=Object.fromEntries(TF.map(tf=>[tf,{pairs:0,bars:0,channels:Object.fromEntries(CH.map(ch=>[ch,blank()]))}]));
 const totals=Object.fromEntries(CH.map(ch=>[ch,blank()]));
 for(const p of reports){const g=groups[p.timeframe];need(g,'QUALITY_TF');g.pairs++;g.bars+=p.bars;for(const ch of CH){add(g.channels[ch],p.pivots.channels[ch]);add(totals[ch],p.pivots.channels[ch]);}}
 for(const g of Object.values(groups))g.channels=Object.fromEntries(CH.map(ch=>[ch,metrics(g.channels[ch])]));
 return {pairs:reports.length,bars:sum(reports,p=>p.bars),signals:sum(CH,ch=>totals[ch].events),byTimeframe:groups,allChannels:Object.fromEntries(CH.map(ch=>[ch,metrics(totals[ch])]))};
}
export async function readBaselineQuality(pool,{expected=manifest,cases=plan.cases}={}){
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const c=new Map(cases.map(x=>[key(x),x])),e=new Map(expected.cases.map(x=>[key(x),x]));
  need(c.size===cases.length&&e.size===expected.caseCount&&e.size===c.size,'QUALITY_MANIFEST_SCOPE');
  const rows=await client.query("SELECT trim(id) AS id,protocol,symbol,timeframe,start_ms,end_ms,trim(report_sha) AS sha,trim(source_sequence_sha) AS seq,raw_bytes,report_gzip FROM cj_binance_baseline_reports WHERE protocol IN ('CJ_BINANCE_FROZEN_BASELINE_PILOT_V1_20261206','CJ_BINANCE_FROZEN_BASELINE_CAMPAIGN_V1_20261206') ORDER BY symbol,timeframe");
  need(rows.rowCount===e.size&&new Set(rows.rows.map(key)).size===e.size,'QUALITY_REPORT_SET');
  const reports=[];
  for(const row of rows.rows){
   const k=key(row);need(c.has(k)&&e.has(k),'QUALITY_UNKNOWN_CASE');const p=verifyReport(row,e.get(k),c.get(k));
   const pages=await client.query("SELECT page_no,archive_key,trim(page_sha) AS sha,raw_bytes,events FROM cj_binance_baseline_signal_pages WHERE id=$1 ORDER BY page_no",[row.id]);
   need(pages.rowCount===p.pages.length&&pages.rows.every((x,i)=>x.page_no===i&&x.archive_key===p.pages[i].archiveKey&&x.sha===p.pages[i].sha&&Number(x.raw_bytes)===p.pages[i].rawBytes&&Number(x.events)===p.pages[i].events),'QUALITY_PAGE_RECEIPTS');
   // Only aggregate report diagnostics, never decompress/export individual call features.
   reports.push({symbol:p.symbol,timeframe:p.timeframe,bars:p.bars,pivots:p.pivots});
  }
  const result=aggregateQuality(reports);
  need(result.bars===expected.barCount&&result.signals===expected.signalCount,'QUALITY_TOTALS');
  await client.query('COMMIT');
  return {status:'BINANCE_BASELINE_QUALITY_VERIFIED',protocol:'CJ_BASELINE_QUALITY_DESCRIPTIVE_V1',...result,reportReceiptsVerified:reports.length,signalPageMetadataVerified:true,readOnly:true,noTrainingExport:true,noTuning:true,noTrading:true,noPromotion:true,limitations:'Retrospective pivot match within +/-3 bars, not trade profitability. Frank crosses and divergences separate; outsidePivot is not necessarily a bad trade. Full-period descriptive statistics, not eligible for candidate training or selection.'};
 }catch(e){try{await client.query('ROLLBACK')}catch{}throw e;}finally{client.release();}
}

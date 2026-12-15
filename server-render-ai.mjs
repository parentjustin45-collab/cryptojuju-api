/**
 * Render dev-only API entrypoint. The legacy server.js is unchanged.
 * No agents start without explicit CJ_AGENT_RUNTIME_ENABLED=1.
 * Optional DB readiness probe is read-only and suppresses all credentials.
 */
import {startCombinedServer,createIntegratedApp} from './vendor/cryptojuju-charts/backtest/agents/render/integrated-api.mjs';
import {registerLegacyImport} from './legacy-import.mjs';
import express from 'express';
import pg from 'pg';
import {main as startResearch} from './vendor/cryptojuju-charts/backtest/agents/render/supervisor.mjs';
import {runCandidateCampaign} from './binance-candidate-campaign.mjs';
import {createReviewIngress} from './call-review-ingress.mjs';
import {createHealthIngress} from './atelier-private-health.mjs';
import {forceInactive,stageApprovedSequence} from './segmented-pilot-inactive.mjs';
import {runExpansionPreflight} from './vendor/cryptojuju-charts/backtest/agents/render/historical-expansion-preflight.mjs';
import {approveAutoExpansion} from './auto-expansion-approval.mjs';
import {ETH_PROOF} from './vendor/cryptojuju-charts/backtest/agents/render/historical-auto-expansion.mjs';
import {verifyCompletedDailyPilot} from './vendor/cryptojuju-charts/backtest/agents/render/historical-segmented-missions.mjs';
console.log('CJ_SEGMENTED_PILOT_INTERLOCK '+JSON.stringify(forceInactive(process.env,process.versions.node)));
import {probeDatabase} from './vendor/cryptojuju-charts/backtest/agents/render/db-readiness.mjs';

// Render PostgreSQL disk independently confirmed at 10 GB on 2026-11-27.
// Decimal GB is deliberately conservative even if provisioned storage is binary.
process.env.CJ_ARCHIVE_DISK_BUDGET_BYTES='10000000000';
console.log('CJ_STORAGE_POLICY '+JSON.stringify({configuredBudgetBytes:10000000000,thresholdBytes:7000000000,logicalOnly:true}));
// Approved 2026-11-27: bounded, research-only tasks; no live trading.
process.env.CJ_OLDER_HISTORY_ENABLED=process.env.CJ_OLDER_HISTORY_ENABLED??'1';
// Approved listing-adjusted Bitunix extension, only unused existing older slots.
process.env.CJ_BITUNIX_OLDER_EXPANSION_ENABLED=process.env.CJ_BITUNIX_OLDER_EXPANSION_ENABLED??'1';
// Approved cohort 3, reuses regular collection slots only; admission checks existing cohort and storage.
process.env.CJ_BITUNIX_COHORT3_ENABLED=process.env.CJ_BITUNIX_COHORT3_ENABLED??'1';
// Exact reviewed DOGE retry only, existing lease and collection slots.
process.env.CJ_DOGE_TARGETED_REPAIR_ENABLED=process.env.CJ_DOGE_TARGETED_REPAIR_ENABLED??'1';
process.env.CJ_AUTONOMOUS_EXPERIMENTS_ENABLED=process.env.CJ_AUTONOMOUS_EXPERIMENTS_ENABLED??'1';
// Approved independent Binance public archive ingestion; no orders.
process.env.CJ_BINANCE_ARCHIVES_ENABLED=process.env.CJ_BINANCE_ARCHIVES_ENABLED??'1';
// Approved 2026-12-01: separate five-token archive protocol, bounded existing idle slots.
process.env.CJ_BINANCE_EXPANSION_ENABLED=process.env.CJ_BINANCE_EXPANSION_ENABLED??'1';
process.env.CJ_XRP_COMPOSITE_REPAIR_ENABLED=process.env.CJ_XRP_COMPOSITE_REPAIR_ENABLED??'1';
// Approved bounded evidence-driven follow-up research, no paid model or promotion.
process.env.CJ_ADAPTIVE_RESEARCH_ENABLED=process.env.CJ_ADAPTIVE_RESEARCH_ENABLED??'1';
// Level 4 remains off by default; explicit deployment flags gate paid evidence-only pilot.
process.env.CJ_LLM_RESEARCH_ENABLED=process.env.CJ_LLM_RESEARCH_ENABLED??'0';
process.env.CJ_LLM_EVIDENCE_EXPORT_APPROVED=process.env.CJ_LLM_EVIDENCE_EXPORT_APPROVED??'0';
process.env.CJ_LLM_DRY_RUN_ENABLED=process.env.CJ_LLM_DRY_RUN_ENABLED??'1';
await startCombinedServer({createApp:async()=>{
  const combined=await createIntegratedApp();
  // Optional narrow write service; no DB credentials ever reach the beta.
  if(/^[a-f0-9]{64}$/.test(process.env.CJ_CALL_REVIEW_SERVICE_SECRET||'')&&process.env.DATABASE_URL){
    const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:3000,statement_timeout:5000,application_name:'cj_human_call_review'});
    const intake=createReviewIngress(express,combined.app,{pool,secret:process.env.CJ_CALL_REVIEW_SERVICE_SECRET});
    combined.app=intake.app;
    void intake.prepare().then(p=>console.log('CJ_CALL_REVIEW_STORE '+JSON.stringify(p))).catch(()=>console.error('CJ_CALL_REVIEW_STORE {"status":"BLOCKED","code":"SCHEMA_OR_PROBE_FAILED"}'));
  }else console.log('CJ_CALL_REVIEW_STORE {"status":"DISABLED"}');

  // Private read-only health access; deliberately separate credential and pool.
  if(/^[a-f0-9]{64}$/.test(process.env.CJ_HEALTH_READ_SECRET||'')&&process.env.DATABASE_URL){
    const healthPool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:2000,statement_timeout:3000,idleTimeoutMillis:10000,application_name:'cj_private_health'});
    const health=createHealthIngress(express,combined.app,{pool:healthPool,secret:process.env.CJ_HEALTH_READ_SECRET});
    combined.app=health.app;
    console.log('CJ_PRIVATE_HEALTH {"status":"AUTHENTICATED_ROUTE_CONFIGURED"}');
  }
  if(process.env.CJI_READOUT_ENABLED==='1'&&/^[a-f0-9]{64}$/.test(process.env.CJI_READOUT_SECRET||'')&&process.env.CJI_READOUT_DSN&&process.env.CJI_READOUT_DSN!==process.env.DATABASE_URL&&process.env.CJI_READOUT_SECRET!==process.env.CJ_HEALTH_READ_SECRET&&process.env.CJI_READOUT_SECRET!==process.env.CJ_CALL_REVIEW_SERVICE_SECRET){
    try{
      const {createCjiIngress}=await import('./cji-private-readout.mjs');
      const cjiPool=new pg.Pool({connectionString:process.env.CJI_READOUT_DSN,max:1,connectionTimeoutMillis:1500,statement_timeout:2000,idleTimeoutMillis:5000,application_name:'cji_private_readout'});
      cjiPool.on('error',()=>console.error('CJI_READOUT {"status":"POOL_ERROR"}'));
      combined.app=createCjiIngress(express,combined.app,{pool:cjiPool,secret:process.env.CJI_READOUT_SECRET,enabled:true}).app;
    }catch{console.error('CJI_READOUT {"status":"DISABLED_INIT_ERROR"}');}
  }
  // Historical migration completed on 2026-11-24. Closed by default.
  // Reopening requires an explicit environment flag and a redeploy.
  if(process.env.CJ_LEGACY_IMPORT_ENABLED==='1')
    registerLegacyImport(combined.app,express);
  // One read-only preflight per instance before the existing supervisor starts.
  // Read back completed 4h archives only. Handoff at the existing idle slot.
  // No public route, no additional scheduler. Preserve normal agent startup on failure.
  let mismatchDiagnosticDone=false,postArchivePreflightDone=false,postArchiveTurn=true,postArchiveSignaturesDone=false,signatureTurn=false,learningPilotDone=false,learningPilotAttempted=false,learningFullDone=false,fourTurn=false,fourDone=false;
  const originalStart=combined.startAgents;
  combined.startAgents=async()=>{
    try{
      const result=await runExpansionPreflight({exchange:'BITUNIX',symbol:'ETHUSDT',timeframe:'1d',segmentIndex:0,prepare:db=>verifyCompletedDailyPilot(db,ETH_PROOF,{symbol:'ETHUSDT',timeframe:'1d',segmentIndex:0,bars:877})});
      console.log('CJ_ETH_DAILY_CLOSURE '+JSON.stringify(result));
      console.log('CJ_SEGMENT_AUTO_EXPANSION '+JSON.stringify(approveAutoExpansion(process.env,result)));
    }catch{console.error('CJ_SEGMENT_AUTO_EXPANSION {"status":"PREFLIGHT_BLOCKED","code":"STARTUP_PREFLIGHT_FAILED"}');}
    let atom15Terminal=false,atom15LastAttempt=0,atom30Terminal=false,atom30LastAttempt=0;
    let nativeAutoAt=0,dot15Done=false,dot15At=0,retryReadoutAt=0,synthesisDone=false,synthesisAt=0,v6SelectionDone=false,v6SelectionAt=0,v6CampaignDone=false,v6CampaignAt=0,v6ReviewDone=false,v6ReviewAt=0,momentumHoldoutDone=false,momentumHoldoutAt=0,speedAttributionDone=false,speedAttributionAt=0,vectorTimingDone=false,vectorTimingAt=0,frankLifecycleDone=false,frankLifecycleAt=0;
    let remainingNativeDone=false,remainingCompositeDone=false,remainingNativeAt=0,remainingCompositeAt=0;
    return originalStart({researchStarter:()=>startResearch({afterBaselineComplete:async db=>{
      if(Date.now()-retryReadoutAt>=3600000){
        retryReadoutAt=Date.now();
        try{const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          console.log('CJ_BITUNIX_RETRY_READOUT '+JSON.stringify(await readRetrySnapshot(db)));
        }catch(e){console.error('CJ_BITUNIX_RETRY_READOUT {"status":"UNAVAILABLE","readOnly":true}');}
      }
      if(!remainingNativeDone&&Date.now()-remainingNativeAt>=3600000){
        remainingNativeAt=Date.now();
        try{const {runAtomSecond15Repair}=await import('./atom-second15-targeted-repair.mjs');
          const r=await runAtomSecond15Repair(db);console.log('CJ_ATOM_SECOND15_REPAIR '+JSON.stringify(r));
          remainingNativeDone=['ATOM_SECOND15_CANONICAL_VERIFIED','ATOM_SECOND15_ALREADY_VERIFIED'].includes(r.status);
        }catch(e){console.error('CJ_ATOM_SECOND15_REPAIR '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'ATOM_SECOND15_FAILED',noTrading:true}));}
      }
      if(!remainingCompositeDone&&Date.now()-remainingCompositeAt>=3600000){
        remainingCompositeAt=Date.now();
        try{const {runAtomNew15Repair}=await import('./atom-new15-composite-repair.mjs');
          const r=await runAtomNew15Repair(db);console.log('CJ_ATOM_NEW15_REPAIR '+JSON.stringify(r));
          remainingCompositeDone=['ATOM_NEW15_COMPOSITE_CANONICAL_VERIFIED','ATOM_NEW15_ALREADY_VERIFIED'].includes(r.status);
        }catch(e){console.error('CJ_ATOM_NEW15_REPAIR '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'ATOM_NEW15_FAILED',noTrading:true}));}
      }
      if(!atom15Terminal&&Date.now()-atom15LastAttempt>=3600000){
        atom15LastAttempt=Date.now();
        try{const {runAtom15Repair}=await import('./atom-15m-targeted-repair.mjs');
          const p=await runAtom15Repair(db);console.log('CJ_ATOM15_REPAIR '+JSON.stringify(p));
          atom15Terminal=['ATOM15_CANONICAL_VERIFIED','ATOM15_ALREADY_VERIFIED'].includes(p.status);
        }catch(e){console.error('CJ_ATOM15_REPAIR '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'ATOM15_FAILED',noTrading:true}));}
      }
      if(atom15Terminal&&!atom30Terminal&&Date.now()-atom30LastAttempt>=3600000){
        atom30LastAttempt=Date.now();
        try{const {runAtom30Repair}=await import('./atom-30m-composite-repair.mjs');
          const p=await runAtom30Repair(db);console.log('CJ_ATOM30_REPAIR '+JSON.stringify(p));
          atom30Terminal=['ATOM30_COMPOSITE_CANONICAL_VERIFIED','ATOM30_ALREADY_VERIFIED'].includes(p.status);
        }catch(e){console.error('CJ_ATOM30_REPAIR '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'ATOM30_FAILED',noTrading:true}));}
      }
      // Exact DOT15 retry: native double-read proof before taking lease.
      if(!dot15Done&&Date.now()-dot15At>=3600000){
        dot15At=Date.now();
        try{
          const {runDot15Repair}=await import('./dot15-targeted-repair.mjs');
          const r=await runDot15Repair(db);console.log('CJ_DOT15_REPAIR '+JSON.stringify(r));
          dot15Done=['DOT15_CANONICAL_VERIFIED','DOT15_ALREADY_VERIFIED'].includes(r.status);
          if(r.status==='DOT15_CANONICAL_VERIFIED'){
            const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
            console.log('CJ_BITUNIX_RETRY_READOUT '+JSON.stringify(await readRetrySnapshot(db)));
          }
        }catch(e){console.error('CJ_DOT15_REPAIR '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'DOT15_FAILED',noTrading:true}));}
      }
      // Native cohort3 retry-first recovery, one due window per ten-minute idle interval.
      // Existing targeted repairs remain separate; never manufacture candles.
      if(Date.now()-nativeAutoAt>=600000){
        nativeAutoAt=Date.now();
        try{
          const {runNativeAutoRepair}=await import('./cohort3-native-auto-repair.mjs');
          const r=await runNativeAutoRepair(db,{approved:true});
          if(r.status!=='AUTO_REPAIR_NO_DUE_WINDOW')console.log('CJ_COHORT3_AUTO_REPAIR '+JSON.stringify(r));
          if(r.status==='AUTO_REPAIR_CANONICAL_VERIFIED'){
            const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
            console.log('CJ_BITUNIX_RETRY_READOUT '+JSON.stringify(await readRetrySnapshot(db)));
            return;
          }
          if(r.status==='AUTO_REPAIR_UNRESOLVED')return;
        }catch(e){console.error('CJ_COHORT3_AUTO_REPAIR '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'AUTO_REPAIR_FAILED',noTrading:true}));}
      }
      // Independent summary of completed immutable training receipts, no candle replay.
      if(!v6ReviewDone&&Date.now()-v6ReviewAt>=3600000){
        v6ReviewAt=Date.now();
        try{
          const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          const q=await readRetrySnapshot(db);
          if(q?.complete&&q.retryCount===0&&q.blockedCount===0){
            const {runComparativeReview}=await import('./v6-comparative-review.mjs');
            const r=await runComparativeReview(db,{approved:true});
            const {candidates,...overview}=r;
            console.log('CJ_V6_COMPARATIVE_REVIEW '+JSON.stringify(overview));
            for(const candidate of candidates??[])console.log('CJ_V6_COMPARATIVE_CANDIDATE '+JSON.stringify({reportSha256:r.reportSha256,...candidate}));
            v6ReviewDone=['V6_REVIEW_VERIFIED','V6_REVIEW_ALREADY_VERIFIED'].includes(r.status);
            if(v6ReviewDone)return;
          }else console.log('CJ_V6_COMPARATIVE_REVIEW {"status":"V6_REVIEW_WAIT_RETRY_CLOSURE","noTrading":true}');
        }catch(e){console.error('CJ_V6_COMPARATIVE_REVIEW '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'V6_REVIEW_FAILED',noTrading:true}));}
      }
      // One frozen Momentum historical holdout per available slot.
      // Previously selected rule only; no production tuning or promotion.
      if(v6ReviewDone&&!momentumHoldoutDone&&Date.now()-momentumHoldoutAt>=1800000){
        momentumHoldoutAt=Date.now();
        try{
          const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          const q=await readRetrySnapshot(db);
          if(q?.complete&&q.retryCount===0&&q.blockedCount===0){
            const {runMomentumHoldout}=await import('./momentum-v6-holdout.mjs');
            const r=await runMomentumHoldout(db,{approved:true});
            console.log('CJ_MOMENTUM_V6_HOLDOUT '+JSON.stringify(r));
            momentumHoldoutDone=r.status==='MOMENTUM_HOLDOUT_COMPLETE';
            if(momentumHoldoutDone||r.status==='MOMENTUM_HOLDOUT_PAIR_VERIFIED')return;
          }else console.log('CJ_MOMENTUM_V6_HOLDOUT {"status":"MOMENTUM_HOLDOUT_WAIT_RETRY_CLOSURE","noTrading":true}');
        }catch(e){console.error('CJ_MOMENTUM_V6_HOLDOUT '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'MOMENTUM_HOLDOUT_FAILED',noTrading:true}));}
      }
      // One receipt-only SPEED diagnostic; Momentum retains slot priority.
      if(v6ReviewDone&&!speedAttributionDone&&Date.now()-speedAttributionAt>=3600000){
        speedAttributionAt=Date.now();
        try{
          const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          const q=await readRetrySnapshot(db);
          if(q?.complete&&q.retryCount===0&&q.blockedCount===0){
            const {runSpeedAttribution}=await import('./speed-v6-attribution.mjs');
            const r=await runSpeedAttribution(db,{approved:true});
            const {candidates,...overview}=r;
            console.log('CJ_SPEED_V6_ATTRIBUTION '+JSON.stringify(overview));
            for(const c of candidates??[]){
              const {byTimeframe,bySymbol,...summary}=c;
              console.log('CJ_SPEED_V6_CANDIDATE '+JSON.stringify({reportSha256:r.reportSha256,...summary}));
              for(const t of byTimeframe)console.log('CJ_SPEED_V6_TIMEFRAME '+JSON.stringify({reportSha256:r.reportSha256,tag:c.tag,...t}));
              for(const t of bySymbol)console.log('CJ_SPEED_V6_SYMBOL '+JSON.stringify({reportSha256:r.reportSha256,tag:c.tag,...t}));
            }
            speedAttributionDone=['SPEED_ATTRIBUTION_VERIFIED','SPEED_ATTRIBUTION_ALREADY_VERIFIED'].includes(r.status);
            if(speedAttributionDone)return;
          }else console.log('CJ_SPEED_V6_ATTRIBUTION {"status":"SPEED_ATTRIBUTION_WAIT_RETRY_CLOSURE","noTrading":true}');
        }catch(e){console.error('CJ_SPEED_V6_ATTRIBUTION '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'SPEED_ATTRIBUTION_FAILED',noTrading:true}));}
      }
      // One bounded synthesis of existing reports, only after retry closure.
      if(!synthesisDone&&remainingNativeDone&&remainingCompositeDone&&atom15Terminal&&atom30Terminal&&Date.now()-synthesisAt>=3600000){
        synthesisAt=Date.now();
        try{
          const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          const q=await readRetrySnapshot(db);
          if(q?.complete&&q.retryCount===0&&q.blockedCount===0){
            const {runEvidenceSynthesis}=await import('./five-agent-evidence-synthesis.mjs');
            const r=await runEvidenceSynthesis(db,{approved:true});
            console.log('CJ_FIVE_AGENT_SYNTHESIS '+JSON.stringify(r));
            synthesisDone=['SYNTHESIS_VERIFIED','SYNTHESIS_ALREADY_VERIFIED'].includes(r.status);
            return;
          }
          console.log('CJ_FIVE_AGENT_SYNTHESIS {"status":"SYNTHESIS_WAIT_RETRY_CLOSURE","noTrading":true}');
        }catch(e){console.error('CJ_FIVE_AGENT_SYNTHESIS '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'SYNTHESIS_FAILED',noTrading:true}));}
      }
      // Bounded, immutable research selection; no live tuning or holdout access.
      if(synthesisDone&&!v6SelectionDone&&Date.now()-v6SelectionAt>=3600000){
        v6SelectionAt=Date.now();
        try{
          const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          const q=await readRetrySnapshot(db);
          if(q?.complete&&q.retryCount===0&&q.blockedCount===0){
            const {runV6Selection}=await import('./v6-candidate-selection.mjs');
            const r=await runV6Selection(db,{approved:true});
            console.log('CJ_V6_SELECTION '+JSON.stringify(r));
            v6SelectionDone=['V6_SELECTION_VERIFIED','V6_SELECTION_ALREADY_VERIFIED'].includes(r.status);
            return;
          }
          console.log('CJ_V6_SELECTION {"status":"V6_SELECTION_WAIT_RETRY_CLOSURE","noTrading":true}');
        }catch(e){console.error('CJ_V6_SELECTION '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'V6_SELECTION_FAILED',noTrading:true}));}
      }
      // At most two seven-variant cases per hour; one case per available idle hook.
      // Preserve retry closure, memory/storage guards and separate Frank slots.
      if(v6SelectionDone&&!v6CampaignDone&&Date.now()-v6CampaignAt>=1800000){
        v6CampaignAt=Date.now();
        try{
          const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          const q=await readRetrySnapshot(db);
          if(q?.complete&&q.retryCount===0&&q.blockedCount===0){
            const {runV6Campaign}=await import('./v6-seven-training-campaign.mjs');
            const r=await runV6Campaign(db,{approved:true});
            console.log('CJ_V6_TRAINING '+JSON.stringify(r));
            v6CampaignDone=r.status==='V6_CAMPAIGN_COMPLETE';
            return;
          }
          console.log('CJ_V6_TRAINING {"status":"V6_CAMPAIGN_WAIT_RETRY_CLOSURE","noTrading":true}');
        }catch(e){console.error('CJ_V6_TRAINING '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'V6_CAMPAIGN_FAILED',noTrading:true}));}
      }
      // Keep V6 priority above. Use a separate available slot for one bounded
      // auxiliary mission; never run Frank and Vector or another new case together.
      if(v6SelectionDone&&((!vectorTimingDone&&Date.now()-vectorTimingAt>=3600000)||(!frankLifecycleDone&&Date.now()-frankLifecycleAt>=3600000))){
        const mission=!vectorTimingDone&&Date.now()-vectorTimingAt>=3600000?'vector':'frank';
        if(mission==='vector')vectorTimingAt=Date.now();else frankLifecycleAt=Date.now();
        try{
          const {readRetrySnapshot}=await import('./bitunix-retry-readout.mjs');
          const q=await readRetrySnapshot(db);
          if(q?.complete&&q.retryCount===0&&q.blockedCount===0){
            const {runDualResearch}=await import('./dual-agent-research.mjs');
            const r=await runDualResearch(db,{approved:true,mission});
            console.log('CJ_DUAL_AGENT_RESEARCH '+JSON.stringify(r));
            if(mission==='vector')vectorTimingDone=['VECTOR_TIMING_VERIFIED','VECTOR_TIMING_ALREADY_VERIFIED'].includes(r.status);
            else frankLifecycleDone=r.status==='FRANK_LIFECYCLE_COMPLETE';
            return;
          }
          console.log('CJ_DUAL_AGENT_RESEARCH '+JSON.stringify({status:'DUAL_WAIT_RETRY_CLOSURE',mission,noTrading:true}));
        }catch(e){console.error('CJ_DUAL_AGENT_RESEARCH '+JSON.stringify({status:'BLOCKED',mission,code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'DUAL_RESEARCH_FAILED',noTrading:true}));}
      }
      try{const result=await runCandidateCampaign(db,{approved:true});console.log('CJ_BINANCE_CANDIDATE_CAMPAIGN '+JSON.stringify(result));
        if(result.status==='BINANCE_CANDIDATE_CAMPAIGN_COMPLETE'&&result.completedComparisons===525){
          try{const {runV5TrainingCampaign}=await import('./bitunix-v5-training-campaign.mjs');
            const {runV5Expansion}=await import('./v5-cross-exchange-expansion.mjs');
            const train=async()=>{const r=await runV5TrainingCampaign(db,{approved:true});console.log('CJ_BITUNIX_V5_CAMPAIGN '+JSON.stringify(r));return r;};
            const expand=async()=>{const r=await runV5Expansion(db,{approved:true});console.log('CJ_V5_CROSS_EXCHANGE '+JSON.stringify(r));return r;};
            // Alternate existing idle slots. Never process two new cases in one slot.
            // Binance is first in expansion order. After one campaign is terminal,
            // the other gets every available slot.
            let tr,ex;
            if(new Date().getUTCMinutes()%20<10){
              ex=await expand();if(['V5_EXPANSION_COMPLETE','V5_EXPANSION_BLOCKED'].includes(ex.status))tr=await train();
            }else{
              tr=await train();if(['V5_TRAINING_CAMPAIGN_COMPLETE','V5_TRAINING_CAMPAIGN_BLOCKED'].includes(tr.status))ex=await expand();
            }
            if(tr?.status==='V5_TRAINING_CAMPAIGN_COMPLETE'&&ex?.status==='V5_EXPANSION_COMPLETE'){
              try{const {runVectorSignatures}=await import('./vector-technical-signatures.mjs');
                const r=await runVectorSignatures(db,{approved:true});console.log('CJ_VECTOR_SIGNATURES '+JSON.stringify(r));
                if(r.status==='VECTOR_SIGNATURES_COMPLETE'&&r.signalMatched===25){
                  try{const {runReviewExpansion}=await import('./vector-review-expansion.mjs');
                    const x=await runReviewExpansion(db,{approved:true});console.log('CJ_VECTOR_REVIEW_EXPANSION '+JSON.stringify(x));
                    // Read-only, one completed diagnostic per instance, only after expansion is terminal.
                    if(!postArchivePreflightDone&&(postArchiveTurn||mismatchDiagnosticDone)&&x.status==='VECTOR_REVIEW_EXPANSION_COMPLETE'&&x.byStatus?.AFTER_VERIFIED_ARCHIVE===75&&process.memoryUsage().rss<240*1048576){
                      try{const {runPostArchivePreflight}=await import('./vector-post-archive-preflight.mjs');
                        postArchiveTurn=false;
                        const p=await runPostArchivePreflight(db,{approved:true});
                        console.log('CJ_VECTOR_POST_ARCHIVE_PREFLIGHT '+JSON.stringify(p));
                        postArchivePreflightDone=p.status==='POST_ARCHIVE_PREFLIGHT_VERIFIED';
                      }catch(e){console.error('CJ_VECTOR_POST_ARCHIVE_PREFLIGHT '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'POST_ARCHIVE_PREFLIGHT_FAILED',noPromotion:true,noTrading:true}));}
                    }else if(!mismatchDiagnosticDone&&(!signatureTurn||!postArchivePreflightDone||postArchiveSignaturesDone)&&x.status==='VECTOR_REVIEW_EXPANSION_COMPLETE'&&x.byStatus?.ORIGINAL_SIGNAL_MISMATCH===3){
                      try{const {runMismatchDiagnostic}=await import('./vector-signal-mismatch.mjs');
                        postArchiveTurn=true;signatureTurn=true;
                        const m=await runMismatchDiagnostic(db,{approved:true});
                        console.log('CJ_VECTOR_SIGNAL_MISMATCH '+JSON.stringify(m));
                        mismatchDiagnosticDone=m.status==='VECTOR_MISMATCH_TRIAGE_COMPLETE';
                      }catch(e){console.error('CJ_VECTOR_SIGNAL_MISMATCH '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'MISMATCH_DIAGNOSTIC_FAILED',noPromotion:true,noTrading:true}));}
                    }else if(!learningPilotDone&&(!learningPilotAttempted||postArchiveSignaturesDone)&&x.status==='VECTOR_REVIEW_EXPANSION_COMPLETE'){
                      learningPilotAttempted=true;
                      try{const {runVectorLearning}=await import('./vector-technical-learning.mjs');
                        const l=await runVectorLearning(db,{approved:true,full:false});console.log('CJ_TECHNICAL_LEARNING '+JSON.stringify(l));
                        learningPilotDone=['LEARNING_REPORT_VERIFIED','LEARNING_ALREADY_VERIFIED'].includes(l.status);
                      }catch(e){console.error('CJ_TECHNICAL_LEARNING '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'LEARNING_FAILED',noPromotion:true,noTrading:true}));}
                    }else if(!fourDone&&(fourTurn||postArchiveSignaturesDone&&learningFullDone)&&x.status==='VECTOR_REVIEW_EXPANSION_COMPLETE'){
                      fourTurn=false;
                      try{const {runFourAgentLearning}=await import('./four-agent-learning-campaign.mjs');
                        const p=await runFourAgentLearning(db,{approved:true});console.log('CJ_FOUR_AGENT_LEARNING '+JSON.stringify(p));
                        fourDone=p.status==='FOUR_LEARNING_COMPLETE';
                      }catch(e){console.error('CJ_FOUR_AGENT_LEARNING '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'FOUR_LEARNING_FAILED',noPromotion:true,noTrading:true}));}
                    }else if(postArchivePreflightDone&&!postArchiveSignaturesDone&&x.status==='VECTOR_REVIEW_EXPANSION_COMPLETE'&&x.byStatus?.AFTER_VERIFIED_ARCHIVE===75){
                      signatureTurn=false;fourTurn=true;
                      try{const {runPostArchiveSignatures}=await import('./vector-post-archive-signatures.mjs');
                        const p=await runPostArchiveSignatures(db,{approved:true});console.log('CJ_VECTOR_POST_ARCHIVE_SIGNATURES '+JSON.stringify(p));
                        postArchiveSignaturesDone=p.status==='POST_SIGNATURE_COMPLETE';
                      }catch(e){console.error('CJ_VECTOR_POST_ARCHIVE_SIGNATURES '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'POST_SIGNATURE_FAILED',noPromotion:true,noTrading:true}));}
                    }else if(postArchiveSignaturesDone&&!learningFullDone&&x.status==='VECTOR_REVIEW_EXPANSION_COMPLETE'){
                      try{const {runVectorLearning}=await import('./vector-technical-learning.mjs');
                        const l=await runVectorLearning(db,{approved:true,full:true});console.log('CJ_TECHNICAL_LEARNING '+JSON.stringify(l));
                        learningFullDone=['LEARNING_REPORT_VERIFIED','LEARNING_ALREADY_VERIFIED'].includes(l.status);
                      }catch(e){console.error('CJ_TECHNICAL_LEARNING '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'LEARNING_FAILED',noPromotion:true,noTrading:true}));}
                    }
                  }catch(e){console.error('CJ_VECTOR_REVIEW_EXPANSION '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'EXPANSION_FAILED',noPromotion:true,noTrading:true}));}
                }
              }catch(e){console.error('CJ_VECTOR_SIGNATURES '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'SIGNATURE_FAILED',noPromotion:true,noTrading:true}));}
            }}
          catch(e){console.error('CJ_BITUNIX_V5_CAMPAIGN_ERROR '+(/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'V5_PILOT_BLOCKED'));}
        }}
      catch(e){console.error('CJ_BINANCE_CANDIDATE_CAMPAIGN_ERROR '+(/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'CAMPAIGN_BLOCKED'));}
    }})});
  };
  return combined;
}});
if(process.env.CJ_AGENT_DB_PREFLIGHT==='1'){
  const result=await probeDatabase();
  console.log('CJ_DB_PREFLIGHT '+JSON.stringify(result));
  // Leave the public API available even when a database is misconfigured.
  if(result.status!=='READY_FOR_SCHEMA_INITIALIZATION')
    console.error('CJ_DB_PREFLIGHT_BLOCKED '+result.code);
}

 // Private Render logs only: read the first verified Level 4 report without exposing a public endpoint.
 if(process.env.CJ_LLM_RESEARCH_ENABLED==='1'&&process.env.DATABASE_URL){
   let pool;
   try{
     const {default:pg}=await import('pg');
     const {createHash}=await import('node:crypto');
     const {validateProposal}=await import('./vendor/cryptojuju-charts/backtest/agents/render/llm-research.mjs');
     pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:5000,options:'-c default_transaction_read_only=on'});
     const q=await pool.query("SELECT trim(result_sha256) AS sha,result FROM cj_llm_research_attempts WHERE status='HUMAN_REVIEW_ONLY' AND result_sha256=$1 LIMIT 1",['bc1628f43adcdd0cc745f31b01c067f2e0d025133ccd6c1b430edbd2699ca12c']);
     if(q.rows.length===1){
       const row=q.rows[0];
       if(createHash('sha256').update(row.result).digest('hex')!==row.sha)throw Error('HASH_MISMATCH');
       const r=JSON.parse(row.result);
       if(r.noPromotion!==true||r.noTrading!==true||r.noExecution!==true)throw Error('REPORT_POLICY');
       const proposal=validateProposal(r.proposal);
       console.log('CJ_LLM_FIRST_REVIEW '+JSON.stringify({sha:row.sha,source:r.source,channel:r.channel,proposal,usage:r.usage,estimatedMicroUsd:r.estimatedMicroUsd}));
     }else console.log('CJ_LLM_FIRST_REVIEW_NOT_FOUND');
   }catch{console.error('CJ_LLM_FIRST_REVIEW_BLOCKED');}
   finally{if(pool)try{await pool.end();}catch{/* no secret logging */}}
 }


// Approved Dec 7: one descriptive read-only report after production startup.
// No public route, no market writes, no new paid model calls, no training export.
if(process.env.CJ_AGENT_RUNTIME_ENABLED==='1'&&process.env.DATABASE_URL){
  let qualityPool;
  try{
    const {readBaselineQuality}=await import('./binance-baseline-quality.mjs');
    qualityPool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:10000,options:'-c default_transaction_read_only=on',application_name:'cj_baseline_quality_readonly'});
    const r=await readBaselineQuality(qualityPool);
    const {byTimeframe,...summary}=r;
    for(const [timeframe,stats] of Object.entries(byTimeframe))
      console.log('CJ_BINANCE_QUALITY_TF '+JSON.stringify({protocol:r.protocol,timeframe,...stats,readOnly:true,noTrainingExport:true}));
    console.log('CJ_BINANCE_QUALITY_COMPLETE '+JSON.stringify(summary));
  }catch(e){console.error('CJ_BINANCE_QUALITY_BLOCKED '+(/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'READBACK_FAILED'));}
  finally{if(qualityPool)try{await qualityPool.end();}catch{/* no credentials */}}
}


// Completed BTC pilots are imported by the bounded campaign. No startup replay.

// Approved synthetic B2 connection test only. No database contents are transferred.
if(['B2_KEY_ID','B2_APPLICATION_KEY','B2_BUCKET_NAME','B2_ENDPOINT'].every(k=>Boolean(process.env[k]))){
  try{const {runProbe}=await import('./backup-b2.mjs');const result=await runProbe();console.log('CJ_BACKUP_CONNECTION '+JSON.stringify(result));}
  catch(e){console.error('CJ_BACKUP_CONNECTION '+JSON.stringify({status:'BLOCKED',code:/^B2_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B2_PROBE_FAILED',noDatabaseData:true}));}
}

// Approved internal V5/human review admission: evidence only, no agent tuning.
if(process.env.CJ_AGENT_RUNTIME_ENABLED==='1'&&process.env.DATABASE_URL){
 let pool;
 try{
  const {archiveEvidence}=await import('./vector-human-review-admission.mjs');
  pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:15000,application_name:'cj_vector_review_admission'});
  const result=await archiveEvidence(pool);
  console.log('CJ_VECTOR_HUMAN_REVIEW '+JSON.stringify(result));
 }catch(e){console.error('CJ_VECTOR_HUMAN_REVIEW '+JSON.stringify({status:'BLOCKED',code:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'REVIEW_AUDIT_FAILED',noPromotion:true,noTrading:true}));}
 finally{if(pool)try{await pool.end();}catch{}}
}

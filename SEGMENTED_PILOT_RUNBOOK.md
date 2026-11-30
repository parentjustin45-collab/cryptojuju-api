# Segmented Daily pilot — deployment candidate, inactive by default

Candidate only. Do not merge into dev/render-ai-agents until explicit deployment approval and audit completion. Render auto-deploys that branch. The research source is pinned in scripts/prepare-research.sh to 2ccfecfee99cd1b71148436dd71fb72d483dc5da; prior live research pin: 3823159113a1e923987f75c734f6b2eb0a57c7f1. Keep the previous live API revision for rollback. No new service, no budget/cadence changes.

## Before deployment
- Check CI for this exact package, verify existing build checks and runtime Node >=22. Do not use production DATABASE_URL in CI.
- Confirm frozen global audit 2262/2262 verified, zero review, holds explicitly excluded, and current resource headroom. Verify current live API revision and candidate diff; do not overwrite later production changes.
- Confirm all five segmented pilot flags unset/off and no approved plan on live service. Do not disclose environment values. Obtain authorization before changing the live branch or environment.

## Read-only preflight after approved inactive deployment
Use an authorized shell within the existing service; avoid concurrent heavy jobs. From API root:
```sh
node vendor/cryptojuju-charts/backtest/agents/render/historical-segmented-preflight.mjs --read-only
```
No external calls, no queue/archive creation, no process environment changes, one read-only DB connection. Exit 2 means not ready; stop and examine sanitized status. A prepared plan is not an approval. Check exact BTCUSDT Bitunix 1d segment 0, 481–2500 bars, manifest, baseline SHA, research price step (not certified native tick), plan SHA, expected archive identity, storage and process resource headroom. Do not publish reserved evaluation results.

## Activation — separate explicit approval
Only after a successful real read-only preflight, approve the exact returned plan bytes and SHA256. Stage the five flags together with the exact plan and approved hash; do not introduce an additional scheduler:
- CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED
- CJ_HISTORICAL_SEGMENT_STREAM_ENABLED
- CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED
- CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED
- CJ_SEGMENT_STREAM_MISSIONS_ENABLED
- CJ_SEGMENT_STREAM_MISSION_PLAN (exact returned JSON, no reformatting)
- CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA (exact returned SHA)

Existing idle slot at :15 UTC, max one mission/hour, max three attempts; this proposal has one mission. No paid model calls, no training export, no trading. Watch existing specialist schedule and audit/collection. Check mission receipt SHA, expected archive ID, archive SHA and decompressed report, no duplicate on next eligible slot; verify resource use and no regression. Disable mission flag on failure or after pilot verification; preserve archives. Rollback requires explicit operational action, not a new service. Long-report persistence and full per-signal internal diagnostics are independent unfinished work.

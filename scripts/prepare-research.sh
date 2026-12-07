#!/usr/bin/env bash
set -euo pipefail
# Pin the exact audited development commit, never follow the moving branch at startup.
CHARTS_COMMIT="ec8708a470f335d49286bf1edcd9ccde19ce68b5"
REPO_URL="https://github.com/parentjustin45-collab/Cryptojuju-charts.git"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="$ROOT/vendor/cryptojuju-charts"

if [ ! -d "$TARGET/.git" ]; then
  mkdir -p "$TARGET"
  git -C "$TARGET" init -q
  git -C "$TARGET" remote add origin "$REPO_URL"
fi
git -C "$TARGET" fetch --depth 1 --no-tags origin "$CHARTS_COMMIT"
ACTUAL="$(git -C "$TARGET" rev-parse FETCH_HEAD)"
if [ "$ACTUAL" != "$CHARTS_COMMIT" ]; then
  echo "Unexpected CryptoJuju research source revision" >&2
  exit 1
fi
git -C "$TARGET" -c advice.detachedHead=false checkout -q --force --detach FETCH_HEAD
npm install --prefix "$TARGET/backtest/agents/render" --no-audit --no-fund
echo "CJ research source pinned: $ACTUAL"

node --check "$TARGET/backtest/agents/render/historical-final-audit.mjs"


node --check "$TARGET/backtest/agents/hourly-bitunix-recovery.mjs"
node --check "$TARGET/backtest/agents/run-bitunix-data-pilot.mjs"

node --check "$TARGET/backtest/agents/render/historical-pivot-research.mjs"

node --check "$TARGET/backtest/agents/render/historical-state-research.mjs"

node --check "$TARGET/backtest/agents/render/historical-single-change-research.mjs"

node --check "$TARGET/backtest/agents/render/historical-targeted-research.mjs"

node --check "$TARGET/backtest/agents/render/historical-targeted-v3-research.mjs"

node --check "$TARGET/backtest/agents/render/prospective-validation-runner.mjs"

node --check "$TARGET/backtest/agents/render/older-history-worker.mjs"
node --check "$TARGET/backtest/agents/render/autonomous-experiment-worker.mjs"

node --check "$TARGET/backtest/agents/render/binance-library.mjs"

node --check "$TARGET/backtest/agents/render/streaming-audit.mjs"

node --check "$TARGET/backtest/agents/render/streaming-frozen-audit.mjs"

node --check "$TARGET/backtest/agents/render/adaptive-research.mjs"

node --check "$TARGET/backtest/agents/render/llm-research.mjs"

node --test "$TARGET/backtest/agents/render/llm-research.test.mjs"

node --check "$TARGET/backtest/agents/render/level5-vector-diagnostic.mjs"
node --test "$TARGET/backtest/agents/render/level5-vector-diagnostic.test.mjs"

node --check "$TARGET/backtest/agents/render/level5-rule-contract.mjs"
node --test "$TARGET/backtest/agents/render/level5-rule-contract.test.mjs"

node --check "$TARGET/backtest/agents/render/level5-structured-execution.mjs"
node --test "$TARGET/backtest/agents/render/level5-structured-execution.test.mjs"

node --test "$TARGET/backtest/agents/render/level5-memory.test.mjs"

node --check "$TARGET/backtest/agents/render/level5-refinement.mjs"
node --test "$TARGET/backtest/agents/render/level5-refinement.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-expansion-plan.mjs"
node --test "$TARGET/backtest/agents/render/level6-expansion-plan.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-expansion-worker.mjs"
node --test "$TARGET/backtest/agents/render/level6-expansion-worker.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-cross-exchange.mjs"
node --test "$TARGET/backtest/agents/render/level6-cross-exchange.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-advanced-features.mjs"
node --check "$TARGET/backtest/agents/render/level6-advanced-pilot.mjs"
node --test "$TARGET/backtest/agents/render/level6-advanced-features.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-bounded-window.mjs"
node --check "$TARGET/backtest/agents/render/level6-threshold-pilot.mjs"
node --test "$TARGET/backtest/agents/render/level6-threshold-pilot.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-confluence.mjs"
node --check "$TARGET/backtest/agents/render/level6-confluence-pilot.mjs"
node --test "$TARGET/backtest/agents/render/level6-confluence.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-validation.mjs"
node --check "$TARGET/backtest/agents/render/level6-validation-worker.mjs"
node --test "$TARGET/backtest/agents/render/level6-validation.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-foreman.mjs"
node --test "$TARGET/backtest/agents/render/level6-foreman.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-foreman-ai.mjs"
node --test "$TARGET/backtest/agents/render/level6-foreman-ai.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-foreman-dispatch-shadow.mjs"
node --test "$TARGET/backtest/agents/render/level6-foreman-dispatch-shadow.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-foreman-dispatch.mjs"
node --test "$TARGET/backtest/agents/render/level6-foreman-dispatch.test.mjs"

node --check "$TARGET/backtest/agents/render/older-history-diagnostic.mjs"
node --test "$TARGET/backtest/agents/render/older-history-diagnostic.test.mjs"

node --check "$TARGET/backtest/agents/render/older-pepe-anchor-recovery.mjs"
node --test "$TARGET/backtest/agents/hourly-bitunix-recovery.test.mjs"
node --test "$TARGET/backtest/agents/render/older-pepe-anchor-recovery.test.mjs"

node --check "$TARGET/backtest/agents/render/older-pepe-gap-probe.mjs"
node --test "$TARGET/backtest/agents/render/older-pepe-gap-probe.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-foreman-sequence.mjs"
node --test "$TARGET/backtest/agents/render/level6-foreman-sequence.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-foreman-renewal.mjs"
node --test "$TARGET/backtest/agents/render/level6-foreman-renewal.test.mjs"

node --check "$TARGET/backtest/agents/render/binance-gap-diagnostic.mjs"
node --check "$TARGET/backtest/agents/render/older-pepe-fine-probe.mjs"
node --test "$TARGET/backtest/agents/render/historical-gap-diagnostics.test.mjs"

node --check "$TARGET/backtest/agents/render/binance-gap-merge.mjs"
node --check "$TARGET/backtest/agents/render/older-pepe-screen-probe.mjs"
node --test "$TARGET/backtest/agents/render/historical-gap-merge.test.mjs"

node --check "$TARGET/backtest/agents/render/historical-anomaly-registry.mjs"
node --check "$TARGET/backtest/agents/render/older-pepe-partial.mjs"
node --test "$TARGET/backtest/agents/render/older-pepe-partial.test.mjs"

node --check "$TARGET/backtest/agents/render/older-pepe-integrate.mjs"
node --test "$TARGET/backtest/agents/render/older-pepe-integrate.test.mjs"

node --check "$TARGET/backtest/agents/render/binance-composite-integration.mjs"
node --test "$TARGET/backtest/agents/render/binance-composite-integration.test.mjs"

node --check "$TARGET/backtest/agents/render/binance-repair-schedule.mjs"
node --test "$TARGET/backtest/agents/render/binance-repair-schedule.test.mjs"

node --check "$TARGET/backtest/agents/render/historical-integrity-audit.mjs"
node --test "$TARGET/backtest/agents/render/historical-integrity-audit.test.mjs"

node --check "$TARGET/backtest/agents/render/adaptive-dispatch-eligibility.mjs"
node --test "$TARGET/backtest/agents/render/adaptive-dispatch-eligibility.test.mjs"

node --check "$TARGET/backtest/agents/render/level6-foreman-recurring.mjs"
node --test "$TARGET/backtest/agents/render/level6-foreman-recurring.test.mjs"

# Candidate only. Build checks must never contact live PostgreSQL or schedule jobs.
node "$TARGET/backtest/agents/render/historical-segmented-preflight.mjs" --check-imports
node --check "$TARGET/backtest/agents/render/supervisor.mjs"
node --test "$TARGET/backtest/agents/render/historical-segmented-preflight.test.mjs"

# V2 pilot and both archive modules must load/syntax-check without a live DB.
node --check "$TARGET/backtest/agents/render/historical-segmented-state-archive.mjs"
node --check "$TARGET/backtest/agents/render/historical-segmented-state-stream-archive.mjs"
node --test "$TARGET/backtest/agents/render/historical-segmented-missions.test.mjs" "$TARGET/backtest/agents/render/historical-state-diagnostics.test.mjs"

node --check "$TARGET/backtest/agents/render/historical-expansion-preflight.mjs"
node --test "$TARGET/backtest/agents/render/historical-expansion-preflight.test.mjs"

node --check "$TARGET/backtest/agents/render/historical-auto-expansion.mjs"
node --test "$TARGET/backtest/agents/render/historical-auto-expansion.test.mjs"

node --test "$TARGET/backtest/agents/render/binance-library.test.mjs" "$TARGET/backtest/agents/render/binance-expansion.test.mjs"

node --test "$TARGET/backtest/agents/render/bitunix-older-expansion.test.mjs"

node --test "$TARGET/backtest/agents/render/doge-targeted-repair.test.mjs"

node --test "$TARGET/backtest/agents/render/validation-readback-diagnostic.test.mjs"

node --test "$TARGET/backtest/agents/render/drainable-cycle.test.mjs"

node --test "$TARGET/backtest/agents/render/pg-performance-observation.test.mjs"

node --check "$TARGET/backtest/agents/render/bitunix-cohort3-plan.mjs"
node --check "$TARGET/backtest/agents/render/bitunix-cohort3-integration.mjs"

# Isolated V5 integration and bounded training-pilot admission, no live DB in build.
node "$TARGET/backtest/agents/render/experimental-generation-v5.integration.test.mjs"
node --test "$ROOT/bitunix-v5-training-pilot.test.mjs"

node --check "$ROOT/bitunix-v5-training-campaign.mjs"
node --test "$ROOT/bitunix-v5-training-campaign.test.mjs"

node --check "$ROOT/v5-cross-exchange-expansion.mjs"
node --test "$ROOT/v5-cross-exchange-expansion.test.mjs"

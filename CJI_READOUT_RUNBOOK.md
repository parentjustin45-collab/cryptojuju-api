# CJI readout candidate — 2026-12-11

Base db062def03eec736a960425ce3c3b47069b48b49, isolated from active Render branch dev/render-ai-agents. Existing health implementation and backup guardian unchanged. Server integration adds only an opt-in block; default disabled. No production merge, deploy, environment change, or DB migration performed.

New route GET /internal/cji/health accepts a separate 64-hex bearer secret. Fixed read-only queries, bounded statement and lock times, max one connection and one active request, four requests/minute per process. No browser origin, query strings, write endpoints, raw SQL, raw annotations, or secret output. Counts are version counts, not distinct events; absence remains unknown. Errors are generic.

Initial run 48794507974: 11 passed, 0 failed, 1 existing annotation PostgreSQL test skipped because no DB. Follow-up workflow uses disposable PostgreSQL 18 to run the skipped annotation test and a new real restricted-login test. Check logs before production review.

Deployment requirements: CJI schema installed by authorized owner separately; audit public grants and group membership; provision cji_readout_login with only cji_reader privileges and separate private DSN. Verify secret and DSN differ from existing health, intake and production owner credentials. Keep flag CJI_READOUT_ENABLED unset or 0 until deployment review. Rebase against current active branch and rerun tests; do not overwrite concurrent agent changes. Validate existing health and annotation flows, resource budgets, and authenticated readout in staging before any production enablement. Disable the flag to roll back. Never open the DB external IP allowlist or reuse backup credentials.

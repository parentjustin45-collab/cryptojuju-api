-- Candidate only; run after review under an administrative migration role.
-- Dedicated writer role should receive INSERT only, not broad access to research.
CREATE TABLE IF NOT EXISTS cj_human_call_reviews (
 id uuid PRIMARY KEY,
 actor_id text NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 64),
 payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
 payload_sha256 char(64) NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
 received_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'PENDING_REVIEW' CHECK(status IN ('PENDING_REVIEW','VERIFIED','REJECTED')),
 CHECK (payload->>'protocol'='CJ_CALL_REVIEW_V1'),
 CHECK (payload->>'status'='PENDING_REVIEW'),
 CHECK (payload->>'source'='HUMAN_REPORTED')
);
-- Do not execute grants until dedicated identities and data boundary are reviewed.

-- Household settings: the preferred supermarket chain.
-- Idea and first version by Or (PR #2); added as a new migration so it runs after the ones
-- already applied in production (baseline_items already exists from 20261130190000).
CREATE TABLE households (
  household_id TEXT        PRIMARY KEY,
  store        TEXT        NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

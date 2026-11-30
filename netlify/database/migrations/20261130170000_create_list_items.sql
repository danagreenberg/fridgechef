-- Stage 2: the shopping list lives in Netlify Database (Postgres).
-- Every row belongs to one household; every query filters by household_id
-- (the app-level equivalent of the PRD's Row Level Security rule).
CREATE TABLE list_items (
  household_id TEXT        NOT NULL,
  name_key     TEXT        NOT NULL,
  qty          INTEGER     NOT NULL CHECK (qty BETWEEN 1 AND 99),
  sources      TEXT[]      NOT NULL DEFAULT '{}',
  position     INTEGER     NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (household_id, name_key)
);

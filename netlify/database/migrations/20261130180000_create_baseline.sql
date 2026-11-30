-- Stage 3: household settings (preferred store) and baseline fridge inventory
-- live in Netlify Database (Postgres), isolated by household_id.
CREATE TABLE households (
  household_id TEXT        PRIMARY KEY,
  store        TEXT        NOT NULL DEFAULT 'שופרסל אונליין',
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE baseline_items (
  household_id TEXT        NOT NULL,
  name_key     TEXT        NOT NULL,
  cat          TEXT        NOT NULL DEFAULT 'כללי',
  qty          INTEGER     NOT NULL CHECK (qty BETWEEN 1 AND 99),
  position     INTEGER     NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (household_id, name_key)
);

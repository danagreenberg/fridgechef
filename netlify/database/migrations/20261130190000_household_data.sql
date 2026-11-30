-- Stage 3: household data only (no photos are stored — PRD iron rule 4).
CREATE TABLE baseline_items (
  household_id TEXT        NOT NULL,
  name_key     TEXT        NOT NULL,
  qty          INTEGER     NOT NULL CHECK (qty BETWEEN 1 AND 99),
  category     TEXT,
  position     INTEGER     NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (household_id, name_key)
);

-- One row per finished shopping round; feeds the habit-learning rule.
CREATE TABLE orders (
  id           SERIAL      PRIMARY KEY,
  household_id TEXT        NOT NULL,
  store        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX orders_household_idx ON orders (household_id, created_at);

CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  name_key TEXT    NOT NULL,
  qty      INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 99),
  PRIMARY KEY (order_id, name_key)
);

-- Household sharing: short-lived invite codes so family members with separate
-- accounts can join the same household_id and share list, baseline, and orders.
CREATE TABLE household_invites (
  code          TEXT        PRIMARY KEY,
  household_id  TEXT        NOT NULL,
  created_by    TEXT        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at    TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

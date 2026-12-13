-- One on-chain transfer to the charity address, covering every spam stake waiting at the time. The signed
-- transaction is saved before it's sent, so a restart resends the same one and never pays twice.
CREATE TABLE charity_forwards (
  id INTEGER PRIMARY KEY,
  tx_hash TEXT NOT NULL UNIQUE,
  raw_tx TEXT NOT NULL,
  to_address TEXT NOT NULL,
  amount_shannons INTEGER NOT NULL CHECK (amount_shannons > 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  created_at INTEGER NOT NULL,
  sent_at INTEGER
) STRICT;
CREATE INDEX charity_forwards_pending ON charity_forwards (created_at) WHERE status = 'pending';

-- The transfer a spam stake is part of. forward_tx_hash is only set once that transfer is on chain.
ALTER TABLE spam_log ADD COLUMN forward_id INTEGER REFERENCES charity_forwards (id);

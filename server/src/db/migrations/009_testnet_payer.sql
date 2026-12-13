-- Which visitor asked our testnet node to pay a stake, as a keyed hash of their address. Each visitor can only have a
-- few such stakes held at once, so one person can't lock up the node's whole balance.
ALTER TABLE applications ADD COLUMN testnet_payer TEXT;
CREATE INDEX applications_testnet_payer ON applications (testnet_payer) WHERE testnet_payer IS NOT NULL;

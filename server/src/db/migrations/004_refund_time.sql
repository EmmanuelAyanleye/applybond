-- How long Fiber took to release each refunded stake, from the decision to the hold being cancelled.
-- The public stats show the median.
ALTER TABLE applications ADD COLUMN refund_ms INTEGER CHECK (refund_ms IS NULL OR refund_ms >= 0);

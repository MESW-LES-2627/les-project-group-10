-- Platform fee as a percentage of the session price (issue #62).
--
-- The rate lives in one row that only the pricing module reads or writes. It is stored in basis
-- points (1 basis point = 0.01 %) so the fee is always worked out with whole numbers.
-- Each payment stores the fee it charged, so changing the rate never changes an earlier payment.

CREATE TABLE platform_fee_setting (
  id               BOOLEAN     PRIMARY KEY DEFAULT true CHECK (id), -- the check keeps it to one row
  fee_basis_points INTEGER     NOT NULL CHECK (fee_basis_points BETWEEN 0 AND 10000),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID        REFERENCES admin (user_id) ON DELETE SET NULL
);

-- Starting rate for a new database: 5 %. An administrator changes it from the settings screen.
INSERT INTO platform_fee_setting (fee_basis_points) VALUES (500);

-- Payments made before this change were all charged the flat EUR 1.50 fee.
ALTER TABLE payment ADD COLUMN fee_cents INTEGER DEFAULT 150;
UPDATE payment SET fee_cents = 150;
ALTER TABLE payment
  ALTER COLUMN fee_cents SET NOT NULL,
  ADD CONSTRAINT payment_fee_cents_check CHECK (fee_cents >= 0);

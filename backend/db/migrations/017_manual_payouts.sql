-- A bookkeeping record never initiates a transfer. Each booking can appear only once.
CREATE TABLE manual_payout (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mentor_id UUID NOT NULL REFERENCES mentor(user_id),
  currency TEXT NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  payment_date DATE NOT NULL,
  reference TEXT NOT NULL CHECK (length(trim(reference)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE manual_payout_booking (
  booking_id UUID PRIMARY KEY REFERENCES booking(id),
  payout_id UUID NOT NULL REFERENCES manual_payout(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0)
);
CREATE INDEX idx_manual_payout_booking_payout ON manual_payout_booking(payout_id);

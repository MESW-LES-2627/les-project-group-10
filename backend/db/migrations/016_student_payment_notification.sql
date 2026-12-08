CREATE TABLE student_payment_notification (
  payment_id UUID PRIMARY KEY REFERENCES payment (id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  outcome TEXT NOT NULL CHECK (outcome IN ('succeeded', 'failed', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);

CREATE INDEX student_payment_notification_student_created_idx
  ON student_payment_notification (student_id, created_at DESC, payment_id DESC);

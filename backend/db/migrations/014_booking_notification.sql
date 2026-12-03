CREATE TABLE booking_notification (
  booking_id UUID PRIMARY KEY REFERENCES booking (id) ON DELETE CASCADE,
  mentor_id UUID NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);

CREATE INDEX booking_notification_mentor_created_idx
  ON booking_notification (mentor_id, created_at DESC, booking_id DESC);

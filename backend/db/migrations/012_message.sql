-- Chat messages between the student and the mentor of a booking.
-- Access (confirmed booking + succeeded payment) is checked in the API, not here.
CREATE TABLE message (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id        UUID NOT NULL REFERENCES booking (id),
  sender_id         UUID NOT NULL REFERENCES "user" (id),
  client_message_id UUID NOT NULL,
  body              TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- At least one non-whitespace character. btrim() would only strip spaces, not tabs or newlines.
  CONSTRAINT message_body_not_blank CHECK (body ~ '\S'),
  CONSTRAINT message_body_max_length CHECK (char_length(body) <= 2000),
  -- A retry reuses its client_message_id, so it can never create a second row.
  CONSTRAINT message_sender_client_message_id_key UNIQUE (sender_id, client_message_id)
);

-- History is always read per booking, oldest first.
CREATE INDEX message_booking_created_idx ON message (booking_id, created_at, id);
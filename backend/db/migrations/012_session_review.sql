-- A student can leave one rating and written review for a completed, paid session.
-- The mentor and the student are reached through the booking, so a review always
-- counts for the mentor whose service was booked.

CREATE TABLE review (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- UNIQUE: one review per booking, also when two tabs submit at the same moment.
  booking_id UUID        NOT NULL UNIQUE REFERENCES booking (id) ON DELETE CASCADE,
  rating     SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    TEXT        NOT NULL CHECK (btrim(comment) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

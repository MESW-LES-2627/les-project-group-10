import { z } from 'zod';

export const REVIEW_MAX_LENGTH = 2000;

const RATING_MESSAGE = 'Choose a rating from 1 to 5';

// Body of POST /api/reviews. `.strict()` rejects unknown keys, so a client cannot
// choose the mentor or the author: both come from the booking.
export const createReviewSchema = z
  .object({
    bookingId: z.guid('Booking not found').transform((value) => value.toLowerCase()),
    rating: z
      .number({ error: RATING_MESSAGE })
      .int(RATING_MESSAGE)
      .min(1, RATING_MESSAGE)
      .max(5, RATING_MESSAGE),
    comment: z
      .string({ error: 'Write a short review' })
      .trim()
      .min(1, 'Write a short review')
      .max(REVIEW_MAX_LENGTH, `Keep your review under ${REVIEW_MAX_LENGTH} characters`),
  })
  .strict();

export type CreateReviewInput = z.infer<typeof createReviewSchema>;

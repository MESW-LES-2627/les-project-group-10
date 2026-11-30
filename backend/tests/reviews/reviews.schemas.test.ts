import { describe, expect, it } from 'vitest';
import {
  createReviewSchema,
  REVIEW_MAX_LENGTH,
} from '../../src/modules/reviews/reviews.schemas.js';

const bookingId = '3A6F0B7E-6C0D-4C2B-9C4E-1F2A3B4C5D6E';

describe('createReviewSchema', () => {
  it('accepts a whole-number rating and trims the review text', () => {
    expect(
      createReviewSchema.parse({ bookingId, rating: 4, comment: '  Very helpful.  ' }),
    ).toEqual({ bookingId: bookingId.toLowerCase(), rating: 4, comment: 'Very helpful.' });
  });

  it.each([1, 5])('accepts the boundary rating %d', (rating) => {
    expect(createReviewSchema.safeParse({ bookingId, rating, comment: 'Good' }).success).toBe(true);
  });

  it.each([
    [{ bookingId, comment: 'Good' }, 'rating', 'Choose a rating from 1 to 5'],
    [{ bookingId, rating: null, comment: 'Good' }, 'rating', 'Choose a rating from 1 to 5'],
    [{ bookingId, rating: 0, comment: 'Good' }, 'rating', 'Choose a rating from 1 to 5'],
    [{ bookingId, rating: 6, comment: 'Good' }, 'rating', 'Choose a rating from 1 to 5'],
    [{ bookingId, rating: 3.5, comment: 'Good' }, 'rating', 'Choose a rating from 1 to 5'],
    [{ bookingId, rating: '4', comment: 'Good' }, 'rating', 'Choose a rating from 1 to 5'],
    [{ bookingId, rating: 4 }, 'comment', 'Write a short review'],
    [{ bookingId, rating: 4, comment: '' }, 'comment', 'Write a short review'],
    [{ bookingId, rating: 4, comment: '   \n ' }, 'comment', 'Write a short review'],
    [
      { bookingId, rating: 4, comment: 'x'.repeat(REVIEW_MAX_LENGTH + 1) },
      'comment',
      `Keep your review under ${REVIEW_MAX_LENGTH} characters`,
    ],
    [{ bookingId: 'not-a-uuid', rating: 4, comment: 'Good' }, 'bookingId', 'Booking not found'],
  ])('rejects %j', (body, field, message) => {
    const result = createReviewSchema.safeParse(body);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(field);
    expect(result.error?.issues[0]?.message).toBe(message);
  });

  it('rejects unknown keys such as a chosen mentor', () => {
    expect(
      createReviewSchema.safeParse({ bookingId, rating: 5, comment: 'Good', mentorId: bookingId })
        .success,
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { toMentor } from '@/api/mentors';
import type { MentorProfileResponse } from '@/api/mentors';
import {
  COMMENT_MESSAGE,
  formatReviewDate,
  RATING_MESSAGE,
  REVIEW_MAX_LENGTH,
  validateReview,
} from '@/lib/review';

describe('validateReview', () => {
  it('accepts whole-number ratings from 1 to 5 with some text', () => {
    for (const rating of [1, 2, 3, 4, 5]) {
      expect(validateReview(rating, 'Helpful')).toEqual({});
    }
  });

  it.each([null, 0, 6, 2.5, Number.NaN])('rejects the rating %s', (rating) => {
    expect(validateReview(rating, 'Helpful')).toEqual({ rating: RATING_MESSAGE });
  });

  it.each(['', '   ', '\n\t'])('rejects blank text %j', (comment) => {
    expect(validateReview(4, comment)).toEqual({ comment: COMMENT_MESSAGE });
  });

  it('rejects text over the limit and reports both fields at once', () => {
    expect(validateReview(null, 'x'.repeat(REVIEW_MAX_LENGTH + 1))).toEqual({
      rating: RATING_MESSAGE,
      comment: `Keep your review under ${REVIEW_MAX_LENGTH} characters`,
    });
  });
});

describe('formatReviewDate', () => {
  it('formats the review day in Lisbon time', () => {
    // 23:30 UTC on 30 June is already 1 July in Lisbon (UTC+1 in summer).
    expect(formatReviewDate('2026-06-30T23:30:00Z')).toBe('Wed, 1 Jul 2026');
  });
});

describe('toMentor', () => {
  const profile: MentorProfileResponse = {
    id: 'mentor-a',
    username: 'Jane Doe',
    headline: 'Tutor',
    bio: 'Bio',
    location: 'Porto',
    languages: ['English'],
    linkedinUrl: '',
    skills: [],
    subjects: [],
    services: [],
    rating: 4.5,
    reviewCount: 2,
    reviews: [
      {
        id: 'r1',
        rating: 4,
        comment: 'Helpful',
        authorName: 'Rui Costa',
        createdAt: '2026-07-01T10:00:00Z',
      },
    ],
  };

  it('uses the saved rating, count and reviews', () => {
    expect(toMentor(profile)).toMatchObject({
      rating: 4.5,
      reviewCount: 2,
      reviews: [
        {
          id: 'r1',
          rating: 4,
          comment: 'Helpful',
          authorName: 'Rui Costa',
          authorInitials: 'RC',
          date: 'Wed, 1 Jul 2026',
        },
      ],
    });
  });
});

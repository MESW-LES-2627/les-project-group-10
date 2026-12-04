import { formatTicketDate, lisbonBookingTime } from './booking';

/** Same limit as the backend's `createReviewSchema`. */
export const REVIEW_MAX_LENGTH = 2000;

export const RATING_MESSAGE = 'Choose a rating from 1 to 5';
export const COMMENT_MESSAGE = 'Write a short review';

export interface ReviewFieldErrors {
  rating?: string;
  comment?: string;
}

/**
 * Checks a review before it is sent, with the same rules and messages as the
 * backend. Returns an empty object when the review is valid.
 */
export function validateReview(rating: number | null, comment: string): ReviewFieldErrors {
  const errors: ReviewFieldErrors = {};
  if (rating === null || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    errors.rating = RATING_MESSAGE;
  }
  const text = comment.trim();
  if (!text) errors.comment = COMMENT_MESSAGE;
  else if (text.length > REVIEW_MAX_LENGTH) {
    errors.comment = `Keep your review under ${REVIEW_MAX_LENGTH} characters`;
  }
  return errors;
}

/** "Mon, 6 Jul 2026", in Lisbon time like the rest of the booking pages. */
export function formatReviewDate(timestamp: string) {
  return formatTicketDate(lisbonBookingTime(timestamp).date);
}

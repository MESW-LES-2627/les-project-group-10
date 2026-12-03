import type { Mentor } from '@/api/mentors';
import { pluralize } from './mentorProfile';

/** Minimum-rating choices in the directory filters; 0 means no rating filter. */
export const MIN_RATING_OPTIONS = [
  { label: 'Any', value: 0 },
  { label: '3+', value: 3 },
  { label: '4+', value: 4 },
  { label: '4.5+', value: 4.5 },
] as const;

/** A rounded average such as 4 shown as "4.0". */
export function formatRating(rating: number): string {
  return rating.toFixed(1);
}

/** "1 review" or "12 reviews". */
export function reviewCountLabel(reviewCount: number): string {
  return pluralize(reviewCount, 'review');
}

/**
 * Whether a mentor passes the minimum-rating filter. It compares the unrounded
 * average, so 4.45 (shown as 4.5) does not pass "4.5+". Unrated mentors only
 * pass when no rating filter is active.
 */
export function meetsMinimumRating(
  mentor: Pick<Mentor, 'averageRating'>,
  minRating: number,
): boolean {
  if (minRating <= 0) return true;
  return mentor.averageRating !== null && mentor.averageRating >= minRating;
}

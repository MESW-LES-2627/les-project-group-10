import { pluralize } from './mentorProfile';

/** A rounded average such as 4 shown as "4.0". */
export function formatRating(rating: number): string {
  return rating.toFixed(1);
}

/** "1 review" or "12 reviews". */
export function reviewCountLabel(reviewCount: number): string {
  return pluralize(reviewCount, 'review');
}

import { apiPost } from './client';

export interface SessionReview {
  rating: number;
  comment: string;
  created_at: string;
}

/** `POST /api/reviews`: one review per completed, paid booking. */
export function submitReview(
  bookingId: string,
  rating: number,
  comment: string,
): Promise<{ review: SessionReview & { id: string } }> {
  return apiPost('/api/reviews', { bookingId, rating, comment });
}

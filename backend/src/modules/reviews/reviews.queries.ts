import type { PoolClient } from 'pg';
import { pool } from '../../db/pool.js';
import { HttpError } from '../../middleware/errorHandler.js';
import type { CreateReviewInput } from './reviews.schemas.js';

export interface SavedReview {
  id: string;
  rating: number;
  comment: string;
  created_at: Date;
}

// SQL condition for "this booking can still be reviewed by its student". Shared with the
// booking details query so the page and the submit endpoint use the same rule.
export const REVIEWABLE_BOOKING = `b.status = 'completed'
  AND EXISTS (SELECT 1 FROM payment WHERE booking_id = b.id AND status = 'succeeded')
  AND NOT EXISTS (SELECT 1 FROM review WHERE booking_id = b.id)`;

// Saves the review for one booking. Call it inside a transaction.
export async function createReview(
  client: PoolClient,
  studentId: string,
  input: CreateReviewInput,
): Promise<SavedReview> {
  // FOR SHARE keeps the booking's status from changing until the review is saved.
  const { rows } = await client.query<{ student_id: string; status: string; paid: boolean }>(
    `SELECT b.student_id, b.status,
            EXISTS (SELECT 1 FROM payment WHERE booking_id = b.id AND status = 'succeeded') AS paid
       FROM booking b
      WHERE b.id = $1
        FOR SHARE OF b`,
    [input.bookingId],
  );
  const booking = rows[0];
  // Someone else's booking looks the same as one that does not exist.
  if (!booking || booking.student_id !== studentId) {
    throw new HttpError(404, 'booking_not_found', 'Booking not found');
  }
  if (booking.status !== 'completed') {
    throw new HttpError(
      409,
      'booking_not_completed',
      'You can review a session once it is completed',
    );
  }
  if (!booking.paid) {
    throw new HttpError(409, 'booking_not_paid', 'Only paid sessions can be reviewed');
  }

  // The UNIQUE booking_id decides between simultaneous submissions: the first insert
  // wins and the others insert nothing.
  const inserted = await client.query<SavedReview>(
    `INSERT INTO review (booking_id, rating, comment)
     VALUES ($1, $2, $3)
     ON CONFLICT (booking_id) DO NOTHING
     RETURNING id, rating, comment, created_at`,
    [input.bookingId, input.rating, input.comment],
  );
  if (!inserted.rows[0]) {
    throw new HttpError(409, 'review_exists', 'You have already reviewed this session');
  }
  return inserted.rows[0];
}

export interface MentorReviewSummary {
  /** Average rounded to one decimal place; null while the mentor has no reviews. */
  rating: number | null;
  /** The unrounded average, used by the minimum-rating filter; null without reviews. */
  averageRating: number | null;
  reviewCount: number;
  reviews: {
    id: string;
    rating: number;
    comment: string;
    authorName: string;
    createdAt: Date;
  }[];
}

// Reviews left on bookings of this mentor's services, newest first, with the average.
// PostgreSQL averages and rounds the ratings as exact decimals (halves round up), so the
// rounded value is the same everywhere it is shown.
export async function findMentorReviews(mentorId: string): Promise<MentorReviewSummary> {
  const summary = await pool.query<{
    review_count: number;
    average_rating: number | null;
    rating: number | null;
  }>(
    `SELECT count(*)::int AS review_count,
            avg(r.rating)::float8 AS average_rating,
            round(avg(r.rating), 1)::float8 AS rating
       FROM review r
       JOIN booking b ON b.id = r.booking_id
       JOIN service s ON s.id = b.service_id
      WHERE s.mentor_id = $1`,
    [mentorId],
  );
  const { rows } = await pool.query<{
    id: string;
    rating: number;
    comment: string;
    author_name: string;
    created_at: Date;
  }>(
    `SELECT r.id, r.rating, r.comment, u.username AS author_name, r.created_at
       FROM review r
       JOIN booking b ON b.id = r.booking_id
       JOIN service s ON s.id = b.service_id
       JOIN "user" u ON u.id = b.student_id
      WHERE s.mentor_id = $1
      ORDER BY r.created_at DESC, r.id DESC`,
    [mentorId],
  );
  const { review_count, average_rating, rating } = summary.rows[0];
  return {
    rating,
    averageRating: average_rating,
    reviewCount: review_count,
    reviews: rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      authorName: row.author_name,
      createdAt: row.created_at,
    })),
  };
}

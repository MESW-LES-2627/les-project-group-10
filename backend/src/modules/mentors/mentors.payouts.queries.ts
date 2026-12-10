import { pool } from '../../db/pool.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { findRoles } from '../auth/auth.queries.js';
import { summarizeMentorPayouts } from './mentors.payouts.summary.js';
import type { MentorPayoutRow, MentorPayoutSummary } from './mentors.payouts.summary.js';

export type {
  MentorPayoutRow,
  MentorPayoutSummary,
  PayoutStatus,
} from './mentors.payouts.summary.js';
export { summarizeMentorPayouts };

export async function assertMentorPayoutAccess(userId: string): Promise<void> {
  const { isMentor } = await findRoles(userId);
  if (!isMentor) {
    throw new HttpError(403, 'not_a_mentor', 'Only mentors can view payouts');
  }
}

// Completed sessions with a succeeded payment, priced from booking.service_price_cents
// (originally agreed service price excluding the platform fee).
export async function listMentorPayouts(mentorId: string): Promise<MentorPayoutSummary> {
  await assertMentorPayoutAccess(mentorId);
  const { rows } = await pool.query<MentorPayoutRow>(
    `SELECT b.id AS "bookingId",
            p.id AS "paymentId",
            b.service_title AS "serviceTitle",
            b.scheduled_at AS "scheduledAt",
            student.username AS "studentName",
            b.service_price_cents AS "amountOwedCents",
            p.currency,
            p.payout_status AS "payoutStatus",
            p.paid_out_at AS "paidOutAt",
            p.payout_reference AS "payoutReference"
       FROM booking b
       JOIN service s ON s.id = b.service_id
       JOIN "user" student ON student.id = b.student_id
       JOIN payment p ON p.booking_id = b.id
      WHERE s.mentor_id = $1
        AND b.status = 'completed'
        AND p.status = 'succeeded'
      ORDER BY b.scheduled_at DESC, b.id DESC`,
    [mentorId],
  );
  return summarizeMentorPayouts(rows);
}

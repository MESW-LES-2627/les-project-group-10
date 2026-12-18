import { pool } from '../../db/pool.js';
import { summarizeMentorPayouts } from './mentors.payouts.summary.js';
import type { MentorPayoutRow, MentorPayoutSummary } from './mentors.payouts.summary.js';

export type {
  MentorPayoutRow,
  MentorPayoutSummary,
  PayoutStatus,
} from './mentors.payouts.summary.js';
export { summarizeMentorPayouts };

// Completed sessions with a succeeded payment, priced from booking.service_price_cents
// (originally agreed service price excluding the platform fee).
export async function listMentorPayouts(mentorId: string): Promise<MentorPayoutSummary> {
  const { rows } = await pool.query<MentorPayoutRow>(
    `SELECT b.id AS "bookingId",
            p.id AS "paymentId",
            b.service_title AS "serviceTitle",
            b.scheduled_at AS "scheduledAt",
            student.username AS "studentName",
            b.service_price_cents AS "amountOwedCents",
            p.currency,
            CASE WHEN mp.id IS NOT NULL OR legacy.id IS NOT NULL THEN 'paid' ELSE 'pending' END AS "payoutStatus",
            CASE WHEN mp.id IS NOT NULL THEN mp.payment_date::text ELSE to_char(legacy.paid_out_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS "paidOutAt",
            CASE WHEN mp.id IS NOT NULL THEN mp.reference ELSE legacy.payout_reference END AS "payoutReference"
       FROM booking b
       JOIN service s ON s.id = b.service_id
       JOIN "user" student ON student.id = b.student_id
       JOIN LATERAL (
         SELECT id, currency FROM payment
          WHERE booking_id = b.id AND status = 'succeeded'
          ORDER BY created_at, id LIMIT 1
       ) p ON true
       LEFT JOIN manual_payout_booking pb ON pb.booking_id = b.id
       LEFT JOIN manual_payout mp ON mp.id = pb.payout_id
       LEFT JOIN LATERAL (
         SELECT id, paid_out_at, payout_reference FROM payment
          WHERE booking_id = b.id AND payout_status = 'paid'
          ORDER BY created_at, id LIMIT 1
       ) legacy ON true
      WHERE s.mentor_id = $1
        AND b.status = 'completed'
      ORDER BY b.scheduled_at DESC, b.id DESC`,
    [mentorId],
  );
  return summarizeMentorPayouts(rows);
}

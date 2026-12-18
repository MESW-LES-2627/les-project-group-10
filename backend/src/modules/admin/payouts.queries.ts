import { pool } from '../../db/pool.js';
import { withTransaction } from '../../db/transaction.js';
import { HttpError } from '../../middleware/errorHandler.js';

// EXISTS avoids counting payment retries more than once. Legacy paid flags are respected.
const eligible = `b.status = 'completed'
  AND EXISTS (SELECT 1 FROM payment p WHERE p.booking_id = b.id AND p.status = 'succeeded')
  AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.booking_id = b.id AND p.payout_status = 'paid')
  AND NOT EXISTS (SELECT 1 FROM manual_payout_booking pb WHERE pb.booking_id = b.id)`;
const fields = `b.id AS "bookingId", s.mentor_id AS "mentorId", u.username AS "mentorName",
 b.service_title AS "serviceTitle", b.scheduled_at AS "scheduledAt", b.service_price_cents AS "amountCents",
 (SELECT p.currency FROM payment p WHERE p.booking_id = b.id AND p.status = 'succeeded' ORDER BY p.created_at, p.id LIMIT 1) AS currency`;
const joins = `JOIN service s ON s.id = b.service_id JOIN "user" u ON u.id = s.mentor_id`;

type Session = {
  bookingId: string;
  mentorId: string;
  mentorName: string;
  serviceTitle: string;
  scheduledAt: Date;
  amountCents: number;
  currency: string;
};

export async function listPayouts() {
  const pending = await pool.query<Session>(
    `SELECT ${fields} FROM booking b ${joins} WHERE ${eligible} ORDER BY u.username, b.scheduled_at, b.id`,
  );
  const history =
    await pool.query(`SELECT p.id, p.mentor_id AS "mentorId", u.username AS "mentorName", p.currency,
    p.amount_cents::text AS "amountCents", p.payment_date::text AS "paymentDate", p.reference,
    json_agg(json_build_object('bookingId', b.id, 'serviceTitle', b.service_title, 'scheduledAt', b.scheduled_at, 'amountCents', pb.amount_cents) ORDER BY b.scheduled_at, b.id) AS sessions
    FROM manual_payout p JOIN "user" u ON u.id = p.mentor_id JOIN manual_payout_booking pb ON pb.payout_id = p.id
    JOIN booking b ON b.id = pb.booking_id GROUP BY p.id, u.username ORDER BY p.created_at DESC, p.id`);
  return { pending: pending.rows, history: history.rows };
}

export async function createPayout(input: {
  bookingIds: string[];
  paymentDate: string;
  reference: string;
}) {
  try {
    return await withTransaction(async (client) => {
      // Lock in a consistent order, then evaluate eligibility in a fresh statement after waiting.
      await client.query(
        'SELECT id FROM booking WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [input.bookingIds],
      );
      const { rows } = await client.query<Session>(
        `SELECT ${fields} FROM booking b ${joins} WHERE b.id = ANY($1::uuid[]) AND ${eligible}`,
        [input.bookingIds],
      );
      if (
        rows.length !== input.bookingIds.length ||
        rows.some((row) => row.mentorId !== rows[0].mentorId || row.currency !== rows[0].currency)
      ) {
        throw new HttpError(
          409,
          'ineligible_payout',
          'Sessions must be pending and belong to the same mentor and currency.',
        );
      }
      const amount = rows.reduce((sum, row) => sum + row.amountCents, 0);
      const payout = await client.query<{ id: string }>(
        'INSERT INTO manual_payout (mentor_id, currency, amount_cents, payment_date, reference) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [rows[0].mentorId, rows[0].currency, amount, input.paymentDate, input.reference],
      );
      for (const row of rows)
        await client.query(
          'INSERT INTO manual_payout_booking (booking_id, payout_id, amount_cents) VALUES ($1, $2, $3)',
          [row.bookingId, payout.rows[0].id, row.amountCents],
        );
      return payout.rows[0];
    });
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23505' &&
      'constraint' in error &&
      error.constraint === 'manual_payout_booking_pkey'
    ) {
      throw new HttpError(
        409,
        'ineligible_payout',
        'Sessions must be pending and belong to the same mentor and currency.',
      );
    }
    throw error;
  }
}

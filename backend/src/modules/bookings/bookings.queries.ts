import type { PoolClient } from 'pg';
import { pool } from '../../db/pool.js';
import {
  insertBookingNotification,
  insertStudentPaymentNotification,
} from '../notifications/notifications.queries.js';
import { withTransaction } from '../../db/transaction.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { quote } from '../pricing/pricing.queries.js';
import type { StripeCheckoutInput } from './bookings.schemas.js';

const RESERVATION_MINUTES = 10;

type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'expired';
type BookingStatus = 'pending_payment' | 'confirmed' | 'completed' | 'cancelled';

async function findBookableService(client: PoolClient, serviceId: string) {
  const { rows } = await client.query<{
    id: string;
    mentor_id: string;
    title: string;
    duration_minutes: number;
    price_cents: number;
  }>(
    `SELECT s.id, s.mentor_id, s.title, s.duration_minutes, s.price_cents FROM service s
       JOIN mentor m ON m.user_id = s.mentor_id JOIN "user" u ON u.id = m.user_id
      WHERE s.id = $1 AND s.is_active AND m.onboarding_finished AND NOT u.is_banned AND NOT u.is_deleted
      FOR SHARE OF s`,
    [serviceId],
  );
  if (!rows[0]) throw new HttpError(404, 'service_not_found', 'This service is not available');
  return rows[0];
}

async function requireFreeSlot(client: PoolClient, slotId: string | undefined) {
  if (slotId) {
    const occupied = await client.query(
      "SELECT 1 FROM booking WHERE availability_slot_id = $1 AND status <> 'cancelled'",
      [slotId],
    );
    if (!occupied.rowCount) return;
  }
  throw new HttpError(409, 'slot_unavailable', 'That time is no longer available');
}

type BookableService = Awaited<ReturnType<typeof findBookableService>>;

// What the student is charged. The pricing module owns the fee rule: this only stores its result.
type Charge = { amountCents: number; feeCents: number };

async function chargeFor(client: PoolClient, service: BookableService): Promise<Charge> {
  const { totalCents, feeCents } = await quote(service.price_cents, client);
  return { amountCents: totalCents, feeCents };
}

async function insertPayment(
  client: PoolClient,
  bookingId: string,
  charge: Charge,
  currency: string,
  idempotencyKey?: string,
) {
  await client.query(
    `INSERT INTO payment (booking_id, amount_cents, fee_cents, currency, status, idempotency_key,
                          reservation_expires_at)
     VALUES ($1, $2, $3, $4, 'pending', COALESCE($5, gen_random_uuid()),
             clock_timestamp() + ($6 * interval '1 minute'))`,
    [
      bookingId,
      charge.amountCents,
      charge.feeCents,
      currency,
      idempotencyKey ?? null,
      RESERVATION_MINUTES,
    ],
  );
}

async function lockIdempotencyKey(client: PoolClient, idempotencyKey: string) {
  await client.query('SELECT pg_advisory_xact_lock(1650812275, hashtext($1))', [idempotencyKey]);
}

// A repeated request with the same key returns the booking it already created. The same key
// with different input is rejected.
export async function findReplayedBooking(
  client: PoolClient,
  userId: string,
  input: StripeCheckoutInput,
): Promise<string | undefined> {
  const previous = await client.query<{
    booking_id: string;
    student_id: string;
    service_id: string;
    date: string;
    time: string;
  }>(
    `SELECT b.id AS booking_id, b.student_id, b.service_id,
            to_char(b.scheduled_at AT TIME ZONE 'Europe/Lisbon', 'YYYY-MM-DD') AS date,
            to_char(b.scheduled_at AT TIME ZONE 'Europe/Lisbon', 'HH24:MI') AS time
       FROM payment p JOIN booking b ON b.id = p.booking_id
      WHERE p.idempotency_key = $1`,
    [input.idempotencyKey],
  );
  const existing = previous.rows[0];
  if (!existing) return undefined;
  if (
    existing.student_id !== userId ||
    existing.service_id !== input.serviceId ||
    existing.date !== input.date ||
    existing.time !== input.time
  ) {
    throw new HttpError(409, 'idempotency_key_reused', 'Start a new payment attempt');
  }
  return existing.booking_id;
}

async function requireStudent(client: PoolClient, userId: string) {
  const student = await client.query('SELECT 1 FROM student WHERE user_id = $1', [userId]);
  if (!student.rowCount)
    throw new HttpError(403, 'not_a_student', 'Only student accounts can book a session');
}

function rejectSelfBooking(service: BookableService, userId: string) {
  if (service.mentor_id === userId)
    throw new HttpError(400, 'self_booking', 'You cannot book your own session');
}

async function lockFreeSlot(
  client: PoolClient,
  service: BookableService,
  input: StripeCheckoutInput,
) {
  const slotResult = await client.query<{ id: string; starts_at: Date }>(
    `SELECT id, starts_at FROM mentor_availability_slot
      WHERE mentor_id = $1 AND service_id = $2
        AND starts_at = (($3::date + $4::time) AT TIME ZONE 'Europe/Lisbon')
        AND starts_at > clock_timestamp() FOR UPDATE`,
    [service.mentor_id, service.id, input.date, input.time],
  );
  const slot = slotResult.rows[0];
  await requireFreeSlot(client, slot?.id);
  return slot;
}

async function insertBooking(
  client: PoolClient,
  userId: string,
  service: BookableService,
  slot: { id: string; starts_at: Date },
) {
  const booking = await client.query<{ id: string }>(
    `INSERT INTO booking (student_id, service_id, scheduled_at, status, availability_slot_id,
                           service_title, service_duration_minutes, service_price_cents)
     VALUES ($1, $2, $3, 'pending_payment', $4, $5, $6, $7) RETURNING id`,
    [
      userId,
      service.id,
      slot.starts_at,
      slot.id,
      service.title,
      service.duration_minutes,
      service.price_cents,
    ],
  );
  return booking.rows[0].id;
}

// Every step takes the same client, so they all run in one transaction and the locks are taken
// in the order they are listed here.
export async function createPendingBooking(
  client: PoolClient,
  userId: string,
  input: StripeCheckoutInput,
) {
  await lockIdempotencyKey(client, input.idempotencyKey);
  const replayed = await findReplayedBooking(client, userId, input);
  if (replayed) return replayed;

  await requireStudent(client, userId);
  const service = await findBookableService(client, input.serviceId);
  rejectSelfBooking(service, userId);
  const slot = await lockFreeSlot(client, service, input);

  const bookingId = await insertBooking(client, userId, service, slot);
  await insertPayment(
    client,
    bookingId,
    await chargeFor(client, service),
    'eur',
    input.idempotencyKey,
  );
  return bookingId;
}

export async function retryBooking(
  client: PoolClient,
  bookingId: string,
  studentId: string,
  attemptId: string,
) {
  const {
    rows: [booking],
  } = await client.query<{
    service_id: string;
    availability_slot_id: string | null;
    status: BookingStatus;
  }>(
    'SELECT service_id, availability_slot_id, status FROM booking WHERE id = $1 AND student_id = $2 FOR UPDATE',
    [bookingId, studentId],
  );
  if (!booking) throw new HttpError(404, 'booking_not_found', 'Booking not found');
  const {
    rows: [previous],
  } = await client.query<{
    id: string;
    status: PaymentStatus;
    amount_cents: number;
    fee_cents: number;
    currency: string;
  }>(
    'SELECT id, status, amount_cents, fee_cents, currency FROM payment WHERE booking_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
    [bookingId],
  );
  if (
    !previous ||
    previous.id !== attemptId ||
    booking.status !== 'cancelled' ||
    !['failed', 'expired'].includes(previous.status)
  )
    return;

  // Stripe reconciliation for other expired occupants is scoped to this slot before retry starts.
  const service = await findBookableService(client, booking.service_id);
  const {
    rows: [slot],
  } = await client.query<{ id: string }>(
    'SELECT id FROM mentor_availability_slot WHERE id = $1 AND mentor_id = $2 AND starts_at > clock_timestamp() FOR UPDATE',
    [booking.availability_slot_id, service.mentor_id],
  );
  await requireFreeSlot(client, slot?.id);
  await client.query("UPDATE booking SET status = 'pending_payment' WHERE id = $1", [bookingId]);
  // A retry charges what the student was first shown, even if the rate has changed since.
  await insertPayment(
    client,
    bookingId,
    { amountCents: previous.amount_cents, feeCents: previous.fee_cents },
    previous.currency,
  );
}

export type PendingPayment = {
  id: string;
  booking_id: string;
  stripe_payment_intent_id: string | null;
  stripe_creation_started_at: Date | null;
  reservation_expires_at: Date;
  amount_cents: number;
  currency: string;
};

export type PaymentScope =
  | { kind: 'student'; studentId: string; bookingId?: string }
  | { kind: 'checkout'; checkout: StripeCheckoutInput }
  | { kind: 'retry'; studentId: string; bookingId: string };

const PENDING_PAYMENT_COLUMNS = `
  SELECT p.id, p.booking_id, p.stripe_payment_intent_id, p.stripe_creation_started_at,
         p.reservation_expires_at, p.amount_cents, p.currency
    FROM payment p JOIN booking b ON b.id = p.booking_id
   WHERE p.status = 'pending' AND b.status = 'pending_payment'`;

export async function findPendingPaymentsForStudent(studentId: string, bookingId?: string) {
  const { rows } = await pool.query<PendingPayment>(
    `${PENDING_PAYMENT_COLUMNS}
      AND b.student_id = $1 AND ($2::uuid IS NULL OR b.id = $2)`,
    [studentId, bookingId ?? null],
  );
  return rows;
}

export async function findExpiredPaymentsForCheckoutSlot(checkout: StripeCheckoutInput) {
  const { rows } = await pool.query<PendingPayment>(
    `${PENDING_PAYMENT_COLUMNS}
      AND p.reservation_expires_at <= clock_timestamp()
      AND NOT EXISTS (SELECT 1 FROM payment WHERE idempotency_key = $1)
      AND b.availability_slot_id IN (
        SELECT slot.id FROM mentor_availability_slot slot JOIN service s ON s.mentor_id = slot.mentor_id
         WHERE s.id = $2 AND slot.starts_at = (($3::date + $4::time) AT TIME ZONE 'Europe/Lisbon')
      )`,
    [checkout.idempotencyKey, checkout.serviceId, checkout.date, checkout.time],
  );
  return rows;
}

export async function findExpiredPaymentsForRetrySlot(studentId: string, bookingId: string) {
  const { rows } = await pool.query<PendingPayment>(
    `${PENDING_PAYMENT_COLUMNS}
      AND p.reservation_expires_at <= clock_timestamp()
      AND b.availability_slot_id = (
        SELECT availability_slot_id FROM booking WHERE id = $1 AND student_id = $2
      )`,
    [bookingId, studentId],
  );
  return rows;
}

export function findPendingStripePayments(scope: PaymentScope) {
  switch (scope.kind) {
    case 'student':
      return findPendingPaymentsForStudent(scope.studentId, scope.bookingId);
    case 'checkout':
      return findExpiredPaymentsForCheckoutSlot(scope.checkout);
    case 'retry':
      return findExpiredPaymentsForRetrySlot(scope.studentId, scope.bookingId);
  }
}

export async function claimPaymentIntentCreation(paymentId: string, start: boolean) {
  const { rows } = await pool.query<
    PendingPayment & {
      idempotency_key: string;
      stripe_receipt_email: string;
    }
  >(
    `UPDATE payment p
        SET stripe_creation_started_at = COALESCE(p.stripe_creation_started_at, clock_timestamp()),
            stripe_receipt_email = COALESCE(p.stripe_receipt_email, u.email),
            idempotency_key = COALESCE(p.idempotency_key, p.id)
       FROM booking b JOIN "user" u ON u.id = b.student_id
      WHERE p.id = $1 AND b.id = p.booking_id AND p.status = 'pending'
        AND b.status = 'pending_payment' AND p.stripe_payment_intent_id IS NULL
        AND (p.stripe_creation_started_at > clock_timestamp() - interval '23 hours'
          OR (p.stripe_creation_started_at IS NULL AND $2 AND p.reservation_expires_at > clock_timestamp()))
      RETURNING p.id, p.booking_id, p.stripe_payment_intent_id, p.stripe_creation_started_at,
                p.reservation_expires_at, p.amount_cents, p.currency, p.idempotency_key, p.stripe_receipt_email`,
    [paymentId, start],
  );
  return rows[0];
}

export async function attachPaymentIntent(paymentId: string, intentId: string) {
  const { rows } = await pool.query<{ reservation_expires_at: Date }>(
    `UPDATE payment p SET stripe_payment_intent_id = $2 FROM booking b
      WHERE p.id = $1 AND b.id = p.booking_id AND p.status = 'pending'
        AND b.status = 'pending_payment'
        AND (p.stripe_payment_intent_id IS NULL OR p.stripe_payment_intent_id = $2)
      RETURNING p.reservation_expires_at`,
    [paymentId, intentId],
  );
  return rows[0];
}

async function findAttemptByIntent(client: PoolClient, intentId: string) {
  const {
    rows: [payment],
  } = await client.query<{ id: string; booking_id: string }>(
    `SELECT p.id, p.booking_id FROM payment p JOIN booking b ON b.id = p.booking_id
      WHERE p.status = 'pending' AND b.status = 'pending_payment'
        AND p.stripe_payment_intent_id = $1
      FOR UPDATE OF b, p`,
    [intentId],
  );
  return payment;
}

async function findUnattachedExpiredAttempt(client: PoolClient, paymentId: string) {
  const {
    rows: [payment],
  } = await client.query<{ id: string; booking_id: string }>(
    `SELECT p.id, p.booking_id FROM payment p JOIN booking b ON b.id = p.booking_id
      WHERE p.status = 'pending' AND b.status = 'pending_payment'
        AND p.id = $1 AND p.stripe_payment_intent_id IS NULL AND p.stripe_creation_started_at IS NULL
        AND p.reservation_expires_at <= clock_timestamp()
      FOR UPDATE OF b, p`,
    [paymentId],
  );
  return payment;
}

async function applyOutcome(
  client: PoolClient,
  attempt: { id: string; booking_id: string },
  outcome: Exclude<PaymentStatus, 'pending'>,
) {
  await client.query('UPDATE payment SET status = $2 WHERE id = $1', [attempt.id, outcome]);
  await client.query('UPDATE booking SET status = $2 WHERE id = $1', [
    attempt.booking_id,
    outcome === 'succeeded' ? 'confirmed' : 'cancelled',
  ]);
  const studentId = await insertStudentPaymentNotification(client, attempt.id, outcome);
  const mentorId =
    outcome === 'succeeded'
      ? await insertBookingNotification(client, attempt.booking_id)
      : undefined;
  return { studentId, mentorId };
}

export function expireUnattachedPayment(paymentId: string) {
  return withTransaction(async (client) => {
    const attempt = await findUnattachedExpiredAttempt(client, paymentId);
    if (!attempt) return;
    return applyOutcome(client, attempt, 'expired');
  });
}

export function markStripePaymentResult(
  intentId: string,
  outcome: Exclude<PaymentStatus, 'pending'>,
) {
  return withTransaction(async (client) => {
    const attempt = await findAttemptByIntent(client, intentId);
    if (!attempt) return;
    return applyOutcome(client, attempt, outcome);
  });
}

export interface BookingRecord {
  id: string;
  status: BookingStatus;
  scheduled_at: Date;
  payment_status: PaymentStatus;
  amount_cents: number;
  fee_cents: number;
  service_id: string;
  service_title: string;
  duration_minutes: number;
  service_price_cents: number;
  mentor_id: string;
  mentor_name: string;
  mentor_headline: string;
}

// Use the booked service snapshot even if the mentor later changes it.
const BOOKING_DETAILS_SQL = `
  SELECT b.id, b.status, b.scheduled_at, p.status AS payment_status, p.amount_cents, p.fee_cents,
         b.service_id, b.service_title, b.service_duration_minutes AS duration_minutes,
         b.service_price_cents, p.id AS attempt_id,
         m.user_id AS mentor_id, u.username AS mentor_name, m.headline AS mentor_headline
    FROM booking b JOIN LATERAL (
      SELECT id, status, amount_cents, fee_cents FROM payment WHERE booking_id = b.id
       ORDER BY created_at DESC, id DESC LIMIT 1
    ) p ON true JOIN service s ON s.id = b.service_id JOIN mentor m ON m.user_id = s.mentor_id
      JOIN "user" u ON u.id = m.user_id`;

export async function findBookingForStudent(bookingId: string, studentId: string) {
  const { rows } = await pool.query<BookingRecord & { attempt_id: string }>(
    `${BOOKING_DETAILS_SQL} WHERE b.id = $1 AND b.student_id = $2`,
    [bookingId, studentId],
  );
  return rows[0];
}

export async function findUpcomingBookingsForStudent(studentId: string) {
  const { rows } = await pool.query<BookingRecord>(
    `${BOOKING_DETAILS_SQL}
      WHERE b.student_id = $1 AND b.status = 'confirmed' AND b.scheduled_at >= now() ORDER BY b.scheduled_at`,
    [studentId],
  );
  return rows;
}

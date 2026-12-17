// The one place that knows the booking and payment statuses and the rules for moving between them.
// Routes and queries call these instead of repeating the conditions. frontend/src/lib/bookingStatus.ts
// repeats the lists (the browser cannot import this file); tests/bookings/lifecycle.test.ts and
// frontend/tests/booking/bookingStatus.test.ts fail if the two drift apart.

export const BOOKING_STATUSES = ['pending_payment', 'confirmed', 'completed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'expired'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** A payment attempt that has finished: every status except 'pending'. */
export type PaymentOutcome = Exclude<PaymentStatus, 'pending'>;

/** The booking status that follows a payment result. */
export function bookingStatusAfter(outcome: PaymentOutcome): BookingStatus {
  return outcome === 'succeeded' ? 'confirmed' : 'cancelled';
}

/**
 * Whether the student may start a new payment attempt for this booking. It must be cancelled by
 * its latest attempt (failed or expired), and the caller must be retrying that very attempt, so a
 * stale page cannot retry after a newer attempt exists.
 */
export function canRetry(
  booking: { status: BookingStatus },
  latestPayment: { id: string; status: PaymentStatus } | undefined,
  attemptId: string,
): boolean {
  return (
    latestPayment !== undefined &&
    latestPayment.id === attemptId &&
    booking.status === 'cancelled' &&
    (latestPayment.status === 'failed' || latestPayment.status === 'expired')
  );
}

/**
 * SQL condition: this booking holds its availability slot. Every booking that is not cancelled
 * does, including a pending_payment one whose reservation has expired but has not been released
 * yet. This matches the unique index idx_booking_active_availability_slot, so a check that says
 * "free" can never be followed by a unique violation on insert.
 */
export function holdsSlotSql(alias: string): string {
  return `${alias}.status <> 'cancelled'`;
}

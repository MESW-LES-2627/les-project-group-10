import { describe, expect, it } from 'vitest';
import {
  BOOKING_STATUSES,
  PAYMENT_STATUSES,
  bookingStatusAfter,
  canRetry,
  holdsSlotSql,
  type BookingStatus,
  type PaymentStatus,
} from '../../src/modules/bookings/lifecycle.js';

describe('bookingStatusAfter', () => {
  it('confirms on success and cancels on failure or expiry', () => {
    expect(bookingStatusAfter('succeeded')).toBe('confirmed');
    expect(bookingStatusAfter('failed')).toBe('cancelled');
    expect(bookingStatusAfter('expired')).toBe('cancelled');
  });
});

describe('canRetry', () => {
  const attempt = (status: PaymentStatus) => ({ id: 'a1', status });

  it('allows retrying the latest failed or expired attempt of a cancelled booking', () => {
    expect(canRetry({ status: 'cancelled' }, attempt('failed'), 'a1')).toBe(true);
    expect(canRetry({ status: 'cancelled' }, attempt('expired'), 'a1')).toBe(true);
  });

  it('refuses every other combination', () => {
    for (const booking of BOOKING_STATUSES) {
      for (const payment of PAYMENT_STATUSES) {
        const allowed = booking === 'cancelled' && (payment === 'failed' || payment === 'expired');
        expect(canRetry({ status: booking as BookingStatus }, attempt(payment), 'a1')).toBe(
          allowed,
        );
      }
    }
  });

  it('refuses a stale attempt id and a booking without payments', () => {
    expect(canRetry({ status: 'cancelled' }, attempt('failed'), 'older')).toBe(false);
    expect(canRetry({ status: 'cancelled' }, undefined, 'a1')).toBe(false);
  });
});

describe('holdsSlotSql', () => {
  it('uses the given alias', () => {
    expect(holdsSlotSql('b')).toBe("b.status <> 'cancelled'");
  });
});

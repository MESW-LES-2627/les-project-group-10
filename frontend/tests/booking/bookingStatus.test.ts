import { describe, expect, it } from 'vitest';
import {
  BOOKING_STATUSES as BACKEND_BOOKING_STATUSES,
  PAYMENT_STATUSES as BACKEND_PAYMENT_STATUSES,
} from '../../../backend/src/modules/bookings/lifecycle.ts';
import { BOOKING_STATUSES, PAYMENT_STATUSES } from '@/lib/bookingStatus';

describe('status lists', () => {
  it('match the backend lifecycle module', () => {
    expect([...BOOKING_STATUSES]).toEqual([...BACKEND_BOOKING_STATUSES]);
    expect([...PAYMENT_STATUSES]).toEqual([...BACKEND_PAYMENT_STATUSES]);
  });
});

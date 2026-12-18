import { describe, expect, it } from 'vitest';
import {
  summarizeMentorPayouts,
  type MentorPayoutRow,
} from '../../src/modules/mentors/mentors.payouts.summary.js';

function row(overrides: Partial<MentorPayoutRow> = {}): MentorPayoutRow {
  return {
    bookingId: 'b-1',
    paymentId: 'p-1',
    serviceTitle: 'OOD tutoring',
    scheduledAt: new Date('2026-11-20T14:00:00Z'),
    studentName: 'Beatriz Santos',
    amountOwedCents: 1500,
    currency: 'eur',
    payoutStatus: 'pending',
    paidOutAt: null,
    payoutReference: null,
    ...overrides,
  };
}

describe('summarizeMentorPayouts', () => {
  it('returns zero totals and eur default when there are no eligible payouts', () => {
    expect(summarizeMentorPayouts([])).toEqual({
      payouts: [],
      totalsByCurrency: [
        {
          pendingTotalCents: 0,
          paidTotalCents: 0,
          pendingCount: 0,
          paidCount: 0,
          currency: 'eur',
        },
      ],
    });
  });

  it('adds only pending payouts to pendingTotalCents and excludes paid payouts', () => {
    const paidDate = new Date('2026-11-22T10:00:00Z');
    const summary = summarizeMentorPayouts([
      row({ bookingId: 'b-1', amountOwedCents: 4000, payoutStatus: 'pending' }),
      row({ bookingId: 'b-2', amountOwedCents: 1500, payoutStatus: 'pending' }),
      row({
        bookingId: 'b-3',
        amountOwedCents: 2200,
        payoutStatus: 'paid',
        paidOutAt: paidDate,
        payoutReference: 'TRANSFER-001',
      }),
    ]);

    expect(summary.totalsByCurrency[0].pendingTotalCents).toBe(5500);
    expect(summary.totalsByCurrency[0].paidTotalCents).toBe(2200);
    expect(summary.totalsByCurrency[0].pendingCount).toBe(2);
    expect(summary.totalsByCurrency[0].paidCount).toBe(1);
    expect(summary.totalsByCurrency[0].currency).toBe('eur');
  });
});

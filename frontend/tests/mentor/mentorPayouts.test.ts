import { describe, expect, it } from 'vitest';
import { formatPayoutAmount, formatPayoutCurrency, payoutStatusLabels } from '@/lib/mentorPayouts';

describe('mentorPayouts helpers', () => {
  it('formats cents with currency code', () => {
    expect(formatPayoutAmount(0, 'eur')).toBe('EUR\u00a00.00');
    expect(formatPayoutAmount(3500, 'eur')).toBe('EUR\u00a035.00');
    expect(formatPayoutCurrency('eur')).toBe('EUR');
  });

  it('maps payout statuses to display labels', () => {
    expect(payoutStatusLabels.pending).toBe('Pending');
    expect(payoutStatusLabels.paid).toBe('Paid');
  });
});

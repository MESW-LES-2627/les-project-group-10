import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPayoutSchema } from '../../src/modules/admin/payouts.schemas.js';

const valid = {
  bookingIds: ['a06dbb87-e90b-4b6a-9b2b-4c69f6e68fda'],
  paymentDate: '2026-02-28',
  reference: '  bank 123  ',
};
describe('manual payout input', () => {
  afterEach(() => vi.useRealTimers());
  it('accepts a real date and trims the reference', () => {
    expect(createPayoutSchema.parse(valid).reference).toBe('bank 123');
  });
  it('accepts the current UTC date and rejects tomorrow', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T00:01:00Z'));
    expect(createPayoutSchema.safeParse({ ...valid, paymentDate: '2026-03-01' }).success).toBe(
      true,
    );
    expect(createPayoutSchema.safeParse({ ...valid, paymentDate: '2026-03-02' }).success).toBe(
      false,
    );
  });
  it.each([
    { ...valid, paymentDate: '2026-02-30' },
    { ...valid, paymentDate: '' },
    { ...valid, reference: '   ' },
    { ...valid, bookingIds: [] },
    { ...valid, bookingIds: [valid.bookingIds[0], valid.bookingIds[0]] },
  ])('rejects invalid input', (input) =>
    expect(createPayoutSchema.safeParse(input).success).toBe(false),
  );
});

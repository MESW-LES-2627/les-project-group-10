import { describe, expect, it } from 'vitest';
import { createPayoutSchema } from '../../src/modules/admin/payouts.schemas.js';

const valid = {
  bookingIds: ['a06dbb87-e90b-4b6a-9b2b-4c69f6e68fda'],
  paymentDate: '2026-02-28',
  reference: '  bank 123  ',
};
describe('manual payout input', () => {
  it('accepts a real date and trims the reference', () => {
    expect(createPayoutSchema.parse(valid).reference).toBe('bank 123');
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

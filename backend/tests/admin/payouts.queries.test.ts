import { beforeEach, expect, it, vi } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createPayout } from '../../src/modules/admin/payouts.queries.js';

vi.mock('../../src/db/transaction.js', () => ({ withTransaction: vi.fn() }));
vi.mock('../../src/db/pool.js', () => ({ pool: {} }));

const input = { bookingIds: ['booking'], paymentDate: '2020-01-01', reference: 'ref' };
beforeEach(() => vi.resetAllMocks());

it('maps the payout booking uniqueness backstop to an eligibility conflict', async () => {
  vi.mocked(withTransaction).mockRejectedValue({
    code: '23505',
    constraint: 'manual_payout_booking_pkey',
  });
  await expect(createPayout(input)).rejects.toMatchObject({
    status: 409,
    code: 'ineligible_payout',
  });
});

it('does not hide other unique violations', async () => {
  const error = { code: '23505', constraint: 'another_constraint' };
  vi.mocked(withTransaction).mockRejectedValue(error);
  await expect(createPayout(input)).rejects.toBe(error);
});

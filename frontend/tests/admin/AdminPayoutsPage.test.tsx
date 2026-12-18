import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { apiGet, apiPost } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import AdminPayoutsPage from '@/pages/admin/AdminPayoutsPage';

vi.mock('@/auth/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/api/client', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

const session = (bookingId: string) => ({
  bookingId,
  mentorId: 'mentor',
  mentorName: 'Mentor',
  serviceTitle: `Session ${bookingId}`,
  scheduledAt: '2026-01-01T12:00:00Z',
  amountCents: 1200,
  currency: 'eur',
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue({
    user: { isAdmin: true, username: 'Admin', email: 'admin@example.com' },
  } as ReturnType<typeof useAuth>);
});

it('removes stale selections after a failed payout and retains eligible ones', async () => {
  vi.mocked(apiGet)
    .mockResolvedValueOnce({ pending: [session('one'), session('two')], history: [] })
    .mockResolvedValue({ pending: [session('two')], history: [] });
  vi.mocked(apiPost).mockRejectedValueOnce(new Error('already paid')).mockResolvedValueOnce({});
  render(
    <MemoryRouter>
      <AdminPayoutsPage />
    </MemoryRouter>,
  );
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Select booking one' }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select booking two' }));
  await userEvent.type(screen.getByLabelText('Payment date'), '2026-01-02');
  await userEvent.type(screen.getByLabelText('Payment reference'), 'ref');
  await userEvent.click(screen.getByRole('button', { name: 'Record payout' }));
  await waitFor(() =>
    expect(screen.queryByRole('checkbox', { name: 'Select booking one' })).not.toBeInTheDocument(),
  );
  expect(screen.getByRole('checkbox', { name: 'Select booking two' })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Record payout' }));
  await waitFor(() =>
    expect(apiPost).toHaveBeenLastCalledWith(
      '/api/admin/payouts',
      expect.objectContaining({ bookingIds: ['two'] }),
    ),
  );
});

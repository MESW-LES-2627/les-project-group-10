import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { getMentorPayouts } from '@/api/mentorPayouts';
import type { MentorPayoutRecord, MentorPayoutsSummary } from '@/api/mentorPayouts';
import { useAuth } from '@/auth/useAuth';
import type { AuthContextValue } from '@/auth/authContext';
import MentorPayoutsPage from '@/pages/dashboard/MentorPayoutsPage';

vi.mock('@/api/mentorPayouts', () => ({ getMentorPayouts: vi.fn() }));
vi.mock('@/auth/useAuth', () => ({ useAuth: vi.fn() }));

const pendingPayout: MentorPayoutRecord = {
  bookingId: '30000000-0000-0000-0000-000000000002',
  paymentId: '40000000-0000-0000-0000-000000000002',
  serviceTitle: 'Database design session',
  scheduledAt: '2026-11-20T10:00:00Z',
  studentName: 'Tiago Ferreira',
  amountOwedCents: 4000,
  currency: 'eur',
  payoutStatus: 'pending',
  paidOutAt: null,
  payoutReference: null,
};

const paidPayout: MentorPayoutRecord = {
  bookingId: '30000000-0000-0000-0000-000000000001',
  paymentId: '40000000-0000-0000-0000-000000000001',
  serviceTitle: 'OOD tutoring (1h)',
  scheduledAt: '2026-11-15T15:00:00Z',
  studentName: 'Beatriz Santos',
  amountOwedCents: 1500,
  currency: 'eur',
  payoutStatus: 'paid',
  paidOutAt: '2026-11-18T12:00:00Z',
  payoutReference: 'SEED-TRANSFER-0001',
};

let auth: AuthContextValue;

function open() {
  const router = createMemoryRouter(
    [{ path: '/dashboard/payouts', element: <MentorPayoutsPage /> }],
    { initialEntries: ['/dashboard/payouts'] },
  );
  return render(<RouterProvider router={router} />);
}

beforeEach(() => {
  vi.resetAllMocks();
  auth = {
    user: {
      id: 'mentor-1',
      username: 'Rui Costa',
      email: 'rui@example.com',
      isStudent: false,
      isMentor: true,
      isAdmin: false,
      onboardingFinished: true,
    },
    loading: false,
    refresh: vi.fn(),
    login: vi.fn(),
    registerStudent: vi.fn(),
    registerMentor: vi.fn(),
    logout: vi.fn(),
  };
  vi.mocked(useAuth).mockImplementation(() => auth);
  const initialSummary: MentorPayoutsSummary = {
    payouts: [pendingPayout, paidPayout],
    totalsByCurrency: [
      {
        pendingTotalCents: 4000,
        paidTotalCents: 1500,
        pendingCount: 1,
        paidCount: 1,
        currency: 'eur',
      },
    ],
  };
  vi.mocked(getMentorPayouts).mockResolvedValue(initialSummary);
});

afterEach(cleanup);

describe('MentorPayoutsPage', () => {
  it('lists completed sessions with booking ref, service, date, amount owed, currency, totals, and statuses', async () => {
    open();

    const summary = within(await screen.findByRole('region', { name: 'Payout summary' }));
    expect(summary.getByText(/EUR\s*40\.00/)).toBeInTheDocument();
    expect(summary.getByText(/EUR\s*15\.00/)).toBeInTheDocument();

    const list = screen.getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);

    expect(items[0]).toHaveTextContent(pendingPayout.serviceTitle);
    expect(items[0]).toHaveTextContent(pendingPayout.bookingId);
    expect(items[0]).toHaveTextContent(/EUR\s*40\.00/);
    expect(items[0]).toHaveTextContent('EUR');
    expect(items[0]).toHaveTextContent('Pending');
    expect(within(items[0]).queryByText('Paid')).not.toBeInTheDocument();

    expect(items[1]).toHaveTextContent(paidPayout.serviceTitle);
    expect(items[1]).toHaveTextContent(paidPayout.bookingId);
    expect(items[1]).toHaveTextContent(/EUR\s*15\.00/);
    expect(items[1]).toHaveTextContent('Paid');
    expect(items[1]).toHaveTextContent('SEED-TRANSFER-0001');
    expect(screen.queryByRole('button', { name: /mark as paid/i })).not.toBeInTheDocument();
  });

  it('shows updated paid status, date, and reference after refreshing', async () => {
    const user = userEvent.setup();
    vi.mocked(getMentorPayouts)
      .mockResolvedValueOnce({
        payouts: [pendingPayout],
        totalsByCurrency: [
          {
            pendingTotalCents: 4000,
            paidTotalCents: 0,
            pendingCount: 1,
            paidCount: 0,
            currency: 'eur',
          },
        ],
      })
      .mockResolvedValueOnce({
        payouts: [
          {
            ...pendingPayout,
            payoutStatus: 'paid',
            paidOutAt: '2026-12-02',
            payoutReference: 'ADMIN-TRANSFER-42',
          },
        ],
        totalsByCurrency: [
          {
            pendingTotalCents: 0,
            paidTotalCents: 4000,
            pendingCount: 0,
            paidCount: 1,
            currency: 'eur',
          },
        ],
      });

    open();
    await screen.findByText('Pending');

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText('ADMIN-TRANSFER-42');

    const summary = within(screen.getByRole('region', { name: 'Payout summary' }));
    expect(summary.getByText(/EUR\s*0\.00/)).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText(/2 Dec 2026/)).toBeInTheDocument();
  });

  it('shows an empty state and zero pending total when no completed sessions qualify', async () => {
    vi.mocked(getMentorPayouts).mockResolvedValueOnce({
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

    open();
    expect(await screen.findByText('No eligible completed sessions yet.')).toBeInTheDocument();
    const summary = within(screen.getByRole('region', { name: 'Payout summary' }));
    expect(summary.getAllByText(/EUR\s*0\.00/)).toHaveLength(2);
  });

  it('shows separate totals for each currency', async () => {
    vi.mocked(getMentorPayouts).mockResolvedValueOnce({
      payouts: [pendingPayout, { ...paidPayout, currency: 'usd' }],
      totalsByCurrency: [
        {
          currency: 'eur',
          pendingTotalCents: 4000,
          paidTotalCents: 0,
          pendingCount: 1,
          paidCount: 0,
        },
        {
          currency: 'usd',
          pendingTotalCents: 0,
          paidTotalCents: 1500,
          pendingCount: 0,
          paidCount: 1,
        },
      ],
    });
    open();
    const summary = within(await screen.findByRole('region', { name: 'Payout summary' }));
    expect(summary.getByText(/EUR\s*40\.00/)).toBeInTheDocument();
    expect(summary.getByText(/USD\s*15\.00/)).toBeInTheDocument();
  });

  it('guards non-mentors and shows retry on load error', async () => {
    const user = userEvent.setup();
    vi.mocked(getMentorPayouts).mockRejectedValueOnce(new ApiError(500, 'Server unavailable'));
    const view = open();

    expect(await screen.findByRole('alert')).toHaveTextContent('Server unavailable');
    await user.click(screen.getByRole('button', { name: 'Retry loading' }));
    await screen.findByText(pendingPayout.serviceTitle);
    view.unmount();

    auth = { ...auth, user: { ...auth.user!, isMentor: false, isStudent: true } };
    open();
    expect(screen.getByRole('alert')).toHaveTextContent('Only mentors can view payouts.');
  });
});

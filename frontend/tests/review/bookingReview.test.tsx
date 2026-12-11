import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getBookingHistoryDetails } from '@/api/bookingHistory';
import type { BookingHistoryDetails } from '@/api/bookingHistory';
import { submitReview } from '@/api/reviews';
import { useAuth } from '@/auth/useAuth';
import StudentBookingDetailsPage from '@/pages/dashboard/StudentBookingDetailsPage';

vi.mock('@/api/bookingHistory', () => ({ getBookingHistoryDetails: vi.fn() }));
vi.mock('@/api/reviews', () => ({ submitReview: vi.fn() }));
vi.mock('@/auth/useAuth', () => ({ useAuth: vi.fn() }));

const completed: BookingHistoryDetails = {
  id: 'booking-1',
  status: 'completed',
  scheduled_at: '2026-07-01T14:00:00Z',
  service_title: 'Database tutoring',
  duration_minutes: 60,
  service_price_cents: 3000,
  mentor_name: 'Mentor da Silva',
  payments: [
    {
      id: 'pay-1',
      status: 'succeeded',
      amount_cents: 3150,
      fee_cents: 150,
      currency: 'eur',
      created_at: '2026-06-30T10:00:00Z',
    },
  ],
  joining_details: null,
  review: null,
  can_review: true,
};

function open() {
  const router = createMemoryRouter(
    [{ path: '/dashboard/bookings/:bookingId', element: <StudentBookingDetailsPage /> }],
    { initialEntries: ['/dashboard/bookings/booking-1'] },
  );
  render(<RouterProvider router={router} />);
}

async function reviewSection() {
  return within(await screen.findByRole('region', { name: 'Your review' }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue({
    user: { id: 'student-1', username: 'Student', email: 's@example.com', isStudent: true },
    loading: false,
  } as unknown as ReturnType<typeof useAuth>);
});

describe('reviewing a session from its booking details', () => {
  it('submits a review and shows it in place of the form', async () => {
    vi.mocked(getBookingHistoryDetails).mockResolvedValue({ booking: completed });
    vi.mocked(submitReview).mockResolvedValue({
      review: {
        id: 'review-1',
        rating: 5,
        comment: 'Great session',
        created_at: '2026-07-02T09:00:00Z',
      },
    });
    open();
    const user = userEvent.setup();
    const section = await reviewSection();

    await user.click(section.getByRole('radio', { name: '5 stars' }));
    await user.type(section.getByLabelText('Your review'), 'Great session');
    await user.click(section.getByRole('button', { name: 'Submit review' }));

    expect(await section.findByText('Great session')).toBeInTheDocument();
    expect(section.getByRole('img', { name: 'Rated 5 out of 5 stars' })).toBeInTheDocument();
    expect(section.queryByRole('button', { name: 'Submit review' })).not.toBeInTheDocument();
  });

  it('shows the saved review after a refresh instead of the form', async () => {
    vi.mocked(getBookingHistoryDetails).mockResolvedValue({
      booking: {
        ...completed,
        review: { rating: 3, comment: 'Good pace', created_at: '2026-07-02T09:00:00Z' },
        can_review: false,
      },
    });
    open();
    const section = await reviewSection();

    expect(section.getByText('Good pace')).toBeInTheDocument();
    expect(section.getByRole('img', { name: 'Rated 3 out of 5 stars' })).toBeInTheDocument();
    expect(section.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('explains that an unpaid completed session cannot be reviewed yet', async () => {
    vi.mocked(getBookingHistoryDetails).mockResolvedValue({
      booking: { ...completed, payments: [], can_review: false },
    });
    open();
    const section = await reviewSection();

    expect(section.getByText(/once its payment has succeeded/)).toBeInTheDocument();
    expect(section.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('has no review section for a session that is not completed', async () => {
    vi.mocked(getBookingHistoryDetails).mockResolvedValue({
      booking: { ...completed, status: 'confirmed', can_review: false },
    });
    open();

    expect(await screen.findByText('Database tutoring')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your review' })).not.toBeInTheDocument();
  });
});

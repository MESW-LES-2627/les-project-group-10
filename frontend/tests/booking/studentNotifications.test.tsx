import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getStudentPaymentNotifications,
  markStudentPaymentNotificationRead,
} from '@/api/notifications';
import { BookingNotifications } from '@/components/dashboard/BookingNotifications';

vi.mock('@/api/notifications', () => ({
  getBookingNotifications: vi.fn(),
  getStudentPaymentNotifications: vi.fn(),
  markBookingNotificationRead: vi.fn(),
  markStudentPaymentNotificationRead: vi.fn(),
}));
vi.mock('@/lib/pusher', () => ({ isPusherConfigured: () => false, getPusher: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getStudentPaymentNotifications).mockResolvedValue({
    notifications: [
      {
        payment_id: 'payment-1',
        booking_id: 'booking-1',
        outcome: 'failed',
        service_title: 'Maths',
        scheduled_at: '2030-07-01T14:00:00Z',
        created_at: '2030-06-01T14:00:00Z',
        read_at: null,
      },
    ],
  });
  vi.mocked(markStudentPaymentNotificationRead).mockResolvedValue();
});

describe('student payment notifications', () => {
  it.each([
    ['succeeded', 'Booking confirmed'],
    ['failed', 'Payment failed'],
    ['expired', 'Reservation expired'],
  ] as const)('shows the %s outcome', async (outcome, label) => {
    const result = await getStudentPaymentNotifications();
    result.notifications[0].outcome = outcome;
    const router = createMemoryRouter([
      { path: '/', element: <BookingNotifications userId="student" isStudent isMentor={false} /> },
    ]);
    renderWithRouter(router);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText(`${label} · Maths`)).toBeInTheDocument();
  });

  it('marks a notice read and opens its booking', async () => {
    const router = createMemoryRouter([
      { path: '/', element: <BookingNotifications userId="student" isStudent isMentor={false} /> },
      { path: '/dashboard/bookings/:bookingId', element: <p>Booking details</p> },
    ]);
    renderWithRouter(router);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await userEvent.click(await screen.findByRole('button', { name: /Payment failed · Maths/ }));
    await waitFor(() =>
      expect(markStudentPaymentNotificationRead).toHaveBeenCalledWith('payment-1'),
    );
    expect(await screen.findByText('Booking details')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/dashboard/bookings/booking-1');
  });

  it('shows an error and stays on the notice when saving the read state fails', async () => {
    vi.mocked(markStudentPaymentNotificationRead).mockRejectedValue(new Error('offline'));
    const router = createMemoryRouter([
      { path: '/', element: <BookingNotifications userId="student" isStudent isMentor={false} /> },
    ]);
    renderWithRouter(router);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await userEvent.click(await screen.findByRole('button', { name: /Payment failed · Maths/ }));
    expect(await screen.findByText(/Could not mark the notification as read/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });
});

function renderWithRouter(router: ReturnType<typeof createMemoryRouter>) {
  return render(<RouterProvider router={router} />);
}

import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getBookingHistoryDetails, getMentorSession } from '@/api/bookingHistory';
import type { BookingHistoryDetails } from '@/api/bookingHistory';
import { useAuth } from '@/auth/useAuth';
import MentorSessionDetailsPage from '@/pages/dashboard/MentorSessionDetailsPage';
import StudentBookingDetailsPage from '@/pages/dashboard/StudentBookingDetailsPage';

vi.mock('@/api/bookingHistory', () => ({
  getBookingHistoryDetails: vi.fn(),
  getMentorSession: vi.fn(),
  saveJoiningDetails: vi.fn(),
}));
vi.mock('@/auth/useAuth', () => ({ useAuth: vi.fn() }));

const student: BookingHistoryDetails = {
  id: 'booking-1',
  status: 'confirmed',
  scheduled_at: '2030-07-01T14:00:00Z',
  service_title: 'Database tutoring',
  duration_minutes: 60,
  service_price_cents: 3000,
  mentor_name: 'Mentor da Silva',
  joining_details: {
    instructions: 'Bring your notes.',
    meeting_url: 'https://example.com/session',
  },
  review: null,
  can_review: false,
  payments: [
    {
      id: 'p1',
      status: 'succeeded',
      amount_cents: 3150,
      fee_cents: 150,
      currency: 'eur',
      created_at: '2030-06-30T10:00:00Z',
    },
  ],
};

const mentor: Awaited<ReturnType<typeof getMentorSession>>['session'] = {
  id: 'booking-1',
  status: 'confirmed',
  scheduled_at: '2030-07-01T14:00:00Z',
  service_title: 'Database tutoring',
  duration_minutes: 60,
  student_name: 'Mariana Costa',
  payment_status: 'succeeded',
  fee_cents: 150,
  joining_details: student.joining_details,
};

function signIn(role: 'student' | 'mentor') {
  vi.mocked(useAuth).mockReturnValue({
    user: {
      id: `${role}-id`,
      username: role,
      email: `${role}@example.com`,
      isStudent: role === 'student',
      isMentor: role === 'mentor',
      isAdmin: false,
      onboardingFinished: true,
    },
    loading: false,
    refresh: vi.fn(),
    login: vi.fn(),
    registerStudent: vi.fn(),
    registerMentor: vi.fn(),
    logout: vi.fn(),
  });
}

function open(path: string, routePath: string, element: React.ReactElement) {
  const router = createMemoryRouter([{ path: routePath, element }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

const openStudent = () =>
  open(
    '/dashboard/bookings/booking-1',
    '/dashboard/bookings/:bookingId',
    <StudentBookingDetailsPage />,
  );
const openMentor = () =>
  open(
    '/dashboard/mentor-sessions/booking-1',
    '/dashboard/mentor-sessions/:bookingId',
    <MentorSessionDetailsPage />,
  );

beforeEach(() => {
  vi.resetAllMocks();
});

describe('Open chat link on the student booking page', () => {
  beforeEach(() => signIn('student'));

  it('links to the chat for a confirmed booking with a succeeded payment', async () => {
    vi.mocked(getBookingHistoryDetails).mockResolvedValue({ booking: student });
    openStudent();
    const link = await screen.findByRole('link', { name: 'Open chat' });
    expect(link).toHaveAttribute('href', '/dashboard/bookings/booking-1/chat');
    expect(screen.getByRole('link', { name: 'Join session' })).toHaveAttribute(
      'href',
      'https://example.com/session',
    );
  });

  it.each([
    ['still pending payment', { status: 'pending_payment' as const }],
    [
      'confirmed but the payment failed',
      { payments: [{ ...student.payments[0], status: 'failed' as const }] },
    ],
  ])('hides the link when the booking is %s', async (_label, override) => {
    vi.mocked(getBookingHistoryDetails).mockResolvedValue({ booking: { ...student, ...override } });
    openStudent();
    await screen.findByRole('heading', { name: 'Database tutoring' });
    expect(screen.queryByRole('link', { name: 'Open chat' })).not.toBeInTheDocument();
  });
});

describe('Open chat link on the mentor session page', () => {
  beforeEach(() => signIn('mentor'));

  it('links to the chat for a confirmed, paid session', async () => {
    vi.mocked(getMentorSession).mockResolvedValue({ session: mentor });
    openMentor();
    const link = await screen.findByRole('link', { name: 'Open chat' });
    expect(link).toHaveAttribute('href', '/dashboard/bookings/booking-1/chat');
    expect(screen.getByRole('textbox', { name: 'Joining instructions' })).toHaveValue(
      'Bring your notes.',
    );
  });

  it.each([
    [
      'still pending payment',
      { status: 'pending_payment' as const, payment_status: 'pending' as const },
    ],
    ['confirmed but unpaid', { payment_status: null }],
  ])('hides the link when the session is %s', async (_label, override) => {
    vi.mocked(getMentorSession).mockResolvedValue({ session: { ...mentor, ...override } });
    openMentor();
    await screen.findByRole('heading', { name: 'Database tutoring' });
    expect(screen.queryByRole('link', { name: 'Open chat' })).not.toBeInTheDocument();
  });
});

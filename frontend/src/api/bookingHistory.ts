import { apiGet, apiPut } from './client';
import type { SessionReview } from './reviews';

interface BookingSnapshot {
  id: string;
  status: 'pending_payment' | 'confirmed' | 'completed' | 'cancelled';
  scheduled_at: string;
  service_title: string;
  duration_minutes: number;
}

export interface BookingHistorySummary extends BookingSnapshot {
  service_price_cents: number;
  mentor_name: string;
}

export interface PaymentAttempt {
  id: string;
  status: 'pending' | 'succeeded' | 'failed' | 'expired';
  amount_cents: number;
  /** The platform fee that was charged with this payment; amount_cents already includes it. */
  fee_cents: number;
  currency: string;
  created_at: string;
}

export interface BookingHistory {
  pastBookings: BookingHistorySummary[];
  paymentBookings: (BookingHistorySummary & { latest_payment: PaymentAttempt })[];
}

export interface JoiningDetails {
  instructions: string | null;
  meeting_url: string | null;
}

export interface BookingHistoryDetails extends BookingHistorySummary {
  payments: PaymentAttempt[];
  joining_details: JoiningDetails | null;
  /** The student's review of this session, once they have left one. */
  review: SessionReview | null;
  /** True when the session is completed, paid, and not reviewed yet. */
  can_review: boolean;
}

export interface MentorSession extends BookingSnapshot {
  student_name: string;
  payment_status: PaymentAttempt['status'] | null;
  fee_cents: number | null;
}

export interface MentorSessionHistory {
  upcoming: MentorSession[];
  past: MentorSession[];
}

export function getBookingHistory(): Promise<BookingHistory> {
  return apiGet('/api/bookings/history');
}

export function getBookingHistoryDetails(
  bookingId: string,
): Promise<{ booking: BookingHistoryDetails }> {
  return apiGet(`/api/bookings/history/${encodeURIComponent(bookingId)}`);
}

export function getMentorSessions(): Promise<MentorSessionHistory> {
  return apiGet('/api/bookings/mentor-sessions');
}

export function getMentorSession(
  bookingId: string,
): Promise<{ session: MentorSession & { joining_details: JoiningDetails | null } }> {
  return apiGet(`/api/bookings/mentor-sessions/${encodeURIComponent(bookingId)}`);
}

export function saveJoiningDetails(
  bookingId: string,
  details: JoiningDetails,
): Promise<{ joining_details: JoiningDetails }> {
  return apiPut(
    `/api/bookings/mentor-sessions/${encodeURIComponent(bookingId)}/joining-details`,
    details,
  );
}

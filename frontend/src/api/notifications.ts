import { apiGet, apiPatch } from './client';

export interface BookingNotification {
  booking_id: string;
  created_at: string;
  student_name: string;
  service_title: string;
  scheduled_at: string;
  read_at: string | null;
}

export function getBookingNotifications() {
  return apiGet<{ notifications: BookingNotification[] }>('/api/notifications');
}

export function markBookingNotificationRead(bookingId: string) {
  return apiPatch<void>(`/api/notifications/${bookingId}/read`, {});
}

export interface StudentPaymentNotification {
  payment_id: string;
  booking_id: string;
  outcome: 'succeeded' | 'failed' | 'expired';
  service_title: string;
  scheduled_at: string;
  created_at: string;
  read_at: string | null;
}

export function getStudentPaymentNotifications() {
  return apiGet<{ notifications: StudentPaymentNotification[] }>('/api/notifications/student');
}

export function markStudentPaymentNotificationRead(paymentId: string) {
  return apiPatch<void>(`/api/notifications/student/${paymentId}/read`, {});
}

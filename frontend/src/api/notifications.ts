import { apiGet, apiPatch } from './client';

export interface BookingNotification {
  booking_id: string;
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

export const BOOKING_NOTIFICATION_EVENT = 'notification:new';

export function notificationChannel(userId: string) {
  return `private-notifications-${userId}`;
}

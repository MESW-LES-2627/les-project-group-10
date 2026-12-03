import { pusher } from '../chat/pusher.js';
import { BOOKING_NOTIFICATION_EVENT, notificationChannel } from './channels.js';

export async function publishBookingNotification(mentorId: string) {
  try {
    await pusher.trigger(notificationChannel(mentorId), BOOKING_NOTIFICATION_EVENT, {});
  } catch (error) {
    console.error(
      'Could not publish booking notification:',
      error instanceof Error ? error.message : error,
    );
  }
}

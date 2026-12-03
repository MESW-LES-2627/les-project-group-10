export const MESSAGE_EVENT = 'message:new';

const CHANNEL_PREFIX = 'private-booking-';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The private Pusher channel that carries one booking's chat. */
export function channelForBooking(bookingId: string): string {
  return `${CHANNEL_PREFIX}${bookingId}`;
}

/** The booking id inside a channel name, or null if the name is not a booking channel. */
export function bookingIdFromChannel(channelName: string): string | null {
  if (!channelName.startsWith(CHANNEL_PREFIX)) return null;
  const bookingId = channelName.slice(CHANNEL_PREFIX.length);
  return UUID_PATTERN.test(bookingId) ? bookingId : null;
}

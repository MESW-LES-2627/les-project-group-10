import Pusher from 'pusher-js';

// Logs every Pusher step to the browser console, in development only.
Pusher.logToConsole = import.meta.env.DEV;

export const MESSAGE_EVENT = 'message:new';

export function channelForBooking(bookingId: string): string {
  return `private-booking-${bookingId}`;
}

let client: Pusher | null = null;

/** False when VITE_PUSHER_KEY is missing; the chat then works without live updates. */
export function isPusherConfigured(): boolean {
  return Boolean(import.meta.env.VITE_PUSHER_KEY);
}

/** One shared connection for the whole app, opened on first use. */
export function getPusher(): Pusher {
  client ??= new Pusher(import.meta.env.VITE_PUSHER_KEY, {
    cluster: import.meta.env.VITE_PUSHER_CLUSTER,
    // Same-origin request through the Vite proxy, so the session cookie goes along.
    channelAuthorization: { endpoint: '/api/pusher/auth', transport: 'ajax' },
  });
  return client;
}

/** This tab's socket id. Sent with each message so the server can skip this tab. */
export function getSocketId(): string | undefined {
  return client?.connection.socket_id || undefined;
}

/** Closes the connection on logout, so the next user starts clean. */
export function disconnectPusher(): void {
  client?.disconnect();
  client = null;
}

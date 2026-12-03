import { describe, expect, it } from 'vitest';
import { bookingIdFromChannel, channelForBooking } from '../../src/modules/chat/channels.js';
import {
  MESSAGE_MAX_LENGTH,
  bookingParamsSchema,
  pusherAuthSchema,
  sendMessageSchema,
} from '../../src/modules/chat/schemas.js';

const clientMessageId = '5b0f5a52-8a0e-4c4b-9a43-2f7f1d6f0c11';
const bookingId = '0e5c9f2a-3b7d-4a61-8f2e-9d4c1b7a6e30';

describe('sendMessageSchema', () => {
  it('trims surrounding whitespace', () => {
    const result = sendMessageSchema.parse({ clientMessageId, body: '  Hi there \n' });
    expect(result.body).toBe('Hi there');
  });

  it.each(['', ' ', '\n\t  '])('rejects the blank body %j', (body) => {
    expect(sendMessageSchema.safeParse({ clientMessageId, body }).success).toBe(false);
  });

  it('accepts the maximum length and rejects one character more', () => {
    const ok = 'a'.repeat(MESSAGE_MAX_LENGTH);
    expect(sendMessageSchema.safeParse({ clientMessageId, body: ok }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ clientMessageId, body: `${ok}a` }).success).toBe(false);
  });

  it('requires a UUID clientMessageId', () => {
    expect(sendMessageSchema.safeParse({ clientMessageId: 'abc', body: 'Hi' }).success).toBe(false);
  });

  it('accepts a Pusher socket id and rejects a malformed one', () => {
    const base = { clientMessageId, body: 'Hi' };
    expect(sendMessageSchema.safeParse({ ...base, socketId: '1234.5678' }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ ...base, socketId: 'not-a-socket' }).success).toBe(false);
  });
});

describe('bookingParamsSchema', () => {
  it('accepts a UUID and rejects anything else', () => {
    expect(bookingParamsSchema.safeParse({ bookingId }).success).toBe(true);
    expect(bookingParamsSchema.safeParse({ bookingId: 'not-a-uuid' }).success).toBe(false);
  });
});

describe('pusherAuthSchema', () => {
  it('needs a socket id and a channel name', () => {
    const channel_name = channelForBooking(bookingId);
    expect(pusherAuthSchema.safeParse({ socket_id: '1234.5678', channel_name }).success).toBe(true);
    expect(pusherAuthSchema.safeParse({ socket_id: '1234.5678' }).success).toBe(false);
    expect(pusherAuthSchema.safeParse({ socket_id: 'bad', channel_name }).success).toBe(false);
  });
});

describe('booking channels', () => {
  it('round-trips a booking id', () => {
    expect(bookingIdFromChannel(channelForBooking(bookingId))).toBe(bookingId);
  });

  it.each([
    `private-user-${bookingId}`,
    `presence-booking-${bookingId}`,
    'private-booking-123',
    'private-booking-',
  ])('rejects %s', (channelName) => {
    expect(bookingIdFromChannel(channelName)).toBeNull();
  });
});

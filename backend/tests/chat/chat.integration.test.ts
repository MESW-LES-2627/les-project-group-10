import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Pusher is replaced, so these tests never reach the network and need no Pusher account.
const pusherMock = vi.hoisted(() => ({
  trigger: vi.fn(),
  authorizeChannel: vi.fn(() => ({ auth: 'test-key:test-signature' })),
}));
vi.mock('../../src/modules/chat/pusher.js', () => ({ pusher: pusherMock }));

import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { createSessionToken } from '../../src/modules/auth/session.js';

let server: Server;
let origin: string;
const users: string[] = [];

async function newUser(username: string, role: 'student' | 'mentor' | 'both') {
  const id = randomUUID();
  users.push(id);
  await pool.query(
    'INSERT INTO "user" (id, username, email, password_hash) VALUES ($1, $2, $3, $4)',
    [id, username, `${id}@example.com`, 'unused'],
  );
  if (role !== 'mentor') {
    await pool.query('INSERT INTO student (user_id) VALUES ($1)', [id]);
  }
  if (role !== 'student') {
    await pool.query('INSERT INTO mentor (user_id, bio) VALUES ($1, $2)', [id, 'Chat fixture']);
  }
  return id;
}

async function newService(mentorId: string) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO service (mentor_id, title, description, price_cents, duration_minutes)
     VALUES ($1, 'Chat session', 'Chat fixture', 3000, 60) RETURNING id`,
    [mentorId],
  );
  return rows[0].id;
}

async function newBooking(
  studentId: string,
  serviceId: string,
  bookingStatus: string,
  paymentStatus: string,
  // When the session starts, relative to now. The fixture service lasts 60 minutes.
  startsIn = '1 day',
) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO booking (student_id, service_id, scheduled_at, status)
     VALUES ($1, $2, now() + $4::interval, $3) RETURNING id`,
    [studentId, serviceId, bookingStatus, startsIn],
  );
  await pool.query(
    `INSERT INTO payment (booking_id, status, amount_cents, fee_cents, currency, stripe_payment_intent_id)
     VALUES ($1, $2, 3000, 150, 'eur', $3)`,
    [rows[0].id, paymentStatus, `pi_${randomUUID()}`],
  );
  return rows[0].id;
}

const asUser = (userId?: string): Record<string, string> =>
  userId ? { Cookie: `session=${createSessionToken(userId)}` } : {};

const messagesPath = (bookingId: string) => `/api/bookings/${bookingId}/messages`;

const read = (userId: string | undefined, bookingId: string) =>
  fetch(`${origin}${messagesPath(bookingId)}`, { headers: asUser(userId) });

const send = (
  userId: string | undefined,
  bookingId: string,
  body: string,
  clientMessageId: string = randomUUID(),
  socketId?: string,
) =>
  fetch(`${origin}${messagesPath(bookingId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...asUser(userId) },
    body: JSON.stringify({ clientMessageId, body, socketId }),
  });

// pusher-js sends the subscription request form-encoded, not as JSON.
const subscribe = (userId: string | undefined, channelName: string) =>
  fetch(`${origin}/api/pusher/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...asUser(userId) },
    body: new URLSearchParams({ socket_id: '1234.5678', channel_name: channelName }),
  });

const channelOf = (bookingId: string) => `private-booking-${bookingId}`;

async function countMessages(bookingId: string) {
  const { rows } = await pool.query<{ count: string }>(
    'SELECT count(*) FROM message WHERE booking_id = $1',
    [bookingId],
  );
  return Number(rows[0].count);
}

let student: string;
let mentor: string;
let outsider: string;
let otherMentor: string;
let paid: string;
let secondPaid: string;
let pending: string;
let failedPayment: string;
let otherPaid: string;
let both: string;
let running: string;
let ended: string;
let bothAsMentor: string;
let bothAsStudent: string;

const inbox = (userId: string | undefined) =>
  fetch(`${origin}/api/chats`, { headers: asUser(userId) });

beforeAll(async () => {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { env: process.env });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test listener');
  origin = `http://127.0.0.1:${address.port}`;

  student = await newUser('Chat Student', 'student');
  outsider = await newUser('Chat Outsider', 'student');
  mentor = await newUser('Chat Mentor', 'mentor');
  otherMentor = await newUser('Chat Other Mentor', 'mentor');
  const service = await newService(mentor);
  const otherService = await newService(otherMentor);

  paid = await newBooking(student, service, 'confirmed', 'succeeded');
  secondPaid = await newBooking(student, service, 'confirmed', 'succeeded');
  pending = await newBooking(student, service, 'pending_payment', 'pending');
  failedPayment = await newBooking(student, service, 'confirmed', 'failed');
  otherPaid = await newBooking(outsider, otherService, 'confirmed', 'succeeded');

  // A session in progress (started 10 minutes ago) and one that ended an hour ago.
  running = await newBooking(student, service, 'confirmed', 'succeeded', '-10 minutes');
  ended = await newBooking(student, service, 'confirmed', 'succeeded', '-2 hours');

  // A user who is a student and a mentor: one booking of each kind.
  both = await newUser('Chat Both', 'both');
  const bothService = await newService(both);
  bothAsMentor = await newBooking(student, bothService, 'confirmed', 'succeeded');
  bothAsStudent = await newBooking(both, service, 'confirmed', 'succeeded');
});

beforeEach(async () => {
  await pool.query(
    'DELETE FROM message WHERE booking_id IN (SELECT id FROM booking WHERE student_id = ANY($1::uuid[]))',
    [users],
  );
  vi.clearAllMocks();
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await pool.query(
    'DELETE FROM message WHERE booking_id IN (SELECT id FROM booking WHERE student_id = ANY($1::uuid[]))',
    [users],
  );
  await pool.query(
    'DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE student_id = ANY($1::uuid[]))',
    [users],
  );
  await pool.query('DELETE FROM booking WHERE student_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM service WHERE mentor_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [users]);
  await pool.end();
});

describe('AC1: participants of a confirmed, paid booking can open its chat', () => {
  it.each([['student'], ['mentor']])('lets the %s read the chat and subscribe', async (role) => {
    const userId = role === 'student' ? student : mentor;

    const history = await read(userId, paid);
    expect(history.status).toBe(200);
    expect((await history.json()).messages).toEqual([]);

    const auth = await subscribe(userId, channelOf(paid));
    expect(auth.status).toBe(200);
    expect(await auth.json()).toEqual({ auth: 'test-key:test-signature' });
    expect(pusherMock.authorizeChannel).toHaveBeenCalledWith('1234.5678', channelOf(paid));
  });
});

describe('AC2: messages are saved and readable by the other participant', () => {
  it('saves sender and time, trims the text and shows it to the mentor', async () => {
    const sent = await send(student, paid, '  Can we start with recursion?  ');
    expect(sent.status).toBe(201);
    const { message } = await sent.json();
    expect(message).toMatchObject({
      bookingId: paid,
      senderId: student,
      body: 'Can we start with recursion?',
    });
    expect(Number.isNaN(Date.parse(message.createdAt))).toBe(false);

    const mentorView = await read(mentor, paid);
    expect((await mentorView.json()).messages).toEqual([message]);
  });

  it('keeps the chats of two bookings with the same mentor separate', async () => {
    await send(student, paid, 'For the first session');
    const other = await read(student, secondPaid);
    expect((await other.json()).messages).toEqual([]);
  });
});

describe('AC3: history is shown in chronological order', () => {
  it('returns messages oldest first', async () => {
    await send(student, paid, 'first');
    await send(mentor, paid, 'second');
    await send(student, paid, 'third');

    const { messages } = await (await read(student, paid)).json();
    expect(messages.map((m: { body: string }) => m.body)).toEqual(['first', 'second', 'third']);
  });
});

describe('AC4: empty or whitespace-only messages are rejected', () => {
  it.each(['', '   ', '\n\t  '])('rejects %j without saving or pushing', async (body) => {
    const res = await send(student, paid, body);
    expect(res.status).toBe(400);
    expect(await countMessages(paid)).toBe(0);
    expect(pusherMock.trigger).not.toHaveBeenCalled();
  });

  it('rejects messages longer than 2000 characters', async () => {
    expect((await send(student, paid, 'x'.repeat(2001))).status).toBe(400);
  });
});

describe('AC5: a retry never creates a duplicate', () => {
  it('returns the stored message when the same clientMessageId is sent again', async () => {
    const clientMessageId = randomUUID();
    const first = await send(student, paid, 'Free at 18:00?', clientMessageId);
    const retry = await send(student, paid, 'Free at 18:00?', clientMessageId);

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect((await retry.json()).message.id).toBe((await first.json()).message.id);
    expect(await countMessages(paid)).toBe(1);
    expect(pusherMock.trigger).toHaveBeenCalledTimes(1);
  });

  it('rejects a clientMessageId reused for a different booking', async () => {
    const clientMessageId = randomUUID();
    await send(student, paid, 'Hello', clientMessageId);
    const reused = await send(student, secondPaid, 'Hello', clientMessageId);
    expect(reused.status).toBe(409);
    expect(await countMessages(secondPaid)).toBe(0);
  });
});

describe('AC6: no access unless a participant of a confirmed, paid booking', () => {
  it.each([
    ['an unrelated student', () => outsider, () => paid],
    ['the mentor of another booking', () => otherMentor, () => paid],
    ['the student of a booking still pending payment', () => student, () => pending],
    ['the student of a confirmed booking whose payment failed', () => student, () => failedPayment],
  ])('blocks %s from reading, sending and subscribing', async (_who, getUser, getBooking) => {
    const userId = getUser();
    const bookingId = getBooking();

    expect((await read(userId, bookingId)).status).toBe(403);
    expect((await send(userId, bookingId, 'Hello?')).status).toBe(403);
    expect((await subscribe(userId, channelOf(bookingId))).status).toBe(403);
    expect(await countMessages(bookingId)).toBe(0);
    expect(pusherMock.authorizeChannel).not.toHaveBeenCalled();
    expect(pusherMock.trigger).not.toHaveBeenCalled();
  });

  it('rejects requests without a session', async () => {
    expect((await read(undefined, paid)).status).toBe(401);
    expect((await send(undefined, paid, 'Hello')).status).toBe(401);
    expect((await subscribe(undefined, channelOf(paid))).status).toBe(401);
  });

  it('rejects channels that are not booking chat channels', async () => {
    for (const channel of [
      `private-user-${student}`,
      `presence-booking-${paid}`,
      'private-booking-not-a-uuid',
    ]) {
      expect((await subscribe(student, channel)).status).toBe(403);
    }
  });

  it('keeps the other booking of an outsider closed to the first student', async () => {
    expect((await read(student, otherPaid)).status).toBe(403);
  });

  it('returns 400 for a malformed booking id', async () => {
    expect((await read(student, 'not-a-uuid')).status).toBe(400);
  });
});

describe('Live delivery through Pusher', () => {
  it('pushes a new message to the booking channel, skipping the sender socket', async () => {
    const res = await send(student, paid, 'Live hello', randomUUID(), '1234.5678');
    const { message } = await res.json();

    expect(pusherMock.trigger).toHaveBeenCalledWith(
      channelOf(paid),
      'message:new',
      expect.objectContaining({ id: message.id, body: 'Live hello' }),
      { socket_id: '1234.5678' },
    );
  });

  it('still saves the message when Pusher is down', async () => {
    pusherMock.trigger.mockRejectedValueOnce(new Error('Pusher unavailable'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await send(student, paid, 'Saved anyway');

    expect(res.status).toBe(201);
    expect(await countMessages(paid)).toBe(1);
    errorSpy.mockRestore();
  });
});

async function insertMessageDirectly(
  bookingId: string,
  senderId: string,
  body: string,
  at: string,
) {
  await pool.query(
    `INSERT INTO message (booking_id, sender_id, client_message_id, body, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [bookingId, senderId, randomUUID(), body, at],
  );
}

describe('The chat closes when the session ends', () => {
  it('reports an open chat while the session is in progress and lets both sides send', async () => {
    const history = await (await read(student, running)).json();
    expect(history.chat.isOpen).toBe(true);
    expect((await send(student, running, 'Still in the session')).status).toBe(201);
    expect((await send(mentor, running, 'Yes, go ahead')).status).toBe(201);
  });

  it('refuses a new message after the session ended and saves nothing', async () => {
    const res = await send(student, ended, 'Too late');
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('chat_closed');
    expect((await send(mentor, ended, 'Also too late')).status).toBe(409);
    expect(await countMessages(ended)).toBe(0);
    expect(pusherMock.trigger).not.toHaveBeenCalled();
  });

  it('still lets both participants read the history and subscribe after the end', async () => {
    await insertMessageDirectly(ended, student, 'During the session', '2030-01-01T10:00:00Z');

    for (const userId of [student, mentor]) {
      const res = await read(userId, ended);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.chat.isOpen).toBe(false);
      expect(data.messages.map((m: { body: string }) => m.body)).toEqual(['During the session']);
    }
    expect((await subscribe(student, channelOf(ended))).status).toBe(200);
  });

  it('keeps refusing a stranger before the closed check', async () => {
    expect((await send(outsider, ended, 'Hi')).status).toBe(403);
  });

  it('uses the duration stored on the booking, not the current service duration', async () => {
    // The booking started 10 minutes ago and lasted 60 minutes. Shrinking the service to
    // 5 minutes afterwards must not end it.
    await pool.query(
      `UPDATE service SET duration_minutes = 5
        WHERE id = (SELECT service_id FROM booking WHERE id = $1)`,
      [running],
    );
    try {
      expect((await send(student, running, 'Still open')).status).toBe(201);
    } finally {
      await pool.query(
        `UPDATE service SET duration_minutes = 60
          WHERE id = (SELECT service_id FROM booking WHERE id = $1)`,
        [running],
      );
    }
  });
});

describe('The Messages inbox', () => {
  const idsOf = async (res: Response) =>
    ((await res.json()).conversations as { bookingId: string }[]).map((c) => c.bookingId);

  it('requires a login', async () => {
    expect((await inbox(undefined)).status).toBe(401);
  });

  it('lists the paid sessions of a student and skips unpaid, failed and foreign ones', async () => {
    const ids = await idsOf(await inbox(student));
    expect(ids).toEqual(expect.arrayContaining([paid, secondPaid, running, ended, bothAsMentor]));
    expect(ids).not.toContain(pending);
    expect(ids).not.toContain(failedPayment);
    expect(ids).not.toContain(otherPaid);
  });

  it('names a row after the service and the other participant', async () => {
    const asStudent = (await (await inbox(student)).json()).conversations.find(
      (c: { bookingId: string }) => c.bookingId === paid,
    );
    expect(asStudent).toMatchObject({ title: 'Chat session', otherName: 'Chat Mentor' });

    const asMentor = (await (await inbox(mentor)).json()).conversations.find(
      (c: { bookingId: string }) => c.bookingId === paid,
    );
    expect(asMentor).toMatchObject({ title: 'Chat session', otherName: 'Chat Student' });
  });

  it('decides the other participant per row for a user who is student and mentor', async () => {
    const rows = (await (await inbox(both)).json()).conversations as {
      bookingId: string;
      otherName: string;
    }[];
    expect(rows.find((r) => r.bookingId === bothAsMentor)?.otherName).toBe('Chat Student');
    expect(rows.find((r) => r.bookingId === bothAsStudent)?.otherName).toBe('Chat Mentor');
  });

  it('shows the last message and orders by latest activity, sessions without messages last', async () => {
    await insertMessageDirectly(paid, student, 'older', '2030-01-01T10:00:00Z');
    await insertMessageDirectly(secondPaid, mentor, 'newer', '2030-01-02T10:00:00Z');
    await insertMessageDirectly(secondPaid, student, 'newest', '2030-01-03T10:00:00Z');

    const rows = (await (await inbox(student)).json()).conversations as {
      bookingId: string;
      lastMessage: { body: string; senderId: string } | null;
    }[];
    const order = rows.map((r) => r.bookingId);
    // Messages dated in 2030 rank above sessions that only have a booking time.
    expect(order.slice(0, 2)).toEqual([secondPaid, paid]);
    expect(rows[0].lastMessage).toMatchObject({ body: 'newest', senderId: student });
    expect(rows.find((r) => r.bookingId === running)?.lastMessage).toBeNull();
  });

  it('flags which chats are open', async () => {
    const rows = (await (await inbox(student)).json()).conversations as {
      bookingId: string;
      isOpen: boolean;
    }[];
    expect(rows.find((r) => r.bookingId === ended)?.isOpen).toBe(false);
    expect(rows.find((r) => r.bookingId === running)?.isOpen).toBe(true);
  });
});

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { createSessionToken } from '../../src/modules/auth/session.js';

let server: Server;
let origin: string;
const users: string[] = [];
const mentorName = 'Mentor da Silva';

async function newUser(username: string, role: 'student' | 'mentor') {
  const id = randomUUID();
  users.push(id);
  await pool.query(
    'INSERT INTO "user" (id, username, email, password_hash) VALUES ($1, $2, $3, $4)',
    [id, username, `${id}@example.com`, 'unused'],
  );
  if (role === 'student') {
    await pool.query('INSERT INTO student (user_id) VALUES ($1)', [id]);
  } else {
    await pool.query('INSERT INTO mentor (user_id, bio) VALUES ($1, $2)', [id, 'History fixture']);
  }
  return id;
}

async function newService(mentorId?: string) {
  const mentor = mentorId ?? (await newUser(mentorName, 'mentor'));
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO service (mentor_id, title, description, price_cents, duration_minutes)
     VALUES ($1, 'Databases', 'SQL practice', 3000, 60) RETURNING id`,
    [mentor],
  );
  return rows[0].id;
}

async function newBooking(
  studentId: string,
  serviceId: string,
  daysFromNow: number,
  status: string,
) {
  const { rows } = await pool.query<{ id: string; scheduled_at: Date }>(
    `INSERT INTO booking (student_id, service_id, scheduled_at, status)
     VALUES ($1, $2, now() + make_interval(days => $3::int), $4) RETURNING id, scheduled_at`,
    [studentId, serviceId, daysFromNow, status],
  );
  return rows[0];
}

async function newAttempt(bookingId: string, status: string, createdAt: string, amount = 3150) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO payment (booking_id, status, amount_cents, fee_cents, currency, created_at, stripe_payment_intent_id)
     VALUES ($1, $2, $3, 150, 'eur', $4, $5) RETURNING id`,
    [bookingId, status, amount, createdAt, `pi_${randomUUID()}`],
  );
  return rows[0].id;
}

function request(userId?: string, bookingId?: string, path = 'history') {
  return fetch(`${origin}/api/bookings/${path}${bookingId ? `/${bookingId}` : ''}`, {
    headers: userId ? { Cookie: `session=${createSessionToken(userId)}` } : undefined,
  });
}

function mentorRequest(userId?: string, bookingId?: string) {
  return request(userId, bookingId, 'mentor-sessions');
}

beforeAll(async () => {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { env: process.env });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test listener');
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await pool.query(
    'DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE student_id=ANY($1::uuid[]))',
    [users],
  );
  await pool.query('DELETE FROM booking WHERE student_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM service WHERE mentor_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [users]);
  await pool.end();
});

describe('role guards', () => {
  it('returns 403 not_a_student when a non-student hits /api/bookings/history', async () => {
    const mentor = await newUser('Role-guard mentor', 'mentor');
    const res = await request(mentor);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: 'not_a_student', message: expect.any(String) },
    });
  });

  it('returns 403 not_a_mentor when a non-mentor hits /api/bookings/mentor-sessions', async () => {
    const student = await newUser('Role-guard student', 'student');
    const res = await mentorRequest(student);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: 'not_a_mentor', message: expect.any(String) },
    });
  });
});

describe('student booking history', () => {
  it('lists past bookings by session date and groups payments by booking, including future slots', async () => {
    const owner = await newUser('Student', 'student');
    const other = await newUser('Another student', 'student');
    const serviceId = await newService();
    const old = await newBooking(owner, serviceId, -3, 'confirmed');
    const recent = await newBooking(owner, serviceId, -1, 'completed');
    const future = await newBooking(owner, serviceId, 1, 'cancelled');
    const unowned = await newBooking(other, serviceId, -1, 'completed');
    await newAttempt(unowned.id, 'succeeded', '2026-01-01T14:00:00Z');
    await newAttempt(old.id, 'succeeded', '2026-01-01T14:00:00Z');
    await newAttempt(future.id, 'failed', '2026-01-03T14:00:00Z');
    await newAttempt(future.id, 'expired', '2026-01-04T14:00:00Z');

    const response = await request(owner);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      pastBookings: [
        { id: recent.id, status: 'completed' },
        {
          id: old.id,
          status: 'confirmed',
          mentor_name: mentorName,
          service_title: 'Databases',
          scheduled_at: old.scheduled_at.toJSON(),
        },
      ],
      paymentBookings: [
        { id: future.id, latest_payment: { status: 'expired' } },
        { id: old.id, latest_payment: { status: 'succeeded' } },
      ],
    });
  });

  it('shows all attempts and preserves the booked details after changes to the service', async () => {
    const owner = await newUser('Student', 'student');
    const serviceId = await newService();
    const { id } = await newBooking(owner, serviceId, -1, 'confirmed');
    const attemptIds = [
      await newAttempt(id, 'failed', '2026-01-01T14:00:00Z', 2650),
      await newAttempt(id, 'expired', '2026-01-02T14:00:00Z'),
      await newAttempt(id, 'succeeded', '2026-01-03T14:00:00Z'),
    ];
    await pool.query(
      `UPDATE service SET title = 'Renamed', duration_minutes = 90, price_cents = 5000,
       is_active = false WHERE id = $1`,
      [serviceId],
    );

    const response = await request(owner, id);
    expect(response.status).toBe(200);
    const { booking } = await response.json();
    expect(booking).toMatchObject({
      id,
      mentor_name: mentorName,
      service_title: 'Databases',
      duration_minutes: 60,
      service_price_cents: 3000,
      payments: [
        {
          id: attemptIds[2],
          status: 'succeeded',
          amount_cents: 3150,
          fee_cents: 150,
          currency: 'eur',
        },
        {
          id: attemptIds[1],
          status: 'expired',
          amount_cents: 3150,
          fee_cents: 150,
          currency: 'eur',
        },
        {
          id: attemptIds[0],
          status: 'failed',
          amount_cents: 2650,
          fee_cents: 150,
          currency: 'eur',
        },
      ],
    });
    expect(booking.payments[0]).toEqual({
      id: attemptIds[2],
      status: 'succeeded',
      amount_cents: 3150,
      fee_cents: 150,
      currency: 'eur',
      created_at: expect.any(String),
    });
    expect(new Date(booking.payments[0].created_at).toISOString()).toBe('2026-01-03T14:00:00.000Z');
    expect((await (await request(owner)).json()).pastBookings).toMatchObject([
      { id, service_title: 'Databases' },
    ]);
  });

  it('reads updated saved booking and payment statuses on the next request', async () => {
    const owner = await newUser('Student', 'student');
    const { id } = await newBooking(owner, await newService(), -1, 'pending_payment');
    const attempt = await newAttempt(id, 'pending', '2026-01-01T14:00:00Z');
    expect((await (await request(owner, id)).json()).booking).toMatchObject({
      status: 'pending_payment',
      payments: [{ status: 'pending' }],
    });

    await pool.query("UPDATE booking SET status = 'cancelled' WHERE id = $1", [id]);
    await pool.query("UPDATE payment SET status = 'expired' WHERE id = $1", [attempt]);

    expect((await (await request(owner, id)).json()).booking).toMatchObject({
      status: 'cancelled',
      payments: [{ status: 'expired' }],
    });
  });

  it('handles empty accounts and protects booking details from other accounts', async () => {
    const owner = await newUser('Student', 'student');
    const stranger = await newUser('Other student', 'student');
    const mentor = await newUser('Mentor only', 'mentor');
    const { id } = await newBooking(owner, await newService(), -1, 'cancelled');

    expect(await (await request(stranger)).json()).toEqual({
      pastBookings: [],
      paymentBookings: [],
    });
    expect((await request()).status).toBe(401);
    expect((await request(mentor)).status).toBe(403);
    expect((await request(mentor, id)).status).toBe(403);
    const forbidden = await request(stranger, id);
    expect(forbidden.status).toBe(404);
    expect(await forbidden.json()).toEqual({
      error: { code: 'booking_not_found', message: 'Booking not found' },
    });
    expect((await request(owner, 'invalid-id')).status).toBe(404);
    expect((await (await request(owner, id)).json()).booking.payments).toEqual([]);
  });
});

describe('mentor session history', () => {
  it('splits owned sessions by start time and returns the latest payment outcome', async () => {
    const mentor = await newUser(mentorName, 'mentor');
    const student = await newUser('Mariana Costa', 'student');
    const service = await newService(mentor);
    const anotherService = await newService(mentor);
    const old = await newBooking(student, service, -3, 'completed');
    const recent = await newBooking(student, anotherService, -1, 'confirmed');
    const upcoming = await newBooking(student, service, 1, 'confirmed');
    const cancelled = await newBooking(student, service, 3, 'cancelled');
    const pending = await newBooking(student, service, 4, 'pending_payment');
    await newBooking(student, await newService(), 2, 'confirmed');
    await newAttempt(upcoming.id, 'failed', '2026-01-01T14:00:00Z');
    await newAttempt(upcoming.id, 'succeeded', '2026-01-01T14:01:00Z');
    await newAttempt(cancelled.id, 'failed', '2026-01-02T14:00:00Z');
    await newAttempt(recent.id, 'succeeded', '2026-01-03T14:00:00Z');

    const response = await mentorRequest(mentor);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      upcoming: [
        { id: upcoming.id, status: 'confirmed', payment_status: 'succeeded' },
        { id: cancelled.id, status: 'cancelled', payment_status: 'failed' },
        { id: pending.id, status: 'pending_payment', payment_status: null },
      ],
      past: [
        { id: recent.id, status: 'confirmed', payment_status: 'succeeded' },
        { id: old.id, status: 'completed' },
      ],
    });

    await pool.query("UPDATE booking SET scheduled_at = now() - interval '1 hour' WHERE id = $1", [
      upcoming.id,
    ]);
    expect(await (await mentorRequest(mentor)).json()).toMatchObject({
      upcoming: [{ id: cancelled.id }, { id: pending.id }],
      past: [{ id: upcoming.id, status: 'confirmed' }, { id: recent.id }, { id: old.id }],
    });
  });

  it('returns the booked service snapshot and only the session detail fields', async () => {
    const mentor = await newUser(mentorName, 'mentor');
    const student = await newUser('Mariana Costa', 'student');
    const service = await newService(mentor);
    const { id, scheduled_at } = await newBooking(student, service, 1, 'pending_payment');
    const payment = await newAttempt(id, 'pending', '2026-01-01T14:00:00Z');
    await pool.query(
      `UPDATE service SET title = 'Renamed', duration_minutes = 90, is_active = false WHERE id = $1`,
      [service],
    );

    const response = await mentorRequest(mentor, id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      session: {
        id,
        student_name: 'Mariana Costa',
        service_title: 'Databases',
        duration_minutes: 60,
        scheduled_at: scheduled_at.toISOString(),
        status: 'pending_payment',
        payment_status: 'pending',
        fee_cents: 150,
        joining_details: null,
      },
    });

    await pool.query("UPDATE booking SET status = 'cancelled' WHERE id = $1", [id]);
    await pool.query("UPDATE payment SET status = 'expired' WHERE id = $1", [payment]);
    expect(await (await mentorRequest(mentor, id)).json()).toMatchObject({
      session: { status: 'cancelled', payment_status: 'expired' },
    });
  });

  it('returns an empty list for other mentors and denies access to private session details', async () => {
    const owner = await newUser(mentorName, 'mentor');
    const otherMentor = await newUser('Another mentor', 'mentor');
    const student = await newUser('Mariana Costa', 'student');
    const { id } = await newBooking(student, await newService(owner), 1, 'confirmed');

    expect(await (await mentorRequest(otherMentor)).json()).toEqual({ upcoming: [], past: [] });
    expect((await mentorRequest()).status).toBe(401);
    expect((await mentorRequest(undefined, id)).status).toBe(401);
    expect((await mentorRequest(student)).status).toBe(403);
    expect((await mentorRequest(student, id)).status).toBe(403);

    const privateSession = await mentorRequest(otherMentor, id);
    expect(privateSession.status).toBe(404);
    expect(privateSession.headers.get('cache-control')).toBe('no-store');
    expect(await privateSession.json()).toEqual({
      error: { code: 'booking_not_found', message: 'Session not found' },
    });
    for (const missingId of ['invalid-id', randomUUID()]) {
      const missingSession = await mentorRequest(owner, missingId);
      expect(missingSession.status).toBe(404);
      expect(await missingSession.json()).toEqual({
        error: { code: 'booking_not_found', message: 'Session not found' },
      });
    }
  });
});

describe('session joining details', () => {
  function save(
    userId: string,
    id: string,
    instructions: string | null,
    meeting_url: string | null,
  ) {
    return fetch(`${origin}/api/bookings/mentor-sessions/${id}/joining-details`, {
      method: 'PUT',
      headers: {
        Cookie: `session=${createSessionToken(userId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ instructions, meeting_url }),
    });
  }

  it('lets only the booked mentor replace details and only participants read them', async () => {
    const mentor = await newUser(mentorName, 'mentor');
    const student = await newUser('Student', 'student');
    const otherMentor = await newUser('Other mentor', 'mentor');
    const otherStudent = await newUser('Other student', 'student');
    const service = await newService(mentor);
    const { id } = await newBooking(student, service, 1, 'confirmed');
    const other = await newBooking(student, service, 2, 'confirmed');
    await newAttempt(id, 'failed', '2026-01-01T14:00:00Z');
    await newAttempt(id, 'succeeded', '2026-01-01T14:01:00Z');
    await newAttempt(other.id, 'succeeded', '2026-01-01T14:01:00Z');

    const empty = { instructions: null, meeting_url: null };
    expect((await (await request(student, id)).json()).booking.joining_details).toEqual(empty);
    const link = 'https://example.com/meet?room=sql';
    for (const [instructions, url] of [
      [' Room 1 ', null],
      [null, link],
      ['Room 2', link],
    ] as const) {
      const expected = { instructions: instructions?.trim() ?? null, meeting_url: url };
      expect(await (await save(mentor, id, instructions, url)).json()).toEqual({
        joining_details: expected,
      });
      expect((await (await mentorRequest(mentor, id)).json()).session.joining_details).toEqual(
        expected,
      );
      expect((await (await request(student, id)).json()).booking.joining_details).toEqual(expected);
    }

    expect((await save(student, id, 'Other room', null)).status).toBe(403);
    expect((await save(otherMentor, id, 'Other room', null)).status).toBe(404);
    expect((await mentorRequest(otherMentor, id)).status).toBe(404);
    expect((await request(otherStudent, id)).status).toBe(404);
    expect((await (await request(student, other.id)).json()).booking.joining_details).toEqual(
      empty,
    );
    expect((await (await mentorRequest(mentor)).json()).upcoming[0]).not.toHaveProperty(
      'joining_details',
    );
    expect((await (await request(student)).json()).paymentBookings[0]).not.toHaveProperty(
      'joining_details',
    );

    for (const [instructions, url] of [
      ['  ', null],
      ['Other room', '/relative'],
      ['Other room', 'ftp://example.com'],
    ] as const) {
      expect((await save(mentor, id, instructions, url)).status).toBe(400);
    }
    expect((await (await request(student, id)).json()).booking.joining_details).toEqual({
      instructions: 'Room 2',
      meeting_url: link,
    });
  });

  it.each([
    ['pending_payment', 'pending'],
    ['pending_payment', 'failed'],
    ['pending_payment', 'expired'],
    ['confirmed', null],
    ['cancelled', 'succeeded'],
    ['completed', 'succeeded'],
  ])('hides saved details and rejects writes for %s / %s', async (status, payment) => {
    const mentor = await newUser(mentorName, 'mentor');
    const student = await newUser('Student', 'student');
    const { id } = await newBooking(student, await newService(mentor), 1, status);
    if (payment) await newAttempt(id, payment, '2026-01-01T14:00:00Z');
    await pool.query("UPDATE booking SET joining_instructions = 'Private room' WHERE id = $1", [
      id,
    ]);

    expect((await (await request(student, id)).json()).booking.joining_details).toBeNull();
    expect((await (await mentorRequest(mentor, id)).json()).session.joining_details).toBeNull();
    expect((await save(mentor, id, 'Other room', null)).status).toBe(409);
    const { rows } = await pool.query('SELECT joining_instructions FROM booking WHERE id = $1', [
      id,
    ]);
    expect(rows[0].joining_instructions).toBe('Private room');
  });
});

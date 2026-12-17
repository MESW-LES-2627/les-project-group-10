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
    await pool.query(
      `INSERT INTO mentor (user_id, headline, bio, onboarding_finished)
       VALUES ($1, 'Tutor', 'Review fixture', true)`,
      [id],
    );
  }
  return id;
}

async function newService(mentorId: string) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO service (mentor_id, title, description, price_cents, duration_minutes)
     VALUES ($1, 'Databases', 'SQL practice', 3000, 60) RETURNING id`,
    [mentorId],
  );
  return rows[0].id;
}

// A booking for `studentId` with `mentorId`, by default completed and paid.
async function newBooking(
  studentId: string,
  mentorId: string,
  { status = 'completed', payments = ['succeeded'] }: { status?: string; payments?: string[] } = {},
) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO booking (student_id, service_id, scheduled_at, status)
     VALUES ($1, $2, now() - interval '1 day', $3) RETURNING id`,
    [studentId, await newService(mentorId), status],
  );
  for (const payment of payments) {
    await pool.query(
      `INSERT INTO payment (booking_id, status, amount_cents, fee_cents, stripe_payment_intent_id)
       VALUES ($1, $2, 3150, 150, $3)`,
      [rows[0].id, payment, `pi_${randomUUID()}`],
    );
  }
  return rows[0].id;
}

function postReview(userId: string | undefined, body: unknown) {
  return fetch(`${origin}/api/reviews`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(userId ? { Cookie: `session=${createSessionToken(userId)}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function bookingDetails(userId: string, bookingId: string) {
  const response = await fetch(`${origin}/api/bookings/history/${bookingId}`, {
    headers: { Cookie: `session=${createSessionToken(userId)}` },
  });
  return (await response.json()).booking;
}

async function publicMentor(mentorId: string) {
  const response = await fetch(`${origin}/api/mentors/${mentorId}`);
  return (await response.json()).mentor;
}

async function reviewCount(bookingId: string) {
  const { rows } = await pool.query<{ count: string }>(
    'SELECT count(*) FROM review WHERE booking_id = $1',
    [bookingId],
  );
  return Number(rows[0].count);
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
  const studentBookings = 'SELECT id FROM booking WHERE student_id = ANY($1::uuid[])';
  await pool.query(`DELETE FROM review WHERE booking_id IN (${studentBookings})`, [users]);
  await pool.query(`DELETE FROM payment WHERE booking_id IN (${studentBookings})`, [users]);
  await pool.query('DELETE FROM booking WHERE student_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM service WHERE mentor_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [users]);
  await pool.end();
});

describe('session reviews', () => {
  it('saves a review for a completed, paid booking and keeps it after a refresh', async () => {
    const student = await newUser('Beatriz Reviewer', 'student');
    const mentor = await newUser('Mentor Rated', 'mentor');
    // A failed attempt before the successful one still counts as paid.
    const bookingId = await newBooking(student, mentor, { payments: ['failed', 'succeeded'] });

    expect(await bookingDetails(student, bookingId)).toMatchObject({
      review: null,
      can_review: true,
    });

    const response = await postReview(student, {
      bookingId,
      rating: 4,
      comment: '  Clear explanations of joins.  ',
    });
    expect(response.status).toBe(201);
    expect((await response.json()).review).toMatchObject({
      rating: 4,
      comment: 'Clear explanations of joins.',
    });

    // A fresh read (a page refresh) returns the saved review.
    expect(await bookingDetails(student, bookingId)).toMatchObject({
      review: { rating: 4, comment: 'Clear explanations of joins.' },
      can_review: false,
    });
  });

  it('rejects a second review for the same booking', async () => {
    const student = await newUser('Student', 'student');
    const bookingId = await newBooking(student, await newUser('Mentor', 'mentor'));
    expect((await postReview(student, { bookingId, rating: 5, comment: 'Great' })).status).toBe(
      201,
    );

    const again = await postReview(student, { bookingId, rating: 1, comment: 'Changed my mind' });
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe('review_exists');
    expect((await bookingDetails(student, bookingId)).review).toMatchObject({ rating: 5 });
  });

  it('saves only one review when several tabs submit at the same moment', async () => {
    const student = await newUser('Student', 'student');
    const bookingId = await newBooking(student, await newUser('Mentor', 'mentor'));

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        postReview(student, { bookingId, rating: index + 1, comment: `Tab ${index}` }),
      ),
    );
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    expect(await reviewCount(bookingId)).toBe(1);
  });

  it.each([
    ['not completed (confirmed)', { status: 'confirmed' }, 409, 'booking_not_completed'],
    ['cancelled', { status: 'cancelled', payments: ['failed'] }, 409, 'booking_not_completed'],
    ['without any payment', { payments: [] }, 409, 'booking_not_paid'],
    [
      'with only failed or expired payments',
      { payments: ['failed', 'expired'] },
      409,
      'booking_not_paid',
    ],
    ['with a pending payment', { payments: ['pending'] }, 409, 'booking_not_paid'],
  ])('rejects a booking %s', async (_label, booking, status, code) => {
    const student = await newUser('Student', 'student');
    const bookingId = await newBooking(student, await newUser('Mentor', 'mentor'), booking);

    const response = await postReview(student, { bookingId, rating: 4, comment: 'Good' });
    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe(code);
    expect(await reviewCount(bookingId)).toBe(0);
    expect((await bookingDetails(student, bookingId)).can_review).toBe(false);
  });

  it('rejects reviews of someone else’s booking, unknown bookings and signed-out requests', async () => {
    const owner = await newUser('Owner', 'student');
    const stranger = await newUser('Stranger', 'student');
    const mentor = await newUser('Mentor', 'mentor');
    const bookingId = await newBooking(owner, mentor);
    const body = { bookingId, rating: 4, comment: 'Good' };

    for (const userId of [stranger, mentor]) {
      const response = await postReview(userId, body);
      expect(response.status).toBe(404);
      expect((await response.json()).error.code).toBe('booking_not_found');
    }
    const unknown = await postReview(owner, { ...body, bookingId: randomUUID() });
    expect(unknown.status).toBe(404);
    expect((await postReview(undefined, body)).status).toBe(401);
    expect(await reviewCount(bookingId)).toBe(0);
  });

  it('returns field messages for invalid input and saves nothing', async () => {
    const student = await newUser('Student', 'student');
    const bookingId = await newBooking(student, await newUser('Mentor', 'mentor'));

    for (const [body, field] of [
      [{ bookingId, comment: 'Good' }, 'rating'],
      [{ bookingId, rating: 0, comment: 'Good' }, 'rating'],
      [{ bookingId, rating: 6, comment: 'Good' }, 'rating'],
      [{ bookingId, rating: 2.5, comment: 'Good' }, 'rating'],
      [{ bookingId, rating: 4, comment: '   ' }, 'comment'],
    ] as const) {
      const response = await postReview(student, body);
      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe('validation_error');
      expect(error.fields[field]).toEqual(expect.any(String));
    }
    expect(await reviewCount(bookingId)).toBe(0);
  });

  it('shows reviews on the right mentor’s public profile and counts each one once', async () => {
    const mentor = await newUser('Mentor With Reviews', 'mentor');
    const otherMentor = await newUser('Other Mentor', 'mentor');
    const ana = await newUser('Ana Student', 'student');
    const rui = await newUser('Rui Student', 'student');
    const first = await newBooking(ana, mentor);
    const second = await newBooking(rui, mentor);
    const elsewhere = await newBooking(ana, otherMentor);

    expect(await publicMentor(mentor)).toMatchObject({
      rating: null,
      averageRating: null,
      reviewCount: 0,
      reviews: [],
    });

    await postReview(ana, { bookingId: first, rating: 5, comment: 'Excellent' });
    await postReview(rui, { bookingId: second, rating: 4, comment: 'Helpful' });
    // A rejected duplicate must not change the average.
    await postReview(rui, { bookingId: second, rating: 1, comment: 'Duplicate' });
    await postReview(ana, { bookingId: elsewhere, rating: 1, comment: 'Not for this mentor' });

    const profile = await publicMentor(mentor);
    expect(profile).toMatchObject({ rating: 4.5, averageRating: 4.5, reviewCount: 2 });
    expect(profile.reviews).toEqual([
      expect.objectContaining({ rating: 4, comment: 'Helpful', authorName: 'Rui Student' }),
      expect.objectContaining({ rating: 5, comment: 'Excellent', authorName: 'Ana Student' }),
    ]);
    expect(await publicMentor(otherMentor)).toMatchObject({ rating: 1, reviewCount: 1 });

    // The mentor list carries the same summary.
    const list = await (await fetch(`${origin}/api/mentors`)).json();
    expect(list.mentors.find((m: { id: string }) => m.id === mentor)).toMatchObject({
      rating: 4.5,
      reviewCount: 2,
    });
  });
});

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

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
       VALUES ($1, 'Tutor', 'Rating fixture', true)`,
      [id],
    );
  }
  return id;
}

// A mentor with one completed, paid and reviewed session per rating.
async function mentorWithRatings(ratings: number[]) {
  const mentorId = await newUser('Rated Mentor', 'mentor');
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO service (mentor_id, title, description, price_cents, duration_minutes)
     VALUES ($1, 'Algorithms', 'Graph practice', 3000, 60) RETURNING id`,
    [mentorId],
  );
  for (const [index, rating] of ratings.entries()) {
    const studentId = await newUser(`Student ${index + 1}`, 'student');
    const booking = await pool.query<{ id: string }>(
      `INSERT INTO booking (student_id, service_id, scheduled_at, status)
       VALUES ($1, $2, now() - interval '1 day', 'completed') RETURNING id`,
      [studentId, rows[0].id],
    );
    await pool.query(
      `INSERT INTO payment (booking_id, status, amount_cents, fee_cents, stripe_payment_intent_id)
       VALUES ($1, 'succeeded', 3150, 150, $2)`,
      [booking.rows[0].id, `pi_${randomUUID()}`],
    );
    await pool.query(
      `INSERT INTO review (booking_id, rating, comment, created_at)
       VALUES ($1, $2, $3, now() - make_interval(days => $4))`,
      [booking.rows[0].id, rating, `Review ${index + 1}`, ratings.length - index],
    );
  }
  return mentorId;
}

// Both public endpoints, read without a session cookie (as a visitor).
async function publicSummaries(mentorId: string) {
  const profile = (await (await fetch(`${origin}/api/mentors/${mentorId}`)).json()).mentor;
  const list = (await (await fetch(`${origin}/api/mentors`)).json()).mentors;
  return { profile, listed: list.find((mentor: { id: string }) => mentor.id === mentorId) };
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
  const bookings = 'SELECT id FROM booking WHERE student_id = ANY($1::uuid[])';
  await pool.query(`DELETE FROM review WHERE booking_id IN (${bookings})`, [users]);
  await pool.query(`DELETE FROM payment WHERE booking_id IN (${bookings})`, [users]);
  await pool.query('DELETE FROM booking WHERE student_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM service WHERE mentor_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [users]);
  await pool.end();
});

describe('public mentor ratings', () => {
  it('reports no rating for a mentor without reviews', async () => {
    const { profile, listed } = await publicSummaries(await mentorWithRatings([]));
    for (const mentor of [profile, listed]) {
      expect(mentor).toMatchObject({
        rating: null,
        averageRating: null,
        reviewCount: 0,
        reviews: [],
      });
    }
  });

  it.each([
    // a halfway average rounds up
    [[4, 4, 4, 5], 4.25, 4.3],
    [[5, 5, 4], 14 / 3, 4.7],
    [[1, 2], 1.5, 1.5],
    [[5], 5, 5],
  ])('averages %j to %d and shows %d', async (ratings, average, rounded) => {
    const { profile, listed } = await publicSummaries(await mentorWithRatings(ratings));
    for (const mentor of [profile, listed]) {
      expect(mentor.rating).toBe(rounded);
      expect(mentor.averageRating).toBeCloseTo(average, 10);
      expect(mentor.reviewCount).toBe(ratings.length);
    }
  });

  it('lets a visitor read every review with its rating and publication date', async () => {
    const { profile } = await publicSummaries(await mentorWithRatings([3, 5]));
    expect(profile.reviews).toEqual([
      expect.objectContaining({ rating: 5, comment: 'Review 2', authorName: 'Student 2' }),
      expect.objectContaining({ rating: 3, comment: 'Review 1', authorName: 'Student 1' }),
    ]);
    for (const review of profile.reviews) {
      expect(Number.isNaN(Date.parse(review.createdAt))).toBe(false);
    }
  });
});

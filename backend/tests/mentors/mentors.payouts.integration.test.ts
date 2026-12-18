import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import { createSessionToken } from '../../src/modules/auth/session.js';

const ids = {
  mentor: randomUUID(),
  otherMentor: randomUUID(),
  emptyMentor: randomUUID(),
  student: randomUUID(),
  admin: randomUUID(),
};

let server: Server;
let origin: string;

function request(path: string, userId?: string, method = 'GET', body?: unknown) {
  return fetch(`${origin}/api${path}`, {
    method,
    headers: {
      ...(userId ? { Cookie: `session=${createSessionToken(userId)}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createService(mentorId: string, title: string, priceCents: number) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO service (mentor_id, title, description, price_cents, duration_minutes)
     VALUES ($1, $2, 'Mentoring session', $3, 60) RETURNING id`,
    [mentorId, title, priceCents],
  );
  return rows[0].id;
}

async function createBooking(
  studentId: string,
  serviceId: string,
  daysOffset: number,
  status: 'pending_payment' | 'confirmed' | 'completed' | 'cancelled',
  serviceTitle: string,
  servicePriceCents: number,
) {
  const { rows } = await pool.query<{ id: string; scheduled_at: Date }>(
    `INSERT INTO booking (
       student_id, service_id, scheduled_at, status,
       service_title, service_duration_minutes, service_price_cents
     )
     VALUES ($1, $2, now() + make_interval(days => $3::int), $4, $5, 60, $6)
     RETURNING id, scheduled_at`,
    [studentId, serviceId, daysOffset, status, serviceTitle, servicePriceCents],
  );
  return rows[0];
}

async function createPayment(
  bookingId: string,
  status: 'pending' | 'succeeded' | 'failed' | 'expired',
  amountCents: number,
  payoutStatus: 'pending' | 'paid' = 'pending',
  paidOutAt: Date | null = null,
  payoutReference: string | null = null,
) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO payment (
       booking_id, status, amount_cents, currency,
       payout_status, paid_out_at, payout_reference, stripe_payment_intent_id
     )
     VALUES ($1, $2, $3, 'eur', $4, $5, $6, $7)
     RETURNING id`,
    [
      bookingId,
      status,
      amountCents,
      payoutStatus,
      paidOutAt,
      payoutReference,
      `pi_${randomUUID()}`,
    ],
  );
  return rows[0].id;
}

beforeAll(async () => {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { env: process.env });
  const password = await hashPassword('PayoutsTest123!');
  for (const [role, id] of Object.entries(ids)) {
    await pool.query(
      'INSERT INTO "user" (id, username, email, password_hash) VALUES ($1,$2,$3,$4)',
      [id, role, `${id}@example.com`, password],
    );
    if (role !== 'student' && role !== 'admin') {
      await pool.query(
        'INSERT INTO mentor (user_id, headline, bio, onboarding_finished) VALUES ($1,$2,$3,true)',
        [id, 'Coach', 'Bio'],
      );
    }
  }
  await pool.query('INSERT INTO student (user_id) VALUES ($1)', [ids.student]);
  await pool.query('INSERT INTO admin (user_id) VALUES ($1)', [ids.admin]);

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP test address');
  origin = `http://127.0.0.1:${address.port}`;
}, 30000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await pool.query(
    'DELETE FROM manual_payout_booking WHERE booking_id IN (SELECT id FROM booking WHERE student_id = $1)',
    [ids.student],
  );
  await pool.query('DELETE FROM manual_payout WHERE mentor_id = ANY($1::uuid[])', [
    [ids.mentor, ids.otherMentor, ids.emptyMentor],
  ]);
  await pool.query(
    'DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE student_id = $1)',
    [ids.student],
  );
  await pool.query('DELETE FROM booking WHERE student_id = $1', [ids.student]);
  await pool.query('DELETE FROM service WHERE mentor_id = ANY($1::uuid[])', [
    [ids.mentor, ids.otherMentor, ids.emptyMentor],
  ]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [Object.values(ids)]);
  await pool.end();
});

describe('mentor payout tracking', () => {
  it('lists completed paid-in sessions with original service price excluding platform fee, pending total, and paid updates', async () => {
    const serviceId = await createService(ids.mentor, 'System design', 3000);
    const otherServiceId = await createService(ids.otherMentor, 'Algorithms', 5000);

    // Eligible completed + succeeded (pending payout): originally €30.00 (+ €1.50 platform fee = €31.50)
    const pendingBooking = await createBooking(
      ids.student,
      serviceId,
      -5,
      'completed',
      'System design',
      3000,
    );
    await createPayment(pendingBooking.id, 'failed', 3150);
    const pendingPaymentId = await createPayment(pendingBooking.id, 'succeeded', 3150, 'pending');
    await createPayment(pendingBooking.id, 'succeeded', 3150, 'pending');

    // Second completed + succeeded (already paid out): originally €20.00 (+ €1.50 platform fee)
    const paidBooking = await createBooking(
      ids.student,
      serviceId,
      -10,
      'completed',
      'System design',
      2000,
    );
    const paidOutAt = new Date('2026-12-01T10:30:00.000Z');
    await createPayment(paidBooking.id, 'succeeded', 2150, 'pending');
    await createPayment(paidBooking.id, 'failed', 2150, 'paid', paidOutAt, 'MANUAL-PAYOUT-001');

    // Non-eligible bookings: confirmed (not completed), cancelled, completed with failed payment, and other mentor's booking
    const confirmedBooking = await createBooking(
      ids.student,
      serviceId,
      2,
      'confirmed',
      'System design',
      3000,
    );
    await createPayment(confirmedBooking.id, 'succeeded', 3150, 'pending');

    const failedCompleted = await createBooking(
      ids.student,
      serviceId,
      -3,
      'completed',
      'System design',
      3000,
    );
    await createPayment(failedCompleted.id, 'failed', 3150, 'pending');

    const otherBooking = await createBooking(
      ids.student,
      otherServiceId,
      -4,
      'completed',
      'Algorithms',
      5000,
    );
    await createPayment(otherBooking.id, 'succeeded', 5150, 'pending');

    // Change service price after booking: completed session payout must still use originally agreed 3000 / 2000.
    await pool.query('UPDATE service SET price_cents = 9900 WHERE id = $1', [serviceId]);

    const response = await request('/mentors/me/payouts', ids.mentor);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();

    expect(body.totalsByCurrency[0].pendingTotalCents).toBe(3000);
    expect(body.totalsByCurrency[0].paidTotalCents).toBe(2000);
    expect(body.totalsByCurrency[0].pendingCount).toBe(1);
    expect(body.totalsByCurrency[0].paidCount).toBe(1);
    expect(body.totalsByCurrency[0].currency).toBe('eur');
    expect(body.payouts).toHaveLength(2);
    expect(body.payouts[0]).toMatchObject({
      bookingId: pendingBooking.id,
      paymentId: pendingPaymentId,
      serviceTitle: 'System design',
      amountOwedCents: 3000,
      currency: 'eur',
      payoutStatus: 'pending',
      paidOutAt: null,
      payoutReference: null,
    });
    expect(body.payouts[1]).toMatchObject({
      bookingId: paidBooking.id,
      serviceTitle: 'System design',
      amountOwedCents: 2000,
      currency: 'eur',
      payoutStatus: 'paid',
      paidOutAt: paidOutAt.toISOString(),
      payoutReference: 'MANUAL-PAYOUT-001',
    });

    const adminPending = await (await request('/admin/payouts', ids.admin)).json();
    expect(
      adminPending.pending.filter(
        (row: { bookingId: string }) => row.bookingId === pendingBooking.id,
      ),
    ).toHaveLength(1);
    expect(
      (
        await request('/admin/payouts', ids.admin, 'POST', {
          bookingIds: [pendingBooking.id],
          paymentDate: '2026-12-05',
          reference: 'MANUAL-PAYOUT-002',
        })
      ).status,
    ).toBe(201);

    const refreshed = await (await request('/mentors/me/payouts', ids.mentor)).json();
    expect(refreshed.totalsByCurrency[0].pendingTotalCents).toBe(0);
    expect(refreshed.totalsByCurrency[0].paidTotalCents).toBe(5000);
    expect(refreshed.payouts[0]).toMatchObject({
      bookingId: pendingBooking.id,
      payoutStatus: 'paid',
      paidOutAt: '2026-12-05',
      payoutReference: 'MANUAL-PAYOUT-002',
    });
  });

  it('returns an empty list and zero pending total when the mentor has no eligible sessions', async () => {
    const response = await request('/mentors/me/payouts', ids.emptyMentor);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      payouts: [],
      totalsByCurrency: [
        {
          pendingTotalCents: 0,
          paidTotalCents: 0,
          pendingCount: 0,
          paidCount: 0,
          currency: 'eur',
        },
      ],
    });
  });

  it('keeps totals per currency and matches the admin choice for payment retries', async () => {
    const serviceId = await createService(ids.emptyMentor, 'Currency test', 1200);
    const booking = await createBooking(
      ids.student,
      serviceId,
      -1,
      'completed',
      'Currency test',
      1200,
    );
    const first = await createPayment(booking.id, 'succeeded', 1350);
    await pool.query("UPDATE payment SET currency = 'usd' WHERE id = $1", [first]);
    await createPayment(booking.id, 'succeeded', 1350);
    const euroBooking = await createBooking(
      ids.student,
      serviceId,
      -2,
      'completed',
      'Euro test',
      800,
    );
    await createPayment(euroBooking.id, 'succeeded', 950);

    const mentor = await (await request('/mentors/me/payouts', ids.emptyMentor)).json();
    const admin = await (await request('/admin/payouts', ids.admin)).json();
    expect(mentor.payouts).toHaveLength(2);
    expect(
      mentor.payouts.find((row: { bookingId: string }) => row.bookingId === booking.id).currency,
    ).toBe('usd');
    expect(
      admin.pending.find((row: { bookingId: string }) => row.bookingId === booking.id).currency,
    ).toBe('usd');
    expect(mentor.totalsByCurrency).toEqual(
      expect.arrayContaining([
        {
          currency: 'usd',
          pendingTotalCents: 1200,
          paidTotalCents: 0,
          pendingCount: 1,
          paidCount: 0,
        },
        {
          currency: 'eur',
          pendingTotalCents: 800,
          paidTotalCents: 0,
          pendingCount: 1,
          paidCount: 0,
        },
      ]),
    );
  });

  it('denies access when requesting another mentor payouts or trying to mark a payout as paid', async () => {
    const serviceId = await createService(ids.otherMentor, 'Security review', 4500);
    const booking = await createBooking(
      ids.student,
      serviceId,
      -2,
      'completed',
      'Security review',
      4500,
    );
    const paymentId = await createPayment(booking.id, 'succeeded', 4650, 'pending');

    // Requesting another mentor's payouts is denied (403).
    expect((await request(`/mentors/${ids.otherMentor}/payouts`, ids.mentor)).status).toBe(403);

    // Attempting to mark own or another mentor's payout as paid is denied (403) and changes nothing.
    for (const [method, path] of [
      ['PATCH', `/mentors/me/payouts/${paymentId}`],
      ['POST', `/mentors/me/payouts/${paymentId}/pay`],
      ['PATCH', `/mentors/${ids.otherMentor}/payouts/${paymentId}`],
      ['POST', `/mentors/me/payouts`],
    ] as const) {
      const attempt = await request(path, ids.mentor, method, {
        payoutStatus: 'paid',
        payoutReference: 'SELF-MARK',
      });
      expect(attempt.status).toBe(403);
    }

    const { rows } = await pool.query<{ payout_status: string; payout_reference: string | null }>(
      'SELECT payout_status, payout_reference FROM payment WHERE id = $1',
      [paymentId],
    );
    expect(rows[0]).toEqual({ payout_status: 'pending', payout_reference: null });
  });

  it.each([
    [undefined, 401],
    [ids.student, 403],
    [ids.admin, 403],
  ] as const)('rejects non-mentor access to mentor payouts (%s)', async (userId, status) => {
    expect((await request('/mentors/me/payouts', userId)).status).toBe(status);
  });
});

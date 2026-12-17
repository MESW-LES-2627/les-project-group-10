import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { createSessionToken } from '../../src/modules/auth/session.js';

const ids = {
  admin: randomUUID(),
  student: randomUUID(),
  mentor: randomUUID(),
  service: randomUUID(),
  one: randomUUID(),
  two: randomUUID(),
  pending: randomUUID(),
  cancelled: randomUUID(),
  pendingBooking: randomUUID(),
  failed: randomUUID(),
  expired: randomUUID(),
  legacyPaid: randomUUID(),
};
let server: Server;
let origin: string;
const call = (method: string, user?: string, body?: unknown) =>
  fetch(`${origin}/api/admin/payouts`, {
    method,
    headers: {
      ...(user ? { Cookie: `session=${createSessionToken(user)}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const payout = (bookingIds: string[]) => ({
  bookingIds,
  paymentDate: '2026-01-02',
  reference: 'bank-ref',
});

beforeAll(async () => {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { env: process.env });
  for (const id of [ids.admin, ids.student, ids.mentor])
    await pool.query(
      'INSERT INTO "user" (id, username, email, password_hash) VALUES ($1, $2, $3, $4)',
      [id, id, `${id}@example.com`, 'unused'],
    );
  await pool.query('INSERT INTO admin (user_id) VALUES ($1)', [ids.admin]);
  await pool.query('INSERT INTO student (user_id) VALUES ($1)', [ids.student]);
  await pool.query("INSERT INTO mentor (user_id, headline, bio) VALUES ($1, 'mentor', 'bio')", [
    ids.mentor,
  ]);
  await pool.query(
    "INSERT INTO service (id, mentor_id, title, description, price_cents, duration_minutes) VALUES ($1, $2, 'Service', 'description', 2000, 60)",
    [ids.service, ids.mentor],
  );
  for (const [id, status, payment] of [
    [ids.one, 'completed', 'succeeded'],
    [ids.two, 'completed', 'succeeded'],
    [ids.pending, 'completed', 'pending'],
    [ids.cancelled, 'cancelled', 'succeeded'],
    [ids.pendingBooking, 'pending_payment', 'succeeded'],
    [ids.failed, 'completed', 'failed'],
    [ids.expired, 'completed', 'expired'],
    [ids.legacyPaid, 'completed', 'succeeded'],
  ]) {
    await pool.query(
      'INSERT INTO booking (id, student_id, service_id, scheduled_at, status, service_price_cents) VALUES ($1, $2, $3, now(), $4, 1200)',
      [id, ids.student, ids.service, status],
    );
    await pool.query(
      'INSERT INTO payment (booking_id, amount_cents, status, reservation_expires_at) VALUES ($1, 1350, $2, now())',
      [id, payment],
    );
  }
  await pool.query(
    "UPDATE payment SET payout_status = 'paid', paid_out_at = now() WHERE booking_id = $1",
    [ids.legacyPaid],
  );
  // Multiple attempts must not duplicate a session.
  await pool.query(
    "INSERT INTO payment (booking_id, amount_cents, status, reservation_expires_at) VALUES ($1, 1350, 'failed', now())",
    [ids.one],
  );
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing address');
  origin = `http://127.0.0.1:${address.port}`;
}, 30000);
afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  await pool.query('DELETE FROM manual_payout_booking WHERE booking_id = ANY($1::uuid[])', [
    [ids.one, ids.two],
  ]);
  await pool.query('DELETE FROM manual_payout WHERE mentor_id = $1', [ids.mentor]);
  await pool.query('DELETE FROM payment WHERE booking_id = ANY($1::uuid[])', [
    [
      ids.one,
      ids.two,
      ids.pending,
      ids.cancelled,
      ids.pendingBooking,
      ids.failed,
      ids.expired,
      ids.legacyPaid,
    ],
  ]);
  await pool.query('DELETE FROM booking WHERE id = ANY($1::uuid[])', [
    [
      ids.one,
      ids.two,
      ids.pending,
      ids.cancelled,
      ids.pendingBooking,
      ids.failed,
      ids.expired,
      ids.legacyPaid,
    ],
  ]);
  await pool.query('DELETE FROM service WHERE id = $1', [ids.service]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [
    [ids.admin, ids.student, ids.mentor],
  ]);
  await pool.end();
});
describe('manual payouts', () => {
  it('guards reads and writes', async () => {
    expect((await call('GET')).status).toBe(401);
    expect((await call('GET', ids.student)).status).toBe(403);
    expect((await call('POST', ids.mentor, payout([ids.one]))).status).toBe(403);
  });
  it('lists only eligible sessions once at the booked service price', async () => {
    const data = await (await call('GET', ids.admin)).json();
    const ours = data.pending.filter((s: { mentorId: string }) => s.mentorId === ids.mentor);
    expect(ours.map((s: { bookingId: string }) => s.bookingId).sort()).toEqual(
      [ids.one, ids.two].sort(),
    );
    expect(ours.reduce((sum: number, s: { amountCents: number }) => sum + s.amountCents, 0)).toBe(
      2400,
    );
  });
  it('rejects invalid and ineligible requests without changing pending sessions', async () => {
    expect(
      (await call('POST', ids.admin, { ...payout([ids.one]), paymentDate: '9999-12-31' })).status,
    ).toBe(400);
    expect((await call('POST', ids.admin, { ...payout([ids.one]), reference: ' ' })).status).toBe(
      400,
    );
    expect((await call('POST', ids.admin, payout([ids.one, ids.pending]))).status).toBe(409);
    const data = await (await call('GET', ids.admin)).json();
    expect(data.pending.some((s: { bookingId: string }) => s.bookingId === ids.one)).toBe(true);
  });
  it('allows only one simultaneous payout and persists its details', async () => {
    const results = await Promise.all([
      call('POST', ids.admin, payout([ids.one, ids.two])),
      call('POST', ids.admin, payout([ids.one, ids.two])),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const data = await (await call('GET', ids.admin)).json();
    expect(data.pending.some((s: { mentorId: string }) => s.mentorId === ids.mentor)).toBe(false);
    const record = data.history.find((p: { mentorId: string }) => p.mentorId === ids.mentor);
    expect(record).toMatchObject({
      amountCents: '2400',
      paymentDate: '2026-01-02',
      reference: 'bank-ref',
    });
    expect(record.sessions).toHaveLength(2);
  });
});

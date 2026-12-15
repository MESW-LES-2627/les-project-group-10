import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/modules/bookings/stripe.js', () => ({
  stripe: { paymentIntents: { create: vi.fn(), retrieve: vi.fn(), cancel: vi.fn() } },
}));
const pusherMock = vi.hoisted(() => ({
  authorizeChannel: vi.fn(() => ({ auth: 'test-key:test-signature' })),
  trigger: vi.fn(),
}));
vi.mock('../../src/modules/chat/pusher.js', () => ({ pusher: pusherMock }));
import type Stripe from 'stripe';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { withTransaction } from '../../src/db/transaction.js';
import { createSessionToken } from '../../src/modules/auth/session.js';
import { createPendingBooking } from '../../src/modules/bookings/bookings.queries.js';
import { stripe } from '../../src/modules/bookings/stripe.js';

// The fee rate is one shared row, so this file sets it itself and puts the old value back.
const SERVICE_PRICE = 3000;
let server: Server;
let origin: string;
let originalBasisPoints: number;
const users: string[] = [];
const mentors: string[] = [];
let adminId: string;
let studentId: string;
let mentorId: string;

async function newUser(role: 'admin' | 'student' | 'mentor') {
  const id = randomUUID();
  await pool.query('INSERT INTO "user" (id, username, email, password_hash) VALUES ($1,$2,$3,$4)', [
    id,
    `Pricing ${role}`,
    `${id}@example.com`,
    'unused',
  ]);
  if (role === 'mentor') {
    await pool.query('INSERT INTO mentor (user_id, bio, onboarding_finished) VALUES ($1,$2,true)', [
      id,
      'Pricing test',
    ]);
    mentors.push(id);
  } else {
    await pool.query(`INSERT INTO ${role} (user_id) VALUES ($1)`, [id]);
  }
  users.push(id);
  return id;
}

// Each selection gets its own hour, because a mentor cannot have two slots at the same time.
let slotCount = 0;
async function selection() {
  const hours = 2 * ++slotCount;
  const service = await pool.query(
    'INSERT INTO service (mentor_id,title,description,price_cents,duration_minutes) VALUES ($1,$2,$3,$4,60) RETURNING id',
    [mentorId, 'Pricing review', 'Test session', SERVICE_PRICE],
  );
  const slot = await pool.query(
    `INSERT INTO mentor_availability_slot (mentor_id,service_id,starts_at,ends_at)
     VALUES ($1,$2,date_trunc('hour', now()) + interval '2 days' + make_interval(hours => $3),
             date_trunc('hour', now()) + interval '2 days' + make_interval(hours => $3 + 1))
     RETURNING to_char(starts_at AT TIME ZONE 'Europe/Lisbon','YYYY-MM-DD') AS date, to_char(starts_at AT TIME ZONE 'Europe/Lisbon','HH24:MI') AS time`,
    [mentorId, service.rows[0].id, hours],
  );
  return {
    serviceId: service.rows[0].id as string,
    ...(slot.rows[0] as { date: string; time: string }),
    idempotencyKey: randomUUID(),
  };
}

function call(method: string, path: string, userId?: string, body?: unknown) {
  return fetch(`${origin}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(userId ? { Cookie: `session=${createSessionToken(userId)}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const getFee = (userId?: string) => call('GET', '/api/admin/settings/platform-fee', userId);
const putFee = (userId: string | undefined, body: unknown) =>
  call('PUT', '/api/admin/settings/platform-fee', userId, body);

async function setRate(percent: number) {
  expect((await putFee(adminId, { feePercent: percent })).status).toBe(200);
}
async function storedBasisPoints() {
  const { rows } = await pool.query('SELECT fee_basis_points FROM platform_fee_setting');
  return rows[0].fee_basis_points as number;
}
async function paymentRows(bookingId: string) {
  const { rows } = await pool.query<{ amount_cents: number; fee_cents: number }>(
    'SELECT amount_cents, fee_cents FROM payment WHERE booking_id = $1 ORDER BY created_at, id',
    [bookingId],
  );
  return rows;
}
function intent(id: string, overrides: Partial<Stripe.PaymentIntent> = {}) {
  return {
    id,
    client_secret: 'test_secret',
    livemode: false,
    status: 'requires_payment_method',
    ...overrides,
  } as Stripe.PaymentIntent;
}

beforeAll(async () => {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { env: process.env });
  originalBasisPoints = await storedBasisPoints();
  adminId = await newUser('admin');
  studentId = await newUser('student');
  mentorId = await newUser('mentor');
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test listener');
  origin = `http://127.0.0.1:${address.port}`;
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(stripe.paymentIntents.create).mockImplementation(async (params) =>
    intent(`pi_${params!.metadata!.paymentId}`),
  );
  vi.mocked(stripe.paymentIntents.retrieve).mockImplementation(async (id) => intent(id));
  vi.mocked(stripe.paymentIntents.cancel).mockImplementation(async (id) =>
    intent(id, { status: 'canceled' }),
  );
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await pool.query('UPDATE platform_fee_setting SET fee_basis_points = $1', [originalBasisPoints]);
  await pool.query(
    'DELETE FROM payment WHERE booking_id IN (SELECT id FROM booking WHERE student_id=ANY($1::uuid[]))',
    [users],
  );
  await pool.query('DELETE FROM booking WHERE student_id=ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM service WHERE mentor_id=ANY($1::uuid[])', [mentors]);
  await pool.query('DELETE FROM mentor_availability_slot WHERE mentor_id=ANY($1::uuid[])', [
    mentors,
  ]);
  await pool.query('DELETE FROM "user" WHERE id=ANY($1::uuid[])', [users]);
  await pool.end();
});

describe('who may read or change the fee', () => {
  it('lets an administrator read the current percentage', async () => {
    await setRate(12.5);
    const response = await getFee(adminId);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ feePercent: 12.5 });
  });

  it.each([
    ['logged out', () => undefined, 401],
    ['a student', () => studentId, 403],
    ['a mentor', () => mentorId, 403],
  ])('denies %s', async (_name, who, status) => {
    await setRate(7);
    expect((await getFee(who())).status).toBe(status);
    expect((await putFee(who(), { feePercent: 50 })).status).toBe(status);
    expect(await storedBasisPoints()).toBe(700);
  });
});

describe('changing the fee', () => {
  it('stores a valid percentage and returns it', async () => {
    const response = await putFee(adminId, { feePercent: 12.34 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ feePercent: 12.34 });
    expect(await storedBasisPoints()).toBe(1234);
    expect(await (await getFee(adminId)).json()).toEqual({ feePercent: 12.34 });
  });

  it('accepts both ends of the range', async () => {
    expect((await putFee(adminId, { feePercent: 0 })).status).toBe(200);
    expect(await storedBasisPoints()).toBe(0);
    expect((await putFee(adminId, { feePercent: 100 })).status).toBe(200);
    expect(await storedBasisPoints()).toBe(10_000);
  });

  it('records which administrator made the change', async () => {
    await setRate(9);
    const { rows } = await pool.query('SELECT updated_by FROM platform_fee_setting');
    expect(rows[0].updated_by).toBe(adminId);
  });

  it.each([
    ['negative', { feePercent: -1 }],
    ['over 100', { feePercent: 100.5 }],
    ['text', { feePercent: 'abc' }],
    ['text that looks like a number', { feePercent: '12' }],
    ['missing', {}],
    ['null', { feePercent: null }],
    ['more than two decimals', { feePercent: 12.345 }],
  ])('rejects a %s value and keeps the stored fee', async (_name, body) => {
    await setRate(8);
    const response = await putFee(adminId, body);
    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe('validation_error');
    expect(error.fields.feePercent).toEqual(expect.any(String));
    expect(await storedBasisPoints()).toBe(800);
  });
});

describe('what students see and pay', () => {
  it('shows the new fee in the quote of each service on the mentor profile', async () => {
    const { serviceId } = await selection();
    const quoteAt = async () => {
      const { mentor } = await (await call('GET', `/api/mentors/${mentorId}`)).json();
      return mentor.services.find((service: { id: string }) => service.id === serviceId).quote;
    };
    await setRate(10);
    expect(await quoteAt()).toEqual({ servicePriceCents: 3000, feeCents: 300, totalCents: 3300 });
    await setRate(12);
    expect(await quoteAt()).toEqual({ servicePriceCents: 3000, feeCents: 360, totalCents: 3360 });
  });

  it('charges the quoted total, the same total Stripe is asked for, and stores the fee', async () => {
    await setRate(12);
    const input = await selection();
    const response = await call('POST', '/api/bookings/checkout/stripe', studentId, input);
    expect(response.status).toBe(200);
    const { booking } = await response.json();
    expect(booking).toMatchObject({
      service_price_cents: 3000,
      fee_cents: 360,
      amount_cents: 3360,
    });
    expect(await paymentRows(booking.id)).toEqual([{ amount_cents: 3360, fee_cents: 360 }]);
    expect(vi.mocked(stripe.paymentIntents.create).mock.calls[0][0]).toMatchObject({
      amount: 3360,
    });
  });

  it('keeps the fee of an earlier payment after the rate changes', async () => {
    await setRate(12);
    const input = await selection();
    const { booking } = await (
      await call('POST', '/api/bookings/checkout/stripe', studentId, input)
    ).json();
    await setRate(25);

    for (const path of [`/api/bookings/${booking.id}`, `/api/bookings/checkout/${booking.id}`]) {
      const body = await (await call('GET', path, studentId)).json();
      expect((body.booking ?? body).fee_cents).toBe(360);
    }
    const history = await (
      await call('GET', `/api/bookings/history/${booking.id}`, studentId)
    ).json();
    expect(history.booking.payments).toMatchObject([{ amount_cents: 3360, fee_cents: 360 }]);
  });

  it('charges a student already in checkout the total they were shown, not the new one', async () => {
    await setRate(12);
    const input = await selection();
    // The checkout page is open: the booking and its payment exist, no Stripe intent yet.
    const bookingId = await withTransaction((client) =>
      createPendingBooking(client, studentId, input),
    );
    await setRate(40);

    const response = await call('GET', `/api/bookings/checkout/${bookingId}`, studentId);
    expect(response.status).toBe(200);
    expect((await response.json()).booking).toMatchObject({ fee_cents: 360, amount_cents: 3360 });
    expect(vi.mocked(stripe.paymentIntents.create).mock.calls[0][0]).toMatchObject({
      amount: 3360,
    });
    expect(await paymentRows(bookingId)).toEqual([{ amount_cents: 3360, fee_cents: 360 }]);
  });

  it('keeps the original fee when a failed payment is retried after the rate changes', async () => {
    await setRate(12);
    const input = await selection();
    const { booking, attemptId } = await (
      await call('POST', '/api/bookings/checkout/stripe', studentId, input)
    ).json();
    vi.mocked(stripe.paymentIntents.retrieve).mockImplementation(async (id) =>
      intent(id, {
        last_payment_error: { code: 'card_declined' } as Stripe.PaymentIntent.LastPaymentError,
      }),
    );
    expect(
      (await (await call('GET', `/api/bookings/checkout/${booking.id}`, studentId)).json()).booking
        .payment_status,
    ).toBe('failed');
    vi.mocked(stripe.paymentIntents.retrieve).mockImplementation(async (id) => intent(id));
    await setRate(40);

    const retried = await call('POST', `/api/bookings/checkout/${booking.id}/retry`, studentId, {
      attemptId,
    });
    expect(retried.status).toBe(200);
    expect(await paymentRows(booking.id)).toEqual([
      { amount_cents: 3360, fee_cents: 360 },
      { amount_cents: 3360, fee_cents: 360 },
    ]);
  });

  it('uses the new rate for a booking made after the change', async () => {
    await setRate(12);
    const first = await (
      await call('POST', '/api/bookings/checkout/stripe', studentId, await selection())
    ).json();
    await setRate(20);
    const second = await (
      await call('POST', '/api/bookings/checkout/stripe', studentId, await selection())
    ).json();
    expect(first.booking).toMatchObject({ fee_cents: 360, amount_cents: 3360 });
    expect(second.booking).toMatchObject({ fee_cents: 600, amount_cents: 3600 });
  });
});

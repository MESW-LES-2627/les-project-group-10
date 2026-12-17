import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import { createSessionToken } from '../../src/modules/auth/session.js';

// Issue #37: admins ban and unban users. Each test that changes a ban uses its own user, so
// tests do not depend on each other's order.
const PASSWORD = 'BanTest123!';
const ids: Record<string, string> = {
  admin: randomUUID(),
  otherAdmin: randomUUID(),
  student: randomUUID(), // banned and unbanned through the API
  mentor: randomUUID(), // finished onboarding, so it has a public profile
  bystander: randomUUID(), // a student the non-admin tries to ban
  repeat: randomUUID(), // banned, unbanned and banned again
  race: randomUUID(), // two admins ban at the same time
  invalid: randomUUID(), // ban requests with a bad reason
  deleted: randomUUID(), // soft-deleted
  flag: randomUUID(), // checks the "user".is_banned copy kept by the trigger
};

let server: Server;
let origin: string;

function request(method: string, path: string, userId?: string, body?: unknown) {
  return fetch(`${origin}${path}`, {
    method,
    headers: {
      ...(userId ? { Cookie: `session=${createSessionToken(userId)}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const ban = (target: string, by: string | undefined, reason: unknown = 'Abusive messages') =>
  request('POST', `/api/admin/users/${target}/ban`, by, { reason });
const unban = (target: string, by: string | undefined) =>
  request('DELETE', `/api/admin/users/${target}/ban`, by);
const login = (userId: string) =>
  request('POST', '/api/auth/login', undefined, {
    email: `${userId}@example.com`,
    password: PASSWORD,
  });

async function banRows(userId: string) {
  const { rows } = await pool.query<{
    reason: string;
    banned_by: string | null;
    unbanned_at: Date | null;
  }>('SELECT reason, banned_by, unbanned_at FROM ban WHERE user_id = $1 ORDER BY banned_at', [
    userId,
  ]);
  return rows;
}

async function listedStudent(userId: string) {
  const body = await (await request('GET', '/api/admin/students?pageSize=50', ids.admin)).json();
  return body.users.find((u: { id: string }) => u.id === userId);
}

beforeAll(async () => {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { env: process.env });
  const password = await hashPassword(PASSWORD);
  // created_at far in the future keeps these users on the first page of the admin list
  for (const [role, id] of Object.entries(ids)) {
    await pool.query(
      `INSERT INTO "user" (id, username, email, password_hash, is_deleted, created_at)
       VALUES ($1, $2, $3, $4, $5, '2099-06-01T10:00:00Z')`,
      [id, `ban-${role}`, `${id}@example.com`, password, role === 'deleted'],
    );
  }
  await pool.query('INSERT INTO admin (user_id) VALUES ($1), ($2)', [ids.admin, ids.otherAdmin]);
  await pool.query('INSERT INTO student (user_id) SELECT unnest($1::uuid[])', [
    [ids.student, ids.bystander, ids.repeat, ids.race, ids.invalid, ids.deleted, ids.flag],
  ]);
  await pool.query(
    `INSERT INTO mentor (user_id, headline, bio, onboarding_finished)
     VALUES ($1, 'Headline', 'Bio', true)`,
    [ids.mentor],
  );

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP test address');
  origin = `http://127.0.0.1:${address.port}`;
}, 30000);

afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  // ban rows go with their user (ON DELETE CASCADE)
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [Object.values(ids)]);
  await pool.end();
});

describe('access control', () => {
  it('returns 401 without a session', async () => {
    expect((await ban(ids.bystander, undefined)).status).toBe(401);
    expect((await unban(ids.bystander, undefined)).status).toBe(401);
  });

  it('rejects a non-admin with 403 and leaves the status unchanged', async () => {
    const banResponse = await ban(ids.bystander, ids.student);
    expect(banResponse.status).toBe(403);
    expect((await banResponse.json()).error.code).toBe('not_an_admin');
    expect((await unban(ids.bystander, ids.mentor)).status).toBe(403);
    expect(await banRows(ids.bystander)).toEqual([]);
  });
});

describe('POST /api/admin/users/:id/ban', () => {
  it('saves the ban with its reason and the admin, and the list shows it', async () => {
    const response = await ban(ids.student, ids.admin, '  Abusive messages  ');
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.ban).toMatchObject({ userId: ids.student, reason: 'Abusive messages' });

    expect(await banRows(ids.student)).toEqual([
      { reason: 'Abusive messages', banned_by: ids.admin, unbanned_at: null },
    ]);
    expect(await listedStudent(ids.student)).toMatchObject({
      isBanned: true,
      banReason: 'Abusive messages',
    });
  });

  it('denies login to the banned user with an account-status message', async () => {
    const response = await login(ids.student);
    expect(response.status).toBe(403);
    const { error } = await response.json();
    expect(error.code).toBe('banned');
    expect(error.message).toMatch(/banned/i);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rejects the next request of a session that was open before the ban', async () => {
    // the cookie is still validly signed: only the server-side ban check stops it
    const response = await request('GET', '/api/me', ids.student);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('banned');
  });

  it('hides a banned mentor from the public profile', async () => {
    expect((await request('GET', `/api/mentors/${ids.mentor}`)).status).toBe(200);
    expect((await ban(ids.mentor, ids.admin, 'Fake credentials')).status).toBe(201);
    expect((await request('GET', `/api/mentors/${ids.mentor}`)).status).toBe(404);
    expect((await request('GET', '/api/me', ids.mentor)).status).toBe(403);
  });

  it('returns 409 already_banned for a user who is already banned', async () => {
    const response = await ban(ids.student, ids.otherAdmin, 'Second reason');
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('already_banned');
    expect(await banRows(ids.student)).toHaveLength(1);
  });

  it('keeps one active ban when two admins ban at the same time', async () => {
    const statuses = (
      await Promise.all([ban(ids.race, ids.admin), ban(ids.race, ids.otherAdmin)])
    ).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, 409]);
    expect(await banRows(ids.race)).toHaveLength(1);
  });

  it.each([
    ['a missing reason', undefined],
    ['an empty reason', ''],
    ['a whitespace-only reason', '   '],
    ['a reason that is too long', 'a'.repeat(501)],
  ])('returns 400 for %s and does not ban', async (_name, reason) => {
    const response = await request('POST', `/api/admin/users/${ids.invalid}/ban`, ids.admin, {
      ...(reason === undefined ? {} : { reason }),
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error.fields).toHaveProperty('reason');
    expect(await banRows(ids.invalid)).toEqual([]);
  });

  it('returns 404 for an unknown, malformed or soft-deleted user', async () => {
    for (const target of [randomUUID(), 'not-a-uuid', ids.deleted]) {
      const response = await ban(target, ids.admin);
      expect(response.status, target).toBe(404);
      expect((await response.json()).error.code).toBe('user_not_found');
    }
  });

  it('refuses to ban an admin, including the admin making the request', async () => {
    for (const target of [ids.otherAdmin, ids.admin]) {
      const response = await ban(target, ids.admin);
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe('cannot_ban_admin');
      expect(await banRows(target)).toEqual([]);
    }
  });
});

describe('DELETE /api/admin/users/:id/ban', () => {
  it('lifts the ban, keeps it as history, and the user can log in again', async () => {
    expect((await unban(ids.student, ids.admin)).status).toBe(204);

    const rows = await banRows(ids.student);
    expect(rows).toHaveLength(1);
    expect(rows[0].unbanned_at).toBeInstanceOf(Date);
    expect(await listedStudent(ids.student)).toMatchObject({ isBanned: false, banReason: null });

    expect((await login(ids.student)).status).toBe(200);
    expect((await request('GET', '/api/me', ids.student)).status).toBe(200);
  });

  it('returns 409 not_banned for a user who is not banned', async () => {
    const response = await unban(ids.bystander, ids.admin);
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('not_banned');
  });

  it('returns 404 for an unknown user', async () => {
    expect((await unban(randomUUID(), ids.admin)).status).toBe(404);
  });

  it('allows banning again after an unban, keeping both bans', async () => {
    expect((await ban(ids.repeat, ids.admin, 'First')).status).toBe(201);
    expect((await unban(ids.repeat, ids.admin)).status).toBe(204);
    expect((await ban(ids.repeat, ids.admin, 'Second')).status).toBe(201);

    const rows = await banRows(ids.repeat);
    expect(rows.map((r) => [r.reason, r.unbanned_at === null])).toEqual([
      ['First', false],
      ['Second', true],
    ]);
    expect(await listedStudent(ids.repeat)).toMatchObject({ isBanned: true, banReason: 'Second' });
  });
});

// Migration 018 keeps "user".is_banned as a column, synced from the ban table by a trigger, so the
// release deployed before it keeps working while the migration runs ahead of the new code and
// after a rollback. That release reads the bare column, as in this query.
describe('"user".is_banned stays in sync for the previous release', () => {
  async function previousReleaseFlag(userId: string) {
    const { rows } = await pool.query<{ is_banned: boolean }>(
      'SELECT id, username, email, password_hash, is_banned, is_deleted FROM "user" WHERE id = $1',
      [userId],
    );
    return rows[0].is_banned;
  }

  it('follows ban, unban and a second ban', async () => {
    expect(await previousReleaseFlag(ids.flag)).toBe(false);
    expect((await ban(ids.flag, ids.admin, 'First')).status).toBe(201);
    expect(await previousReleaseFlag(ids.flag)).toBe(true);
    expect((await unban(ids.flag, ids.admin)).status).toBe(204);
    expect(await previousReleaseFlag(ids.flag)).toBe(false);
    expect((await ban(ids.flag, ids.admin, 'Second')).status).toBe(201);
    expect(await previousReleaseFlag(ids.flag)).toBe(true);
  });

  it('is recomputed when ban rows are deleted by hand', async () => {
    // deleting the closed "First" ban leaves the active "Second" ban, so the user stays banned
    await pool.query('DELETE FROM ban WHERE user_id = $1 AND unbanned_at IS NOT NULL', [ids.flag]);
    expect(await previousReleaseFlag(ids.flag)).toBe(true);

    await pool.query('DELETE FROM ban WHERE user_id = $1', [ids.flag]);
    expect(await previousReleaseFlag(ids.flag)).toBe(false);
  });
});

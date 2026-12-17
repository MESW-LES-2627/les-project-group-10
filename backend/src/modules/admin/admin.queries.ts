import { pool } from '../../db/pool.js';

// Only these columns are ever selected: password_hash never leaves the database.
export type UserListRow = {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  banReason: string | null;
  createdAt: Date;
  alsoOtherRole: boolean;
};

export type StudentListRow = {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  banReason: string | null;
  createdAt: Date;
  alsoMentor: boolean;
};

export type MentorListRow = {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  banReason: string | null;
  createdAt: Date;
  alsoStudent: boolean;
};

export type Page<T> = { users: T[]; total: number };

// Role tables an admin list can be built from. Fixed in code so these
// identifiers are never interpolated from request input.
type RoleTable = 'student' | 'mentor';

// u.is_banned is a copy of "has an active ban row", kept in sync by a trigger (migration 018).
// Soft-deleted users are hidden. "id" breaks created_at ties so pages stay stable.
// $1 = page size, $2 = rows to skip.
async function listUsersWithRole(
  roleTable: RoleTable,
  otherRoleTable: RoleTable,
  page: number,
  pageSize: number,
): Promise<Page<UserListRow>> {
  const { rows } = await pool.query<UserListRow>(
    `SELECT u.id,
            u.username,
            u.email,
            u.is_banned AS "isBanned",
            (SELECT b.reason FROM ban b WHERE b.user_id = u.id AND b.unbanned_at IS NULL)
              AS "banReason",
            u.created_at AS "createdAt",
            EXISTS (SELECT 1 FROM ${otherRoleTable} o WHERE o.user_id = u.id) AS "alsoOtherRole"
     FROM ${roleTable} r
     JOIN "user" u ON u.id = r.user_id
     WHERE NOT u.is_deleted
     ORDER BY u.created_at DESC, u.id
     LIMIT $1 OFFSET $2`,
    [pageSize, (page - 1) * pageSize],
  );
  const { rows: count } = await pool.query<{ total: string }>(
    `SELECT COUNT(*) AS total
     FROM ${roleTable} r
     JOIN "user" u ON u.id = r.user_id
     WHERE NOT u.is_deleted`,
  );
  return { users: rows, total: Number(count[0].total) };
}

export async function listStudents(page: number, pageSize: number): Promise<Page<StudentListRow>> {
  const { users, total } = await listUsersWithRole('student', 'mentor', page, pageSize);
  return {
    users: users.map(({ alsoOtherRole, ...u }) => ({ ...u, alsoMentor: alsoOtherRole })),
    total,
  };
}

// Lists every mentor, including those who have not finished onboarding yet.
export async function listMentors(page: number, pageSize: number): Promise<Page<MentorListRow>> {
  const { users, total } = await listUsersWithRole('mentor', 'student', page, pageSize);
  return {
    users: users.map(({ alsoOtherRole, ...u }) => ({ ...u, alsoStudent: alsoOtherRole })),
    total,
  };
}

export type BanTarget = { isDeleted: boolean; isAdmin: boolean };

export async function findBanTarget(userId: string): Promise<BanTarget | undefined> {
  const { rows } = await pool.query<BanTarget>(
    `SELECT u.is_deleted AS "isDeleted",
            EXISTS (SELECT 1 FROM admin a WHERE a.user_id = u.id) AS "isAdmin"
     FROM "user" u
     WHERE u.id = $1`,
    [userId],
  );
  return rows[0];
}

export type BanRow = { userId: string; reason: string; bannedAt: Date };

// Throws a unique violation (23505) when the user already has an active ban
// (index ban_one_active_per_user), so two concurrent bans cannot both succeed.
export async function insertBan(userId: string, reason: string, adminId: string): Promise<BanRow> {
  const { rows } = await pool.query<BanRow>(
    `INSERT INTO ban (user_id, reason, banned_by)
     VALUES ($1, $2, $3)
     RETURNING user_id AS "userId", reason, banned_at AS "bannedAt"`,
    [userId, reason, adminId],
  );
  return rows[0];
}

// Closes the active ban (the row is kept as history). Returns false when there was none.
export async function closeActiveBan(userId: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    'UPDATE ban SET unbanned_at = now() WHERE user_id = $1 AND unbanned_at IS NULL',
    [userId],
  );
  return rowCount === 1;
}

import { pool } from '../../db/pool.js';

// Only these columns are ever selected: password_hash never leaves the database.
export type UserListRow = {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  createdAt: Date;
  alsoOtherRole: boolean;
};

export type StudentListRow = {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  createdAt: Date;
  alsoMentor: boolean;
};

export type MentorListRow = {
  id: string;
  username: string;
  email: string;
  isBanned: boolean;
  createdAt: Date;
  alsoStudent: boolean;
};

export type Page<T> = { users: T[]; total: number };

// Role tables an admin list can be built from. Fixed in code so these
// identifiers are never interpolated from request input.
type RoleTable = 'student' | 'mentor';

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

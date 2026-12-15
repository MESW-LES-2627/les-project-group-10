import type { Pool, PoolClient } from 'pg';
import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/pool.js';
import { HttpError } from './errorHandler.js';

export type Role = 'student' | 'mentor' | 'admin';

type Queryable = Pool | PoolClient;

const ROLE_TABLE: Record<Role, string> = {
  student: 'student',
  mentor: 'mentor',
  admin: 'admin',
};

const ERROR_CODE: Record<Role, string> = {
  student: 'not_a_student',
  mentor: 'not_a_mentor',
  admin: 'not_an_admin',
};

export async function hasRole(userId: string, role: Role, db: Queryable = pool): Promise<boolean> {
  const table = ROLE_TABLE[role];
  const { rowCount } = await db.query(`SELECT 1 FROM "${table}" WHERE user_id = $1`, [userId]);
  return (rowCount ?? 0) > 0;
}

export function requireRole(role: Role) {
  return async function (_req: Request, res: Response, next: NextFunction) {
    if (!(await hasRole(res.locals.user.id, role))) {
      throw new HttpError(
        403,
        ERROR_CODE[role],
        `${role.charAt(0).toUpperCase() + role.slice(1)} access required`,
      );
    }
    next();
  };
}

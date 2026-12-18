import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/requireAdmin.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { parseBody } from '../../middleware/validate.js';
import {
  closeActiveBan,
  findBanTarget,
  insertBan,
  listMentors,
  listStudents,
} from './admin.queries.js';
import { banUserSchema, listUsersQuerySchema } from './admin.schemas.js';
import { createPayout, listPayouts } from './payouts.queries.js';
import { createPayoutSchema } from './payouts.schemas.js';
import { isUniqueViolation } from '../../db/errors.js';

export const adminRouter = Router();

// Every route below is admin-only. Guarding the router (not each route) means a route added
// later is protected by default. The frontend hiding the page is only a convenience.
adminRouter.use(requireAuth, requireAdmin);

/** GET /api/admin/students?page=1&pageSize=20 */
adminRouter.get('/students', async (req, res) => {
  const { page, pageSize } = parseBody(listUsersQuerySchema, req.query);
  const { users, total } = await listStudents(page, pageSize);
  res.json({ users, page, pageSize, total });
});

/** GET /api/admin/mentors?page=1&pageSize=20 */
adminRouter.get('/mentors', async (req, res) => {
  const { page, pageSize } = parseBody(listUsersQuerySchema, req.query);
  const { users, total } = await listMentors(page, pageSize);
  res.json({ users, page, pageSize, total });
});

adminRouter.get('/payouts', async (_req, res) => {
  res.json(await listPayouts());
});

adminRouter.post('/payouts', async (req, res) => {
  const input = parseBody(createPayoutSchema, req.body);
  res.status(201).json(await createPayout(input));
});

// Returns the user id from the URL once it is known to be a user that can be banned.
// A malformed id is treated like an unknown one (404), as in the other modules.
async function requireBanTarget(rawId: unknown): Promise<string> {
  const id = z.guid().safeParse(rawId);
  const target = id.success ? await findBanTarget(id.data) : undefined;
  if (!id.success || !target || target.isDeleted) {
    throw new HttpError(404, 'user_not_found', 'User not found');
  }
  // Admins cannot be banned, which also stops an admin from locking themselves out.
  if (target.isAdmin) {
    throw new HttpError(400, 'cannot_ban_admin', 'Administrators cannot be banned');
  }
  return id.data;
}

/** POST /api/admin/users/:id/ban  { reason } */
adminRouter.post('/users/:id/ban', async (req, res) => {
  const userId = await requireBanTarget(req.params.id);
  const { reason } = parseBody(banUserSchema, req.body);
  try {
    const ban = await insertBan(userId, reason, res.locals.user.id);
    res.status(201).json({ ban });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new HttpError(409, 'already_banned', 'This user is already banned');
    }
    throw err;
  }
});

/** DELETE /api/admin/users/:id/ban  (unban: the ban row is kept with unbanned_at set) */
adminRouter.delete('/users/:id/ban', async (req, res) => {
  const userId = await requireBanTarget(req.params.id);
  if (!(await closeActiveBan(userId))) {
    throw new HttpError(409, 'not_banned', 'This user is not banned');
  }
  res.status(204).end();
});

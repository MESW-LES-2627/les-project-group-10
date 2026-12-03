import { Router } from 'express';
import { HttpError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { findRoles } from '../auth/auth.queries.js';
import { bookingIdSchema } from '../bookings/bookings.schemas.js';
import { listBookingNotifications, markBookingNotificationRead } from './notifications.queries.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth, async (_req, res, next) => {
  const { isMentor } = await findRoles(res.locals.user.id);
  if (!isMentor)
    throw new HttpError(403, 'not_a_mentor', 'Only mentors have booking notifications');
  res.set('Cache-Control', 'no-store');
  next();
});

notificationsRouter.get('/', async (_req, res) => {
  res.json({ notifications: await listBookingNotifications(res.locals.user.id) });
});

notificationsRouter.patch('/:bookingId/read', async (req, res) => {
  const bookingId = bookingIdSchema.safeParse(req.params.bookingId);
  if (
    !bookingId.success ||
    !(await markBookingNotificationRead(res.locals.user.id, bookingId.data))
  ) {
    throw new HttpError(404, 'notification_not_found', 'Notification not found');
  }
  res.sendStatus(204);
});

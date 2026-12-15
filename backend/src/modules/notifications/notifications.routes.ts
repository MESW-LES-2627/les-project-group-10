import { Router } from 'express';
import { HttpError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { findRoles } from '../auth/auth.queries.js';
import { bookingIdSchema } from '../bookings/bookings.schemas.js';
import {
  listBookingNotifications,
  markBookingNotificationRead,
  listStudentPaymentNotifications,
  markStudentPaymentNotificationRead,
} from './notifications.queries.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth, async (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

notificationsRouter.get('/student', async (_req, res) => {
  if (!(await findRoles(res.locals.user.id)).isStudent)
    throw new HttpError(403, 'not_a_student', 'Only students have payment notifications');
  res.json({ notifications: await listStudentPaymentNotifications(res.locals.user.id) });
});

notificationsRouter.patch('/student/:paymentId/read', async (req, res) => {
  if (!(await findRoles(res.locals.user.id)).isStudent)
    throw new HttpError(403, 'not_a_student', 'Only students have payment notifications');
  const paymentId = bookingIdSchema.safeParse(req.params.paymentId);
  if (
    !paymentId.success ||
    !(await markStudentPaymentNotificationRead(res.locals.user.id, paymentId.data))
  )
    throw new HttpError(404, 'notification_not_found', 'Notification not found');
  res.sendStatus(204);
});

notificationsRouter.get('/', async (_req, res) => {
  if (!(await findRoles(res.locals.user.id)).isMentor)
    throw new HttpError(403, 'not_a_mentor', 'Only mentors have booking notifications');
  res.json({ notifications: await listBookingNotifications(res.locals.user.id) });
});

notificationsRouter.patch('/:bookingId/read', async (req, res) => {
  if (!(await findRoles(res.locals.user.id)).isMentor)
    throw new HttpError(403, 'not_a_mentor', 'Only mentors have booking notifications');
  const bookingId = bookingIdSchema.safeParse(req.params.bookingId);
  if (
    !bookingId.success ||
    !(await markBookingNotificationRead(res.locals.user.id, bookingId.data))
  ) {
    throw new HttpError(404, 'notification_not_found', 'Notification not found');
  }
  res.sendStatus(204);
});

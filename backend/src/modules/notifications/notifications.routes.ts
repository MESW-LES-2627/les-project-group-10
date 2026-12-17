import { Router } from 'express';
import { HttpError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { bookingIdSchema } from '../bookings/bookings.schemas.js';
import {
  listBookingNotifications,
  markBookingNotificationRead,
  listStudentPaymentNotifications,
  markStudentPaymentNotificationRead,
} from './notifications.queries.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const requireStudent = requireRole('student');
const requireMentor = requireRole('mentor');

notificationsRouter.get('/student', requireStudent, async (_req, res) => {
  res.json({ notifications: await listStudentPaymentNotifications(res.locals.user.id) });
});

notificationsRouter.patch('/student/:paymentId/read', requireStudent, async (req, res) => {
  const paymentId = bookingIdSchema.safeParse(req.params.paymentId);
  if (
    !paymentId.success ||
    !(await markStudentPaymentNotificationRead(res.locals.user.id, paymentId.data))
  )
    throw new HttpError(404, 'notification_not_found', 'Notification not found');
  res.sendStatus(204);
});

notificationsRouter.get('/', requireMentor, async (_req, res) => {
  res.json({ notifications: await listBookingNotifications(res.locals.user.id) });
});

notificationsRouter.patch('/:bookingId/read', requireMentor, async (req, res) => {
  const bookingId = bookingIdSchema.safeParse(req.params.bookingId);
  if (
    !bookingId.success ||
    !(await markBookingNotificationRead(res.locals.user.id, bookingId.data))
  ) {
    throw new HttpError(404, 'notification_not_found', 'Notification not found');
  }
  res.sendStatus(204);
});

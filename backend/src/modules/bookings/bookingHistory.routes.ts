import { Router } from 'express';
import { HttpError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { parseBody } from '../../middleware/validate.js';
import { findRoles } from '../auth/auth.queries.js';
import {
  findBookingHistory,
  findBookingHistoryDetails,
  findMentorSession,
  findMentorSessions,
  saveJoiningDetails,
} from './bookingHistory.queries.js';
import { bookingIdSchema, joiningDetailsSchema } from './bookings.schemas.js';

export const bookingHistoryRouter = Router();
export const mentorSessionsRouter = Router();

bookingHistoryRouter.use(requireAuth, async (_req, res, next) => {
  const { isStudent } = await findRoles(res.locals.user.id);
  if (!isStudent) throw new HttpError(403, 'not_a_student', 'Only students have booking history');
  res.set('Cache-Control', 'no-store');
  next();
});

bookingHistoryRouter.get('/', async (_req, res) => {
  res.json(await findBookingHistory(res.locals.user.id));
});

bookingHistoryRouter.get('/:bookingId', async (req, res) => {
  const bookingId = bookingIdSchema.safeParse(req.params.bookingId);
  if (!bookingId.success) throw new HttpError(404, 'booking_not_found', 'Booking not found');

  const booking = await findBookingHistoryDetails(bookingId.data, res.locals.user.id);
  if (!booking) throw new HttpError(404, 'booking_not_found', 'Booking not found');
  res.json({ booking });
});

mentorSessionsRouter.use(requireAuth, async (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const { isMentor } = await findRoles(res.locals.user.id);
  if (!isMentor) throw new HttpError(403, 'not_a_mentor', 'Only mentors can view mentor sessions');
  next();
});

mentorSessionsRouter.get('/', async (_req, res) => {
  res.json(await findMentorSessions(res.locals.user.id));
});

mentorSessionsRouter.get('/:bookingId', async (req, res) => {
  const bookingId = bookingIdSchema.safeParse(req.params.bookingId);
  if (!bookingId.success) throw new HttpError(404, 'booking_not_found', 'Session not found');

  const session = await findMentorSession(bookingId.data, res.locals.user.id);
  if (!session) throw new HttpError(404, 'booking_not_found', 'Session not found');
  res.json({ session });
});

mentorSessionsRouter.put('/:bookingId/joining-details', async (req, res) => {
  const bookingId = bookingIdSchema.safeParse(req.params.bookingId);
  if (!bookingId.success) throw new HttpError(404, 'booking_not_found', 'Session not found');

  const mentorId = res.locals.user.id;
  const details = parseBody(joiningDetailsSchema, req.body);
  const joiningDetails = await saveJoiningDetails(bookingId.data, mentorId, details);
  if (!joiningDetails) {
    const session = await findMentorSession(bookingId.data, mentorId);
    if (!session) throw new HttpError(404, 'booking_not_found', 'Session not found');
    throw new HttpError(
      409,
      'session_not_eligible',
      'Joining details can only be saved for a confirmed, paid session.',
    );
  }
  res.json({ joining_details: joiningDetails });
});

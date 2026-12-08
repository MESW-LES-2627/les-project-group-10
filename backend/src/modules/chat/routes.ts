import { Router, urlencoded, type Response } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';
import { bookingIdFromChannel, channelForBooking, MESSAGE_EVENT } from './channels.js';
import { findRoles } from '../auth/auth.queries.js';
import { notificationChannel } from '../notifications/channels.js';
import { pusher } from './pusher.js';
import {
  canUseBookingChat,
  getChatAccess,
  insertMessage,
  listConversations,
  listMessages,
} from './queries.js';
import { bookingParamsSchema, pusherAuthSchema, sendMessageSchema } from './schemas.js';

export const chatRouter = Router();

const NO_ACCESS = { error: 'You do not have access to this chat' };

// Same shape as the other modules' errors, so the frontend can read the code.
const CHAT_CLOSED = {
  error: {
    code: 'chat_closed',
    message: 'This session has ended, so you can no longer send messages.',
  },
};

function userIdOf(res: Response): string {
  // requireAuth stores the logged-in user in res.locals.user
  if (!res.locals.user) throw new Error('requireAuth must run before the chat routes');
  return res.locals.user.id;
}

// The Messages inbox: one conversation per paid session of the logged-in user.
chatRouter.get('/chats', requireAuth, async (_req, res) => {
  res.json({ conversations: await listConversations(userIdOf(res)) });
});

// Read the history of a booking chat. Still allowed after the session ended.
chatRouter.get('/bookings/:bookingId/messages', requireAuth, async (req, res) => {
  const params = bookingParamsSchema.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: 'Invalid booking id' });
    return;
  }
  const { bookingId } = params.data;
  const access = await getChatAccess(userIdOf(res), bookingId);
  if (!access) {
    res.status(403).json(NO_ACCESS);
    return;
  }
  res.json({
    messages: await listMessages(bookingId),
    chat: { isOpen: access.isOpen, endsAt: access.endsAt },
  });
});

// Send a message: save it first, then push it live. Only while the session has not ended.
chatRouter.post('/bookings/:bookingId/messages', requireAuth, async (req, res) => {
  const params = bookingParamsSchema.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: 'Invalid booking id' });
    return;
  }
  const { bookingId } = params.data;
  const userId = userIdOf(res);
  const access = await getChatAccess(userId, bookingId);
  if (!access) {
    res.status(403).json(NO_ACCESS);
    return;
  }
  // The server is the real guard: the frontend only reflects this rule.
  if (!access.isOpen) {
    res.status(409).json(CHAT_CLOSED);
    return;
  }

  const parsed = sendMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid message', issues: parsed.error.issues });
    return;
  }
  const { clientMessageId, body, socketId } = parsed.data;

  const result = await insertMessage({ bookingId, senderId: userId, clientMessageId, body });
  if (result.status === 'conflict') {
    res.status(409).json({ error: 'clientMessageId was already used for another booking' });
    return;
  }

  if (result.status === 'created') {
    try {
      // socket_id leaves out the sender's own connection, so that tab doesn't receive it twice.
      await pusher.trigger(
        channelForBooking(bookingId),
        MESSAGE_EVENT,
        result.message,
        socketId ? { socket_id: socketId } : undefined,
      );
    } catch (err) {
      // The message is already saved; the other participant sees it on their next load.
      console.error(
        `[chat] Pusher trigger failed for booking ${bookingId}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  // 201 for a new message, 200 when a retry found the stored one.
  res.status(result.status === 'created' ? 201 : 200).json({ message: result.message });
});

// Pusher asks this route before letting a browser subscribe to a private channel.
chatRouter.post(
  '/pusher/auth',
  urlencoded({ extended: false }), // pusher-js sends form-encoded, not JSON
  requireAuth,
  async (req, res) => {
    const parsed = pusherAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Pusher auth request' });
      return;
    }
    const { socket_id: socketId, channel_name: channelName } = parsed.data;
    const userId = userIdOf(res);
    const roles = await findRoles(userId);
    if (channelName === notificationChannel(userId) && (roles.isMentor || roles.isStudent)) {
      res.json(pusher.authorizeChannel(socketId, channelName));
      return;
    }
    const bookingId = bookingIdFromChannel(channelName);
    if (!bookingId || !(await canUseBookingChat(userIdOf(res), bookingId))) {
      res.status(403).json(NO_ACCESS);
      return;
    }
    res.json(pusher.authorizeChannel(socketId, channelName));
  },
);

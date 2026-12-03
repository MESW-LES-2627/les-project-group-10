import { pool } from '../../db/pool.js';

export interface MessageRow {
  id: string;
  bookingId: string;
  senderId: string;
  clientMessageId: string;
  body: string;
  createdAt: Date;
}

export type InsertMessageResult =
  | { status: 'created'; message: MessageRow }
  | { status: 'duplicate'; message: MessageRow }
  | { status: 'conflict' };

const MESSAGE_COLUMNS = `
  id,
  booking_id        AS "bookingId",
  sender_id         AS "senderId",
  client_message_id AS "clientMessageId",
  body,
  created_at        AS "createdAt"`;

// The session ends `service_duration_minutes` after it starts. The booking keeps its own copy of
// the duration (migration 009), so editing the service later cannot move an old session's end.
const SESSION_END = `b.scheduled_at + b.service_duration_minutes * interval '1 minute'`;

export interface ChatAccess {
  /** When the session ends. Until then the participants can send; afterwards the chat is read-only. */
  endsAt: Date;
  isOpen: boolean;
}

/**
 * The single access rule for chat: the user is the booking's student or mentor, the booking is
 * confirmed (or completed) and its payment succeeded. Returns null without access.
 * The chat is open for sending only while the booking is confirmed and the session has not ended.
 * A booking has no mentor column: its mentor is the owner of the booked service.
 */
export async function getChatAccess(userId: string, bookingId: string): Promise<ChatAccess | null> {
  const { rows } = await pool.query<ChatAccess>(
    `SELECT ${SESSION_END} AS "endsAt",
            (b.status = 'confirmed' AND now() < ${SESSION_END}) AS "isOpen"
       FROM booking b
       JOIN service s ON s.id = b.service_id
      WHERE b.id = $1
        AND $2 IN (b.student_id, s.mentor_id)
        AND b.status IN ('confirmed', 'completed')
        AND EXISTS (
          SELECT 1 FROM payment p WHERE p.booking_id = b.id AND p.status = 'succeeded'
        )`,
    [bookingId, userId],
  );
  return rows[0] ?? null;
}

/** Reading access: the participants of a paid booking, even after the session ended. */
export async function canUseBookingChat(userId: string, bookingId: string): Promise<boolean> {
  return (await getChatAccess(userId, bookingId)) !== null;
}

export interface ConversationRow {
  bookingId: string;
  /** The booked service's name. */
  title: string;
  /** The other participant: the mentor for a student, the student for a mentor. */
  otherName: string;
  scheduledAt: Date;
  endsAt: Date;
  isOpen: boolean;
  lastMessage: { body: string; senderId: string; createdAt: string } | null;
}

/**
 * The chats of a user, one per paid session, newest activity first. A session without messages
 * is listed too, ordered by when it was booked. The user may be the student or the mentor of
 * each session, so the other participant is decided per row.
 */
export async function listConversations(userId: string): Promise<ConversationRow[]> {
  const { rows } = await pool.query<ConversationRow>(
    `SELECT b.id AS "bookingId",
            b.service_title AS title,
            CASE WHEN b.student_id = $1 THEN mentor_user.username
                 ELSE student_user.username END AS "otherName",
            b.scheduled_at AS "scheduledAt",
            ${SESSION_END} AS "endsAt",
            (b.status = 'confirmed' AND now() < ${SESSION_END}) AS "isOpen",
            CASE WHEN last.id IS NULL THEN NULL
                 ELSE json_build_object('body', last.body, 'senderId', last.sender_id,
                                        'createdAt', last.created_at) END AS "lastMessage"
       FROM booking b
       JOIN service s ON s.id = b.service_id
       JOIN "user" mentor_user ON mentor_user.id = s.mentor_id
       JOIN "user" student_user ON student_user.id = b.student_id
       LEFT JOIN LATERAL (
         SELECT id, sender_id, body, created_at
           FROM message
          WHERE booking_id = b.id
          ORDER BY created_at DESC, id DESC
          LIMIT 1
       ) last ON true
      WHERE $1 IN (b.student_id, s.mentor_id)
        AND b.status IN ('confirmed', 'completed')
        AND EXISTS (
          SELECT 1 FROM payment p WHERE p.booking_id = b.id AND p.status = 'succeeded'
        )
      ORDER BY COALESCE(last.created_at, b.created_at) DESC, b.id DESC`,
    [userId],
  );
  return rows;
}

/** All messages of a booking, oldest first. id breaks ties between equal timestamps. */
export async function listMessages(bookingId: string): Promise<MessageRow[]> {
  const { rows } = await pool.query<MessageRow>(
    `SELECT ${MESSAGE_COLUMNS}
       FROM message
      WHERE booking_id = $1
      ORDER BY created_at ASC, id ASC`,
    [bookingId],
  );
  return rows;
}

/**
 * Inserts a message once per (sender, clientMessageId).
 * A retry with the same clientMessageId returns the stored message instead of a copy.
 */
export async function insertMessage(input: {
  bookingId: string;
  senderId: string;
  clientMessageId: string;
  body: string;
}): Promise<InsertMessageResult> {
  const inserted = await pool.query<MessageRow>(
    `INSERT INTO message (booking_id, sender_id, client_message_id, body)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (sender_id, client_message_id) DO NOTHING
     RETURNING ${MESSAGE_COLUMNS}`,
    [input.bookingId, input.senderId, input.clientMessageId, input.body],
  );
  const created = inserted.rows[0];
  if (created) return { status: 'created', message: created };

  const existing = await pool.query<MessageRow>(
    `SELECT ${MESSAGE_COLUMNS}
       FROM message
      WHERE sender_id = $1 AND client_message_id = $2`,
    [input.senderId, input.clientMessageId],
  );
  const message = existing.rows[0];
  // The same id reused for a different booking is a client bug, not a retry.
  if (!message || message.bookingId !== input.bookingId) return { status: 'conflict' };
  return { status: 'duplicate', message };
}

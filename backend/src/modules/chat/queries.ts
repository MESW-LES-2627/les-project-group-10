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

/**
 * The single access rule for chat: the user is the booking's student or mentor,
 * the booking is confirmed, and its payment succeeded.
 * A booking has no mentor column: its mentor is the owner of the booked service.
 */
export async function canUseBookingChat(userId: string, bookingId: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `SELECT 1
       FROM booking b
       JOIN service s ON s.id = b.service_id
      WHERE b.id = $1
        AND $2 IN (b.student_id, s.mentor_id)
        AND b.status = 'confirmed'
        AND EXISTS (
          SELECT 1 FROM payment p WHERE p.booking_id = b.id AND p.status = 'succeeded'
        )`,
    [bookingId, userId],
  );
  return rowCount === 1;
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

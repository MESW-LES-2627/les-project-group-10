import type { PoolClient } from 'pg';
import { pool } from '../../db/pool.js';

export async function insertBookingNotification(client: PoolClient, bookingId: string) {
  const { rows } = await client.query<{ mentor_id: string }>(
    `INSERT INTO booking_notification (booking_id, mentor_id)
     SELECT b.id, s.mentor_id FROM booking b JOIN service s ON s.id = b.service_id
     WHERE b.id = $1
     ON CONFLICT (booking_id) DO NOTHING
     RETURNING mentor_id`,
    [bookingId],
  );
  return rows[0]?.mentor_id;
}

export async function listBookingNotifications(mentorId: string) {
  const { rows } = await pool.query(
    `SELECT n.booking_id, n.created_at, n.read_at, b.service_title, b.scheduled_at,
            u.username AS student_name
     FROM booking_notification n
     JOIN booking b ON b.id = n.booking_id
     JOIN "user" u ON u.id = b.student_id
     WHERE n.mentor_id = $1
     ORDER BY n.created_at DESC, n.booking_id DESC`,
    [mentorId],
  );
  return rows;
}

export async function markBookingNotificationRead(mentorId: string, bookingId: string) {
  const { rowCount } = await pool.query(
    `UPDATE booking_notification SET read_at = COALESCE(read_at, now())
     WHERE mentor_id = $1 AND booking_id = $2`,
    [mentorId, bookingId],
  );
  return rowCount === 1;
}

export async function insertStudentPaymentNotification(
  client: PoolClient,
  paymentId: string,
  outcome: 'succeeded' | 'failed' | 'expired',
) {
  const { rows } = await client.query<{ student_id: string }>(
    `INSERT INTO student_payment_notification (payment_id, student_id, outcome)
     SELECT p.id, b.student_id, $2 FROM payment p JOIN booking b ON b.id = p.booking_id
     WHERE p.id = $1
     ON CONFLICT (payment_id) DO NOTHING
     RETURNING student_id`,
    [paymentId, outcome],
  );
  return rows[0]?.student_id;
}

export async function listStudentPaymentNotifications(studentId: string) {
  const { rows } = await pool.query(
    `SELECT n.payment_id, n.outcome, n.created_at, n.read_at, b.id AS booking_id,
            b.service_title, b.scheduled_at
     FROM student_payment_notification n
     JOIN payment p ON p.id = n.payment_id
     JOIN booking b ON b.id = p.booking_id
     WHERE n.student_id = $1
     ORDER BY n.created_at DESC, n.payment_id DESC`,
    [studentId],
  );
  return rows;
}

export async function markStudentPaymentNotificationRead(studentId: string, paymentId: string) {
  const { rowCount } = await pool.query(
    `UPDATE student_payment_notification SET read_at = COALESCE(read_at, now())
     WHERE student_id = $1 AND payment_id = $2`,
    [studentId, paymentId],
  );
  return rowCount === 1;
}

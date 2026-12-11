import type { PoolClient } from 'pg';
import { pool } from '../../db/pool.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { quoteMany } from '../pricing/pricing.queries.js';
import { findMentorReviews } from '../reviews/reviews.queries.js';
import type { MentorOnboardingInput, MentorProfileInput } from './mentors.schemas.js';

// Saves the whole onboarding for one mentor. Call it inside a transaction: if anything
// throws, the transaction rolls back and nothing is saved.
export async function completeOnboarding(
  client: PoolClient,
  userId: string,
  input: MentorOnboardingInput,
): Promise<void> {
  // FOR UPDATE locks the mentor row, so two simultaneous submissions run one after the
  // other and the second one sees onboarding_finished = true.
  const { rows } = await client.query<{ onboarding_finished: boolean }>(
    'SELECT onboarding_finished FROM mentor WHERE user_id = $1 FOR UPDATE',
    [userId],
  );
  if (rows.length === 0) {
    throw new HttpError(403, 'not_a_mentor', 'Only mentors can complete mentor onboarding');
  }
  if (rows[0].onboarding_finished) {
    throw new HttpError(409, 'onboarding_finished', 'Your mentor profile is already set up');
  }

  await client.query('UPDATE "user" SET username = $2 WHERE id = $1', [userId, input.username]);

  await client.query(
    `UPDATE mentor
        SET headline = $2, bio = $3, location = $4, languages = $5, skills = $6,
            linkedin_url = $7, onboarding_finished = true
      WHERE user_id = $1`,
    [
      userId,
      input.headline,
      input.bio,
      input.location,
      input.languages,
      input.skills,
      input.linkedinUrl || null,
    ],
  );

  // subjects arrive as category names; every name must match a category
  const subjects = [...new Set(input.subjects)];
  const linked = await client.query(
    `INSERT INTO mentor_category (mentor_id, category_id)
     SELECT $1, id FROM category WHERE name = ANY($2::text[])`,
    [userId, subjects],
  );
  if ((linked.rowCount ?? 0) !== subjects.length) {
    throw new HttpError(400, 'validation_error', 'Invalid input', {
      subjects: 'One of the chosen subjects does not exist',
    });
  }

  for (const service of input.services) {
    await client.query(
      `INSERT INTO service (mentor_id, title, description, price_cents, duration_minutes)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, service.title, service.description, service.priceCents, service.durationMinutes],
    );
  }
}

type MentorRow = {
  id: string;
  username: string;
  headline: string | null;
  bio: string;
  subjects: string[];
  location: string | null;
  languages: string[];
  linkedin_url: string | null;
  skills: string[];
};

type ServiceRow = {
  id: string;
  title: string;
  description: string;
  price_cents: number;
  duration_minutes: number;
};

type PostRow = {
  id: string;
  title: string;
  body: string;
  published_at: Date;
  updated_at: Date;
};

// A mentor's public profile. Only finished, active mentors are visible, so a mentor who is
// banned, deleted or still in onboarding looks the same as an id that does not exist.
export async function findPublicMentor(id: string) {
  const { rows } = await pool.query<MentorRow>(
    `SELECT m.user_id AS id, u.username, m.headline, m.bio, m.location,
            m.languages, m.linkedin_url, m.skills,
            ARRAY(SELECT c.name FROM mentor_category mc
                  JOIN category c ON c.id = mc.category_id
                  WHERE mc.mentor_id = m.user_id ORDER BY c.name) AS subjects
       FROM mentor m
       JOIN "user" u ON u.id = m.user_id
      WHERE m.user_id = $1 AND m.onboarding_finished AND NOT u.is_banned AND NOT u.is_deleted`,
    [id],
  );
  const mentor = rows[0];
  if (!mentor) return undefined;

  const services = await pool.query<ServiceRow>(
    `SELECT id, title, description, price_cents, duration_minutes
       FROM service
      WHERE mentor_id = $1 AND is_active
      ORDER BY price_cents, title`,
    [id],
  );
  // The pricing module works out each fee, so the booking panel shows what checkout will charge.
  const quotes = await quoteMany(services.rows.map((row) => row.price_cents));

  const availability = await pool.query<{ date: string; time: string; service_id: string }>(
    `SELECT to_char(starts_at AT TIME ZONE 'Europe/Lisbon', 'YYYY-MM-DD') AS date,
            to_char(starts_at AT TIME ZONE 'Europe/Lisbon', 'HH24:MI') AS time,
            slot.service_id
       FROM mentor_availability_slot slot
      WHERE slot.mentor_id = $1 AND slot.starts_at > now()
        AND NOT EXISTS (
          SELECT 1
            FROM booking b
            JOIN service s ON s.id = b.service_id
           WHERE s.mentor_id = slot.mentor_id
             AND b.scheduled_at = slot.starts_at
             AND b.status <> 'cancelled'
             AND NOT (
               b.status = 'pending_payment' AND EXISTS (
                 SELECT 1 FROM payment p WHERE p.booking_id = b.id
                   AND p.status = 'pending' AND p.reservation_expires_at <= now()
               )
             )
        )
      ORDER BY slot.starts_at`,
    [id],
  );
  const slotsByServiceAndDate = new Map<string, Map<string, string[]>>();
  for (const slot of availability.rows) {
    const byDate = slotsByServiceAndDate.get(slot.service_id) ?? new Map<string, string[]>();
    const times = byDate.get(slot.date) ?? [];
    times.push(slot.time);
    byDate.set(slot.date, times);
    slotsByServiceAndDate.set(slot.service_id, byDate);
  }

  const posts = await pool.query<PostRow>(
    `SELECT id, title, body, published_at, updated_at
       FROM mentor_post
      WHERE mentor_id = $1
      ORDER BY published_at DESC, id DESC`,
    [id],
  );
  const { rating, averageRating, reviewCount, reviews } = await findMentorReviews(id);

  return {
    id: mentor.id,
    username: mentor.username,
    headline: mentor.headline ?? '',
    bio: mentor.bio,
    location: mentor.location ?? '',
    languages: mentor.languages,
    linkedinUrl: mentor.linkedin_url ?? '',
    skills: mentor.skills,
    subjects: mentor.subjects,
    services: services.rows.map((row, index) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      priceCents: row.price_cents,
      quote: quotes[index],
      durationMinutes: row.duration_minutes,
      availability: [...(slotsByServiceAndDate.get(row.id) ?? [])].map(([date, times]) => ({
        date,
        times,
      })),
    })),
    posts: posts.rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      publishedAt: row.published_at,
      updatedAt: row.updated_at,
    })),
    rating,
    averageRating,
    reviewCount,
    reviews,
  };
}

export async function findPublicMentors() {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT m.user_id AS id
       FROM mentor m
       JOIN "user" u ON u.id = m.user_id
      WHERE m.onboarding_finished AND NOT u.is_banned AND NOT u.is_deleted
      ORDER BY u.username`,
  );
  const mentors = await Promise.all(rows.map(({ id }) => findPublicMentor(id)));
  return mentors.filter((mentor) => mentor !== undefined);
}

async function findEditableProfile(client: PoolClient, userId: string) {
  const { rows } = await client.query<MentorProfileInput & { onboardingFinished: boolean }>(
    `SELECT headline, bio, skills,
            onboarding_finished AS "onboardingFinished",
            ARRAY(SELECT c.name FROM mentor_category mc
                  JOIN category c ON c.id = mc.category_id
                  WHERE mc.mentor_id = m.user_id ORDER BY c.name) AS subjects
       FROM mentor m WHERE user_id = $1`,
    [userId],
  );
  const row = rows[0];
  if (!row) throw new HttpError(403, 'not_a_mentor', 'Only mentors can edit a mentor profile');
  const { onboardingFinished, ...profile } = row;
  if (!onboardingFinished) {
    throw new HttpError(409, 'onboarding_required', 'Complete mentor onboarding first');
  }
  return profile;
}

export async function findProfileEditor(client: PoolClient, userId: string) {
  const profile = await findEditableProfile(client, userId);
  const { rows } = await client.query<{ name: string }>('SELECT name FROM category ORDER BY name');
  return { profile, subjectOptions: rows.map((row) => row.name) };
}

export async function updateMentorProfile(
  client: PoolClient,
  userId: string,
  input: MentorProfileInput,
) {
  // Serialize complete replacements so scalar fields and subject links stay together.
  await client.query('SELECT user_id FROM mentor WHERE user_id = $1 FOR UPDATE', [userId]);
  await findEditableProfile(client, userId);
  const categories = await client.query<{ id: string }>(
    'SELECT id FROM category WHERE name = ANY($1::text[])',
    [input.subjects],
  );
  if (categories.rows.length !== input.subjects.length) {
    throw new HttpError(400, 'validation_error', 'Invalid input', {
      subjects: 'One of the chosen subjects does not exist',
    });
  }
  await client.query(
    `UPDATE mentor SET headline = $2, bio = $3, skills = $4
      WHERE user_id = $1`,
    [userId, input.headline, input.bio, input.skills],
  );
  await client.query('DELETE FROM mentor_category WHERE mentor_id = $1', [userId]);
  await client.query(
    `INSERT INTO mentor_category (mentor_id, category_id)
     SELECT $1, unnest($2::uuid[])`,
    [userId, categories.rows.map((row) => row.id)],
  );
  return findEditableProfile(client, userId);
}

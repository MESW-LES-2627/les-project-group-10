import { pool } from '../../db/pool.js';
import type { MentorSearchInput } from './mentors.search.schemas.js';

// The discovery read model: what a search result card needs, and nothing more. The public
// profile (findPublicMentor) stays a separate read path used only by the profile page.
export interface MentorSearchResult {
  id: string;
  name: string;
  headline: string;
  subjects: string[];
  skills: string[];
  languages: string[];
  /** The cheapest active service, in cents; null when the mentor has no active service. */
  startingPriceCents: number | null;
}

export interface MentorSearchPage {
  results: MentorSearchResult[];
  /** How many mentors match in total, across all pages. */
  total: number;
  page: number;
}

export interface MentorSearchOptions {
  subjects: { name: string; count: number }[];
  languages: { name: string; count: number }[];
  /** The range of starting prices that exist, in cents; null while no mentor has a price. */
  priceRangeCents: { min: number; max: number } | null;
}

// These are fixed strings, never built from request input.
const ORDER_BY = {
  // Name matches first, then skill or subject matches, then service matches. Without search
  // words every mentor scores 0, so the order falls back to the name.
  relevance: 'score DESC, lower(name), id',
  // Cheapest first; mentors without an active service go last.
  price: 'starting_price_cents ASC NULLS LAST, lower(name), id',
} as const;

// Only finished, active mentors are discoverable (same rule as the public profile).
const VISIBLE_MENTOR = `m.onboarding_finished AND NOT u.is_banned AND NOT u.is_deleted`;

// Each search word becomes a LIKE pattern. % and _ in the text must lose their special
// meaning, and the pattern is lower-cased and unaccented in SQL like the fields it meets.
function toLikePatterns(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  return [...new Set(words.map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`))];
}

type SearchRow = {
  total: number;
  id: string | null;
  name: string;
  headline: string;
  subjects: string[];
  skills: string[];
  languages: string[];
  starting_price_cents: number | null;
};

// One query filters, sorts and paginates every matching mentor. A mentor matches when every
// search word appears in the name, a skill, a subject, or the title or description of an
// active service, ignoring accents and letter case.
export async function searchMentors(input: MentorSearchInput): Promise<MentorSearchPage> {
  const offset = (input.page - 1) * input.pageSize;
  const { rows } = await pool.query<SearchRow>(
    `WITH candidate AS (
       SELECT m.user_id AS id, u.username AS name, COALESCE(m.headline, '') AS headline,
              m.languages, m.skills,
              ARRAY(SELECT c.name FROM mentor_category mc
                    JOIN category c ON c.id = mc.category_id
                    WHERE mc.mentor_id = m.user_id ORDER BY c.name) AS subjects,
              (SELECT min(s.price_cents) FROM service s
                WHERE s.mentor_id = m.user_id AND s.is_active) AS starting_price_cents
         FROM mentor m
         JOIN "user" u ON u.id = m.user_id
        WHERE ${VISIBLE_MENTOR}
     ),
     matching AS (
       SELECT c.*,
              (SELECT COALESCE(sum(
                        CASE
                          WHEN lower(unaccent(c.name)) LIKE lower(unaccent(w.pattern)) THEN 3
                          WHEN EXISTS (
                            SELECT 1 FROM unnest(c.skills || c.subjects) AS tag
                             WHERE lower(unaccent(tag)) LIKE lower(unaccent(w.pattern))
                          ) THEN 2
                          ELSE 1
                        END), 0)
                 FROM unnest($1::text[]) AS w(pattern)) AS score
         FROM candidate c
        WHERE (cardinality($2::text[]) = 0 OR c.subjects && $2::text[])
          AND (cardinality($3::text[]) = 0 OR c.languages && $3::text[])
          AND ($4::int IS NULL OR c.starting_price_cents >= $4::int)
          AND ($5::int IS NULL OR c.starting_price_cents <= $5::int)
          AND NOT EXISTS (
            SELECT 1 FROM unnest($1::text[]) AS w(pattern)
             WHERE NOT EXISTS (
               SELECT 1
                 FROM (SELECT c.name AS value
                       UNION ALL SELECT tag FROM unnest(c.skills) AS tag
                       UNION ALL SELECT tag FROM unnest(c.subjects) AS tag
                       UNION ALL SELECT s.title FROM service s
                                  WHERE s.mentor_id = c.id AND s.is_active
                       UNION ALL SELECT s.description FROM service s
                                  WHERE s.mentor_id = c.id AND s.is_active) AS field
                WHERE lower(unaccent(field.value)) LIKE lower(unaccent(w.pattern))
             )
          )
     ),
     ranked AS (
       SELECT matching.*, row_number() OVER (ORDER BY ${ORDER_BY[input.sort]}) AS position
         FROM matching
     )
     SELECT counted.total, page.*
       FROM (SELECT count(*)::int AS total FROM matching) AS counted
       LEFT JOIN (SELECT * FROM ranked WHERE position > $6::int AND position <= $7::int) AS page
              ON true
      ORDER BY page.position`,
    [
      toLikePatterns(input.q),
      input.subjects,
      input.languages,
      input.priceMin ?? null,
      input.priceMax ?? null,
      offset,
      offset + input.pageSize,
    ],
  );

  return {
    // An empty page still returns the total row, with no mentor in it.
    results: rows
      .filter((row) => row.id !== null)
      .map((row) => ({
        id: row.id as string,
        name: row.name,
        headline: row.headline,
        subjects: row.subjects,
        skills: row.skills,
        languages: row.languages,
        startingPriceCents: row.starting_price_cents,
      })),
    total: rows[0]?.total ?? 0,
    page: input.page,
  };
}

type OptionsRow = {
  subjects: { name: string; count: number }[];
  languages: { name: string; count: number }[];
  min_price: number | null;
  max_price: number | null;
};

// What the filter panel can offer, read from the stored mentors: only subjects and languages
// that at least one discoverable mentor has, and the range their starting prices span.
export async function findMentorSearchOptions(): Promise<MentorSearchOptions> {
  const { rows } = await pool.query<OptionsRow>(
    `WITH visible AS (
       SELECT m.user_id AS id, m.languages,
              (SELECT min(s.price_cents) FROM service s
                WHERE s.mentor_id = m.user_id AND s.is_active) AS starting_price_cents
         FROM mentor m
         JOIN "user" u ON u.id = m.user_id
        WHERE ${VISIBLE_MENTOR}
     )
     SELECT
       (SELECT COALESCE(json_agg(json_build_object('name', t.name, 'count', t.count)), '[]'::json)
          FROM (SELECT c.name, count(*)::int AS count
                  FROM visible v
                  JOIN mentor_category mc ON mc.mentor_id = v.id
                  JOIN category c ON c.id = mc.category_id
                 GROUP BY c.name) AS t) AS subjects,
       (SELECT COALESCE(json_agg(json_build_object('name', t.name, 'count', t.count)), '[]'::json)
          FROM (SELECT language AS name, count(DISTINCT v.id)::int AS count
                  FROM visible v
                 CROSS JOIN LATERAL unnest(v.languages) AS language
                 GROUP BY language) AS t) AS languages,
       (SELECT min(starting_price_cents) FROM visible) AS min_price,
       (SELECT max(starting_price_cents) FROM visible) AS max_price`,
  );
  const row = rows[0];
  // Sorted here, not in SQL: ORDER BY follows the database's locale, which differs across environments.
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en');
  return {
    subjects: [...row.subjects].sort(byName),
    languages: [...row.languages].sort(byName),
    priceRangeCents:
      row.min_price === null || row.max_price === null
        ? null
        : { min: row.min_price, max: row.max_price },
  };
}

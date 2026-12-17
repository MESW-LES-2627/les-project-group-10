import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

// Every fixture carries this tag (a skill, and also in Inês's name), so a search can be
// limited to the fixtures even when the database holds other mentors.
const tag = `tag${randomUUID().replaceAll('-', '').slice(0, 10)}`;
const subjectMath = `Mathematics ${tag}`;
const subjectDb = `Databases ${tag}`;
const portuguese = `Portuguese ${tag}`;
const english = `English ${tag}`;
const french = `French ${tag}`;
const hiddenLanguage = `Hidden ${tag}`;
const hiddenSubject = `Hidden subject ${tag}`;

interface Fixture {
  key: string;
  name: string;
  headline?: string;
  subjects: string[];
  skills: string[];
  languages: string[];
  hidden?: 'banned' | 'deleted' | 'incomplete';
  services: { title: string; description: string; priceCents: number; active?: boolean }[];
}

const fixtures: Fixture[] = [
  {
    key: 'ana',
    name: 'Ana',
    headline: 'Zebra wrangler',
    subjects: [subjectMath],
    skills: ['Álgebra', tag],
    languages: [portuguese, english],
    services: [
      { title: 'Cálculo diferencial', description: 'Derivadas e integrais', priceCents: 2500 },
      { title: 'Revisão de exame', description: 'Exercícios resolvidos', priceCents: 1500 },
    ],
  },
  {
    key: 'bruno',
    name: 'Bruno',
    subjects: [subjectDb],
    skills: ['SQL', tag],
    languages: [english],
    services: [
      { title: 'Query tuning', description: 'Indexes and plans', priceCents: 800 },
      { title: 'Cheapo hour', description: 'Hidden bargain', priceCents: 50, active: false },
    ],
  },
  {
    key: 'carla',
    name: 'Carla',
    subjects: [subjectMath, subjectDb],
    skills: [tag],
    languages: [french],
    services: [{ title: 'Thesis help', description: 'Cálculo of variations', priceCents: 9000 }],
  },
  {
    key: 'ines',
    name: `Inês ${tag}`,
    subjects: [subjectDb],
    skills: [tag],
    languages: [portuguese],
    // No active service: she has no starting price.
    services: [{ title: 'Paused', description: 'Not offered now', priceCents: 700, active: false }],
  },
  {
    key: 'banned',
    name: 'Banned mentor',
    subjects: [hiddenSubject],
    skills: [tag],
    languages: [hiddenLanguage],
    hidden: 'banned',
    services: [{ title: 'Hidden', description: 'Hidden', priceCents: 100 }],
  },
  {
    key: 'deleted',
    name: 'Deleted mentor',
    subjects: [hiddenSubject],
    skills: [tag],
    languages: [hiddenLanguage],
    hidden: 'deleted',
    services: [{ title: 'Hidden', description: 'Hidden', priceCents: 100 }],
  },
  {
    key: 'incomplete',
    name: 'Incomplete mentor',
    subjects: [hiddenSubject],
    skills: [tag],
    languages: [hiddenLanguage],
    hidden: 'incomplete',
    services: [{ title: 'Hidden', description: 'Hidden', priceCents: 100 }],
  },
];

const ids = new Map<string, string>(fixtures.map((fixture) => [fixture.key, randomUUID()]));
const id = (key: string) => ids.get(key) as string;
const allSubjects = [subjectMath, subjectDb];
let server: Server;
let origin: string;

interface Card {
  id: string;
  name: string;
  headline: string;
  subjects: string[];
  skills: string[];
  languages: string[];
  startingPriceCents: number | null;
}
interface SearchBody {
  results: Card[];
  total: number;
  page: number;
}

async function search(params: Record<string, string | string[]>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  const response = await fetch(`${origin}/api/mentors?${query}`);
  return { response, body: (await response.json()) as SearchBody };
}

// Keys of the fixture mentors in the result, in order.
async function keysFor(params: Record<string, string | string[]>) {
  const { response, body } = await search(params);
  expect(response.status).toBe(200);
  const keyById = new Map([...ids].map(([key, value]) => [value, key]));
  return body.results.map((card) => keyById.get(card.id) ?? `other:${card.name}`);
}

// Searches only the fixtures: the tag is a skill of every one of them.
const inTag = (extra: string) => ({ q: `${extra} ${tag}` });
// Limits to the four visible fixtures by their subjects, whatever else is in the database.
const allVisible = { subjects: allSubjects };

beforeAll(async () => {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/db/migrate.ts'], { env: process.env });
  for (const name of [subjectMath, subjectDb, hiddenSubject]) {
    await pool.query('INSERT INTO category (name, slug) VALUES ($1, $2)', [name, randomUUID()]);
  }
  for (const fixture of fixtures) {
    const userId = id(fixture.key);
    await pool.query(
      `INSERT INTO "user" (id, username, email, password_hash, is_deleted)
       VALUES ($1, $2, $3, 'x', $4)`,
      [userId, fixture.name, `${userId}@example.com`, fixture.hidden === 'deleted'],
    );
    // A ban row sets "user".is_banned through the trigger from migration 018.
    if (fixture.hidden === 'banned')
      await pool.query("INSERT INTO ban (user_id, reason) VALUES ($1, 'Test ban')", [userId]);
    await pool.query(
      `INSERT INTO mentor (user_id, headline, bio, skills, languages, onboarding_finished)
       VALUES ($1, $2, 'Bio', $3::text[], $4::text[], $5)`,
      [
        userId,
        fixture.headline ?? 'Tutor',
        fixture.skills,
        fixture.languages,
        fixture.hidden !== 'incomplete',
      ],
    );
    await pool.query(
      `INSERT INTO mentor_category (mentor_id, category_id)
       SELECT $1, id FROM category WHERE name = ANY($2::text[])`,
      [userId, fixture.subjects],
    );
    for (const service of fixture.services) {
      await pool.query(
        `INSERT INTO service (mentor_id, title, description, price_cents, duration_minutes, is_active)
         VALUES ($1, $2, $3, $4, 60, $5)`,
        [userId, service.title, service.description, service.priceCents, service.active ?? true],
      );
    }
  }
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP test address');
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::uuid[])', [[...ids.values()]]);
  await pool.query('DELETE FROM category WHERE name = ANY($1::text[])', [
    [subjectMath, subjectDb, hiddenSubject],
  ]);
  await pool.end();
});

describe('GET /api/mentors: result cards', () => {
  it('is public and returns small cards with the total and the page', async () => {
    const { response, body } = await search({ ...allVisible });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(body).sort()).toEqual(['page', 'results', 'total']);
    expect(body.total).toBe(4);
    expect(body.page).toBe(1);

    const ana = body.results.find((card) => card.id === id('ana'));
    expect(ana).toEqual({
      id: id('ana'),
      name: 'Ana',
      headline: 'Zebra wrangler',
      subjects: [subjectMath],
      skills: ['Álgebra', tag],
      languages: [portuguese, english],
      startingPriceCents: 1500,
    });
  });

  it('computes the starting price from active services only, or null without any', async () => {
    const { body } = await search({ ...allVisible });
    const price = (key: string) =>
      body.results.find((card) => card.id === id(key))?.startingPriceCents;
    expect(price('ana')).toBe(1500);
    expect(price('bruno')).toBe(800); // the cheaper inactive service is ignored
    expect(price('carla')).toBe(9000);
    expect(price('ines')).toBeNull();
  });

  it('never shows banned, deleted or unfinished mentors', async () => {
    const { body } = await search({ q: tag });
    expect(body.results.map((card) => card.name)).not.toContain('Banned mentor');
    expect(body.results.map((card) => card.name)).not.toContain('Deleted mentor');
    expect(body.results.map((card) => card.name)).not.toContain('Incomplete mentor');
    expect(body.total).toBe(4);
  });
});

describe('GET /api/mentors: text search', () => {
  it('ignores accents and letter case in both the text and the data', async () => {
    expect(await keysFor(inTag('calculo'))).toEqual(['ana', 'carla']);
    expect(await keysFor(inTag('CÁLCULO'))).toEqual(['ana', 'carla']);
    expect(await keysFor(inTag('algebra'))).toEqual(['ana']);
    expect(await keysFor(inTag('ines'))).toEqual(['ines']);
    expect(await keysFor(inTag('ANA'))).toEqual(['ana']);
    expect(await keysFor(inTag('INÊS'))).toEqual(['ines']);
  });

  it.each([
    ['the name', 'bruno', ['bruno']],
    ['a skill', 'sql', ['bruno']],
    // Inês first: the tag is in her name, so she is the most relevant.
    ['a subject', 'databases', ['ines', 'bruno', 'carla']],
    ['a service title', 'tuning', ['bruno']],
    ['a service description', 'derivadas', ['ana']],
    ['part of a word', 'diferen', ['ana']],
  ])('matches %s', async (_field, word, expected) => {
    expect(await keysFor(inTag(word))).toEqual(expected);
  });

  it('requires every word to match, each one in any searchable field', async () => {
    expect(await keysFor({ q: `ana derivadas ${tag}` })).toEqual(['ana']);
    expect(await keysFor({ q: `sql databases ${tag}` })).toEqual(['bruno']);
    // "algebra" belongs to Ana and "sql" to Bruno: no one has both.
    expect(await keysFor({ q: `algebra sql ${tag}` })).toEqual([]);
  });

  it('does not search the headline, inactive services or hidden mentors', async () => {
    expect(await keysFor(inTag('zebra'))).toEqual([]);
    expect(await keysFor(inTag('cheapo'))).toEqual([]);
    expect(await keysFor(inTag('bargain'))).toEqual([]);
    expect(await keysFor(inTag('hidden'))).toEqual([]);
  });

  it('treats % and _ as plain characters, and extra spaces as one separator', async () => {
    expect(await keysFor(inTag('%'))).toEqual([]);
    expect(await keysFor(inTag('_'))).toEqual([]);
    expect(await keysFor({ q: `   bruno   ${tag}  ` })).toEqual(['bruno']);
  });

  it('returns every mentor for an empty search', async () => {
    expect(await keysFor({ q: '   ', ...allVisible })).toEqual(['ana', 'bruno', 'carla', 'ines']);
  });
});

describe('GET /api/mentors: filters', () => {
  it('filters by subject, matching mentors who teach any of the chosen ones', async () => {
    expect(await keysFor({ subjects: subjectMath })).toEqual(['ana', 'carla']);
    expect(await keysFor({ subjects: subjectDb })).toEqual(['bruno', 'carla', 'ines']);
    expect(await keysFor({ subjects: [subjectMath, subjectDb] })).toEqual([
      'ana',
      'bruno',
      'carla',
      'ines',
    ]);
  });

  it('filters by language names, matching mentors who speak any of the chosen ones', async () => {
    expect(await keysFor({ ...allVisible, languages: english })).toEqual(['ana', 'bruno']);
    expect(await keysFor({ ...allVisible, languages: [portuguese, french] })).toEqual([
      'ana',
      'carla',
      'ines',
    ]);
    expect(await keysFor({ ...allVisible, languages: 'Klingon' })).toEqual([]);
  });

  it('filters by the starting price, both limits included', async () => {
    expect(await keysFor({ ...allVisible, priceMin: '1000', priceMax: '2000' })).toEqual(['ana']);
    expect(await keysFor({ ...allVisible, priceMax: '800' })).toEqual(['bruno']);
    expect(await keysFor({ ...allVisible, priceMin: '1500' })).toEqual(['ana', 'carla']);
    expect(await keysFor({ ...allVisible, priceMin: '9001' })).toEqual([]);
  });

  it('does not hide any mentor for price when no price is chosen', async () => {
    // Includes one at €8 and one at €90, outside the old €10–€50 default, and one without price.
    expect(await keysFor({ ...allVisible })).toEqual(['ana', 'bruno', 'carla', 'ines']);
  });

  it('combines the search with every filter', async () => {
    expect(
      await keysFor({
        q: `databases ${tag}`,
        subjects: subjectDb,
        languages: english,
        priceMax: '1000',
      }),
    ).toEqual(['bruno']);
    expect(
      await keysFor({ q: `calculo ${tag}`, subjects: subjectMath, languages: french }),
    ).toEqual(['carla']);
  });
});

describe('GET /api/mentors: sorting and pagination', () => {
  it('sorts by relevance: name matches first, then skill matches, each by name', async () => {
    // Only Inês has the tag in her name, so she comes first although her name sorts last.
    expect(await keysFor({ q: tag })).toEqual(['ines', 'ana', 'bruno', 'carla']);
    expect(await keysFor({ q: tag, sort: 'relevance' })).toEqual(['ines', 'ana', 'bruno', 'carla']);
  });

  it('sorts by name when there are no search words', async () => {
    expect(await keysFor({ ...allVisible })).toEqual(['ana', 'bruno', 'carla', 'ines']);
  });

  it('sorts by price, cheapest first, with mentors without a price last', async () => {
    expect(await keysFor({ ...allVisible, sort: 'price' })).toEqual([
      'bruno',
      'ana',
      'carla',
      'ines',
    ]);
  });

  it('pages across all matching mentors and keeps the total', async () => {
    const first = await search({ ...allVisible, pageSize: '2', page: '1' });
    const second = await search({ ...allVisible, pageSize: '2', page: '2' });
    expect(first.body.results.map((card) => card.id)).toEqual([id('ana'), id('bruno')]);
    expect(second.body.results.map((card) => card.id)).toEqual([id('carla'), id('ines')]);
    expect([first.body.total, second.body.total]).toEqual([4, 4]);
    expect([first.body.page, second.body.page]).toEqual([1, 2]);
  });

  it('sorts across pages, not inside each page', async () => {
    const first = await search({ ...allVisible, sort: 'price', pageSize: '3', page: '1' });
    const second = await search({ ...allVisible, sort: 'price', pageSize: '3', page: '2' });
    expect(first.body.results.map((card) => card.id)).toEqual([
      id('bruno'),
      id('ana'),
      id('carla'),
    ]);
    expect(second.body.results.map((card) => card.id)).toEqual([id('ines')]);
  });

  it('returns no cards but the real total for a page past the end', async () => {
    const { response, body } = await search({ ...allVisible, pageSize: '2', page: '9' });
    expect(response.status).toBe(200);
    expect(body).toEqual({ results: [], total: 4, page: 9 });
  });

  it('returns a total of 0 when nothing matches', async () => {
    const { body } = await search({ q: `nothing-like-this ${tag}` });
    expect(body).toEqual({ results: [], total: 0, page: 1 });
  });
});

describe('GET /api/mentors: invalid parameters', () => {
  it.each([
    ['a negative price', { priceMin: '-5' }, 'priceMin'],
    ['a price with decimals', { priceMax: '10.5' }, 'priceMax'],
    ['page 0', { page: '0' }, 'page'],
    ['a page that is not a number', { page: 'abc' }, 'page'],
    ['a page size of 0', { pageSize: '0' }, 'pageSize'],
    ['a page size that is too large', { pageSize: '1000' }, 'pageSize'],
    ['an unknown sort', { sort: 'rating' }, 'sort'],
    ['a minimum price above the maximum', { priceMin: '900', priceMax: '100' }, 'priceMin'],
    ['search text that is too long', { q: 'a'.repeat(101) }, 'q'],
  ])('answers 400 validation_error for %s', async (_name, params, field) => {
    const response = await fetch(`${origin}/api/mentors?${new URLSearchParams(params)}`);
    expect(response.status).toBe(400);
    const { error } = (await response.json()) as {
      error: { code: string; fields: Record<string, string> };
    };
    expect(error.code).toBe('validation_error');
    expect(Object.keys(error.fields)).toContain(field);
  });
});

describe('GET /api/mentors/search/options', () => {
  it('lists the stored subjects and languages with their counts, and the price range', async () => {
    const response = await fetch(`${origin}/api/mentors/search/options`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      subjects: { name: string; count: number }[];
      languages: { name: string; count: number }[];
      priceRangeCents: { min: number; max: number } | null;
    };

    expect(body.subjects).toContainEqual({ name: subjectMath, count: 2 });
    expect(body.subjects).toContainEqual({ name: subjectDb, count: 3 });
    expect(body.languages).toContainEqual({ name: english, count: 2 });
    expect(body.languages).toContainEqual({ name: portuguese, count: 2 });
    expect(body.languages).toContainEqual({ name: french, count: 1 });

    // Only discoverable mentors count.
    expect(body.subjects.map((subject) => subject.name)).not.toContain(hiddenSubject);
    expect(body.languages.map((language) => language.name)).not.toContain(hiddenLanguage);

    // The range spans the real starting prices: at most €8 and at least €90 with the fixtures.
    expect(body.priceRangeCents).not.toBeNull();
    expect(body.priceRangeCents!.min).toBeLessThanOrEqual(800);
    expect(body.priceRangeCents!.max).toBeGreaterThanOrEqual(9000);
  });

  it('is not mistaken for a mentor id', async () => {
    const response = await fetch(`${origin}/api/mentors/search/options`);
    expect(response.status).not.toBe(404);
  });

  it('keeps the single profile endpoint working', async () => {
    const response = await fetch(`${origin}/api/mentors/${id('ana')}`);
    expect(response.status).toBe(200);
    const { mentor } = (await response.json()) as { mentor: { services: unknown[] } };
    expect(mentor.services).toHaveLength(2);
  });
});

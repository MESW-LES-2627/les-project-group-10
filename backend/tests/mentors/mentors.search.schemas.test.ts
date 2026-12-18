import { describe, expect, it } from 'vitest';
import { mentorSearchSchema } from '../../src/modules/mentors/mentors.search.schemas.js';

function fieldsOf(query: Record<string, unknown>) {
  const result = mentorSearchSchema.safeParse(query);
  if (result.success) return undefined;
  return new Set(result.error.issues.map((issue) => String(issue.path[0])));
}

describe('mentorSearchSchema', () => {
  it('uses defaults when no parameter is sent', () => {
    expect(mentorSearchSchema.parse({})).toEqual({
      q: '',
      subjects: [],
      languages: [],
      sort: 'relevance',
      page: 1,
      pageSize: 10,
    });
  });

  it('reads numbers from query strings and trims the search text', () => {
    expect(
      mentorSearchSchema.parse({
        q: '  calculo  ',
        priceMin: '500',
        priceMax: '2500',
        sort: 'price',
        page: '3',
        pageSize: '20',
      }),
    ).toMatchObject({
      q: 'calculo',
      priceMin: 500,
      priceMax: 2500,
      sort: 'price',
      page: 3,
      pageSize: 20,
    });
  });

  it('accepts one value or a repeated parameter for subjects and languages', () => {
    const parsed = mentorSearchSchema.parse({
      subjects: 'Physics',
      languages: ['English', 'Spanish'],
    });
    expect(parsed.subjects).toEqual(['Physics']);
    expect(parsed.languages).toEqual(['English', 'Spanish']);
  });

  it.each([
    ['a negative price', { priceMin: '-1' }, 'priceMin'],
    ['a price with decimals', { priceMax: '10.5' }, 'priceMax'],
    ['an empty price', { priceMin: '' }, 'priceMin'],
    ['page 0', { page: '0' }, 'page'],
    ['a page that is not a number', { page: 'two' }, 'page'],
    ['a page size of 0', { pageSize: '0' }, 'pageSize'],
    ['a page size above the limit', { pageSize: '51' }, 'pageSize'],
    ['an unknown sort', { sort: 'rating' }, 'sort'],
    ['search text that is too long', { q: 'a'.repeat(101) }, 'q'],
    ['an empty subject', { subjects: '' }, 'subjects'],
    ['a minimum above the maximum', { priceMin: '900', priceMax: '100' }, 'priceMin'],
  ])('rejects %s', (_name, query, field) => {
    expect(fieldsOf(query)).toContain(field);
  });
});

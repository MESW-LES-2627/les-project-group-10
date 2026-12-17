import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MENTOR_SEARCH,
  formatPriceCents,
  isSearching,
  priceSliderBounds,
  searchParamsFromState,
  searchStateFromParams,
} from '@/lib/mentorSearch';
import type { MentorSearchState } from '@/lib/mentorSearch';

describe('search criteria and the URL', () => {
  it('has no parameters for the default search', () => {
    expect(searchParamsFromState(DEFAULT_MENTOR_SEARCH).toString()).toBe('');
    expect(searchStateFromParams(new URLSearchParams(''))).toEqual({
      ...DEFAULT_MENTOR_SEARCH,
      priceMin: undefined,
      priceMax: undefined,
    });
  });

  it('writes and reads every criterion', () => {
    const state: MentorSearchState = {
      q: 'cálculo',
      subjects: ['Mathematics', 'Data Science and AI'],
      languages: ['English'],
      priceMin: 500,
      priceMax: 2000,
      sort: 'price',
      page: 3,
    };

    const params = searchParamsFromState(state);

    expect(params.getAll('subjects')).toEqual(['Mathematics', 'Data Science and AI']);
    expect(params.get('priceMin')).toBe('500');
    expect(searchStateFromParams(new URLSearchParams(params.toString()))).toEqual(state);
  });

  it('writes the price limits only when they are set, including a limit of 0', () => {
    expect(searchParamsFromState({ ...DEFAULT_MENTOR_SEARCH }).has('priceMin')).toBe(false);
    expect(searchParamsFromState({ ...DEFAULT_MENTOR_SEARCH, priceMin: 0 }).get('priceMin')).toBe(
      '0',
    );
  });

  it('trims the search text and leaves out page 1 and relevance sorting', () => {
    const params = searchParamsFromState({ ...DEFAULT_MENTOR_SEARCH, q: '  sql  ' });

    expect(params.toString()).toBe('q=sql');
  });

  it('falls back to the defaults for invalid values', () => {
    const state = searchStateFromParams(
      new URLSearchParams('page=0&sort=rating&priceMin=-1&priceMax=1.5&subjects='),
    );

    expect(state).toMatchObject({
      page: 1,
      sort: 'relevance',
      priceMin: undefined,
      priceMax: undefined,
      subjects: [],
    });
    expect(searchStateFromParams(new URLSearchParams('page=2.5')).page).toBe(1);
  });
});

describe('isSearching', () => {
  it('is false while browsing, even when sorted or on a later page', () => {
    expect(isSearching({ ...DEFAULT_MENTOR_SEARCH, sort: 'price', page: 2 })).toBe(false);
    expect(isSearching({ ...DEFAULT_MENTOR_SEARCH, q: '   ' })).toBe(false);
  });

  it.each([
    ['search text', { q: 'sql' }],
    ['a subject', { subjects: ['Physics'] }],
    ['a language', { languages: ['English'] }],
    ['a minimum price', { priceMin: 0 }],
    ['a maximum price', { priceMax: 100 }],
  ])('is true with %s', (_name, patch) => {
    expect(isSearching({ ...DEFAULT_MENTOR_SEARCH, ...patch })).toBe(true);
  });
});

describe('formatPriceCents', () => {
  it('shows whole euros without cents and other prices with two decimals', () => {
    expect(formatPriceCents(1500)).toBe('€15');
    expect(formatPriceCents(102)).toBe('€1.02');
    expect(formatPriceCents(50)).toBe('€0.50');
    expect(formatPriceCents(100_000)).toBe('€1000');
  });
});

describe('priceSliderBounds', () => {
  it('rounds the ends outwards so every price in the data is inside', () => {
    expect(priceSliderBounds({ min: 150, max: 4210 })).toEqual({ min: 1, max: 43, step: 1 });
  });

  it('uses a bigger step for a wide range', () => {
    expect(priceSliderBounds({ min: 50, max: 100_000 })).toEqual({ min: 0, max: 1000, step: 10 });
    expect(priceSliderBounds({ min: 500, max: 6000 })).toEqual({ min: 5, max: 60, step: 5 });
  });

  it('still draws a range when there is a single price', () => {
    const { min, max } = priceSliderBounds({ min: 2500, max: 2500 });

    expect(max).toBeGreaterThan(min);
    expect(min).toBeLessThanOrEqual(25);
    expect(max).toBeGreaterThanOrEqual(25);
  });
});

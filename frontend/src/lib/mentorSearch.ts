import { formatEuro } from './booking';

/**
 * The mentor search criteria. The backend owns the search rules: this file only describes
 * the criteria, and turns them to and from query parameters (the page URL and the API use the
 * same names). Prices are in cents, like the API.
 */

export const MENTOR_PAGE_SIZE = 10;

export type MentorSort = 'relevance' | 'price';

export interface MentorFiltersState {
  subjects: string[];
  languages: string[];
  /** Cheapest starting price wanted, in cents; undefined means no lower limit. */
  priceMin?: number;
  /** Most expensive starting price wanted, in cents; undefined means no upper limit. */
  priceMax?: number;
}

export interface MentorSearchState extends MentorFiltersState {
  q: string;
  sort: MentorSort;
  page: number;
}

export const DEFAULT_MENTOR_FILTERS: MentorFiltersState = {
  subjects: [],
  languages: [],
};

export const DEFAULT_MENTOR_SEARCH: MentorSearchState = {
  ...DEFAULT_MENTOR_FILTERS,
  q: '',
  sort: 'relevance',
  page: 1,
};

function parseCents(value: string | null): number | undefined {
  return value !== null && /^\d+$/.test(value) ? Number(value) : undefined;
}

/** Reads the criteria from query parameters; anything invalid falls back to its default. */
export function searchStateFromParams(params: URLSearchParams): MentorSearchState {
  const page = Number(params.get('page'));
  return {
    q: params.get('q') ?? '',
    subjects: params.getAll('subjects').filter(Boolean),
    languages: params.getAll('languages').filter(Boolean),
    priceMin: parseCents(params.get('priceMin')),
    priceMax: parseCents(params.get('priceMax')),
    sort: params.get('sort') === 'price' ? 'price' : 'relevance',
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/** Writes the criteria as query parameters, leaving out what is still at its default. */
export function searchParamsFromState(state: MentorSearchState): URLSearchParams {
  const params = new URLSearchParams();
  const q = state.q.trim();
  if (q) params.set('q', q);
  for (const subject of state.subjects) params.append('subjects', subject);
  for (const language of state.languages) params.append('languages', language);
  if (state.priceMin !== undefined) params.set('priceMin', String(state.priceMin));
  if (state.priceMax !== undefined) params.set('priceMax', String(state.priceMax));
  if (state.sort !== 'relevance') params.set('sort', state.sort);
  if (state.page > 1) params.set('page', String(state.page));
  return params;
}

/** Whether the student is searching or filtering, as opposed to browsing every mentor. */
export function isSearching(state: MentorSearchState): boolean {
  return (
    state.q.trim() !== '' ||
    state.subjects.length > 0 ||
    state.languages.length > 0 ||
    state.priceMin !== undefined ||
    state.priceMax !== undefined
  );
}

/** "€15" for whole euros, "€1.02" otherwise. */
export function formatPriceCents(cents: number): string {
  return formatEuro(cents / 100).replace('.00', '');
}

export interface PriceSliderBounds {
  /** In whole euros. */
  min: number;
  max: number;
  step: number;
}

/**
 * The price slider works in whole euros: the ends are rounded outwards so every starting
 * price in the data is inside, and the step grows with the span so the slider stays usable.
 */
export function priceSliderBounds(range: { min: number; max: number }): PriceSliderBounds {
  const spanEuros = Math.ceil(range.max / 100) - Math.floor(range.min / 100);
  const step = spanEuros <= 50 ? 1 : spanEuros <= 250 ? 5 : 10;
  const min = Math.floor(range.min / 100 / step) * step;
  let max = Math.ceil(range.max / 100 / step) * step;
  if (max <= min) max = min + step; // a single price still needs a range to draw
  return { min, max, step };
}

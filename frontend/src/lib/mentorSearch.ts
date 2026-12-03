import type { Mentor } from '@/api/mentors';
import { meetsMinimumRating } from './mentorRating';

export const MENTOR_PRICE_FILTER_MIN = 0;
export const MENTOR_PRICE_FILTER_MAX = 50;
export const MENTOR_PRICE_FILTER_STEP = 5;

export interface MentorFiltersState {
  subjects: string[];
  priceMin: number;
  priceMax: number;
  minRating: number;
  languages: string[];
}

export const DEFAULT_MENTOR_FILTERS: MentorFiltersState = {
  subjects: [],
  priceMin: MENTOR_PRICE_FILTER_MIN,
  priceMax: MENTOR_PRICE_FILTER_MAX,
  minRating: 0,
  languages: [],
};

const LANGUAGE_CODES: Record<string, string> = {
  Portuguese: 'PT',
  English: 'EN',
  Spanish: 'ES',
};

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function lowestServicePrice(mentor: Mentor): number | null {
  if (mentor.services.length === 0) return null;
  return Math.min(...mentor.services.map((service) => service.price));
}

/** Every query word must partially match one of the mentor's searchable fields. */
export function matchesMentorSearch(mentor: Mentor, query: string): boolean {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;

  const fields = [
    mentor.name,
    ...mentor.skills,
    ...mentor.subjects,
    ...mentor.services.flatMap((service) => [service.title, service.description]),
  ].map(normalize);

  return words.every((word) => fields.some((field) => field.includes(word)));
}

/** Checks query and sidebar filters; `priceMax >= MENTOR_PRICE_FILTER_MAX` acts as `€50+`. */
export function matchesMentorFilters(
  mentor: Mentor,
  query: string,
  filters: MentorFiltersState,
): boolean {
  const matchesQuery = matchesMentorSearch(mentor, query);
  const matchesSubjects =
    filters.subjects.length === 0 ||
    mentor.subjects.some((subject) => filters.subjects.includes(subject));

  const lowestPrice = lowestServicePrice(mentor);
  const atDefaultMin = filters.priceMin <= MENTOR_PRICE_FILTER_MIN;
  const atOpenMax = filters.priceMax >= MENTOR_PRICE_FILTER_MAX;
  const matchesPrice =
    lowestPrice === null
      ? atDefaultMin && atOpenMax
      : lowestPrice >= filters.priceMin && (atOpenMax || lowestPrice <= filters.priceMax);

  const matchesRating = meetsMinimumRating(mentor, filters.minRating);

  const normalizedMentorLanguages = normalize(mentor.languages);
  const matchesLanguages =
    filters.languages.length === 0 ||
    filters.languages.some((language) => {
      const code = LANGUAGE_CODES[language];
      return (
        normalizedMentorLanguages.includes(normalize(language)) ||
        (code ? mentor.languages.includes(code) : false)
      );
    });

  return matchesQuery && matchesSubjects && matchesPrice && matchesRating && matchesLanguages;
}

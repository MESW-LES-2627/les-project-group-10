import { z } from 'zod';

// Query strings only carry text, so numbers arrive as "5". Accept plain digits only: a
// sign, a decimal point or an empty value is a validation error, never a silent 0.
function intParam(min: number, max: number, message: string) {
  return z
    .string()
    .regex(/^\d+$/, message)
    .transform(Number)
    .pipe(z.number().int().min(min, message).max(max, message));
}

// ?subjects=A&subjects=B arrives as an array, ?subjects=A as a single string.
const listParam = (message: string) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((value) => (Array.isArray(value) ? value : [value]))
    .pipe(z.array(z.string().trim().min(1, message).max(100, message)).max(20, message))
    .default([]);

export const MENTOR_SEARCH_MAX_PAGE_SIZE = 50;

// Prices are in cents, like every other price in the API.
export const mentorSearchSchema = z
  .object({
    q: z.string().trim().max(100, 'Search text must have at most 100 characters').default(''),
    subjects: listParam('Subjects must be non-empty names'),
    languages: listParam('Languages must be non-empty names'),
    priceMin: intParam(
      0,
      100_000_000,
      'Minimum price must be a whole number of cents, 0 or more',
    ).optional(),
    priceMax: intParam(
      0,
      100_000_000,
      'Maximum price must be a whole number of cents, 0 or more',
    ).optional(),
    sort: z.enum(['relevance', 'price'], 'Sort must be relevance or price').default('relevance'),
    page: intParam(1, 1_000_000, 'Page must be a whole number, 1 or more').default(1),
    pageSize: intParam(
      1,
      MENTOR_SEARCH_MAX_PAGE_SIZE,
      `Page size must be between 1 and ${MENTOR_SEARCH_MAX_PAGE_SIZE}`,
    ).default(10),
  })
  .refine(
    ({ priceMin, priceMax }) =>
      priceMin === undefined || priceMax === undefined || priceMin <= priceMax,
    { path: ['priceMin'], message: 'Minimum price cannot be above the maximum price' },
  );

export type MentorSearchInput = z.infer<typeof mentorSearchSchema>;

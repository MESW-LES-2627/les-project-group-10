import { z } from 'zod';

export const MAX_PAGE_SIZE = 50;
export const MAX_BAN_REASON_LENGTH = 500;

// Query-string values always arrive as strings, so they are coerced to numbers.
// A missing value falls back to the default; anything else invalid becomes a 400.
export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

// The reason is stored trimmed. The database repeats the 1-500 check (ban.reason CHECK).
export const banUserSchema = z.object({
  reason: z
    .string({ error: 'Reason is required' })
    .trim()
    .min(1, 'Reason is required')
    .max(MAX_BAN_REASON_LENGTH, `Reason must be at most ${MAX_BAN_REASON_LENGTH} characters`),
});

export type BanUserInput = z.infer<typeof banUserSchema>;

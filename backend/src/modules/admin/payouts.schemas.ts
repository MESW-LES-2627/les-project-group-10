import { z } from 'zod';

export const createPayoutSchema = z.object({
  bookingIds: z
    .array(z.guid())
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate bookings'),
  paymentDate: z.iso.date(),
  reference: z.string().trim().min(1).max(500),
});

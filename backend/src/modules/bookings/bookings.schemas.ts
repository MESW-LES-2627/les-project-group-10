import { z } from 'zod';

export const bookingIdSchema = z.guid().transform((value) => value.toLowerCase());

export const stripeCheckoutSchema = z.object({
  serviceId: z.guid().transform((value) => value.toLowerCase()),
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose an available time'),
  idempotencyKey: z.uuid().transform((value) => value.toLowerCase()),
});

export type StripeCheckoutInput = z.infer<typeof stripeCheckoutSchema>;

export const retryCheckoutSchema = z.object({
  attemptId: z.guid().transform((value) => value.toLowerCase()),
});

export const joiningDetailsSchema = z
  .object({
    instructions: z
      .string()
      .trim()
      .max(4000)
      .nullable()
      .transform((value) => value || null),
    meeting_url: z
      .string()
      .trim()
      .max(2048)
      .nullable()
      .transform((value) => value || null),
  })
  .superRefine(({ instructions, meeting_url }, ctx) => {
    if (!instructions && !meeting_url) {
      ctx.addIssue({
        code: 'custom',
        path: ['instructions'],
        message: 'Add joining instructions or a meeting link.',
      });
    }
    if (meeting_url) {
      const url = URL.parse(meeting_url);
      if (!/^https?:\/\//i.test(meeting_url) || !url?.hostname || url.username || url.password) {
        ctx.addIssue({
          code: 'custom',
          path: ['meeting_url'],
          message: 'Enter a valid HTTP or HTTPS meeting link without a username or password.',
        });
      }
    }
  });

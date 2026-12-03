import z from 'zod';

export const MESSAGE_MAX_LENGTH = 2000;

// Pusher socket ids look like "123456.7890123".
const socketIdSchema = z.string().regex(/^\d+\.\d+$/, 'Invalid socket id');

export const bookingParamsSchema = z.object({
  bookingId: z.string().uuid(),
});

export const sendMessageSchema = z.object({
  clientMessageId: z.string().uuid(),
  // trim() first, so whitespace-only bodies fail min(1); the trimmed text is what gets stored.
  body: z.string().trim().min(1, 'Message cannot be empty').max(MESSAGE_MAX_LENGTH),
  socketId: socketIdSchema.optional(),
});

// pusher-js sends these two fields form-encoded.
export const pusherAuthSchema = z.object({
  socket_id: socketIdSchema,
  channel_name: z.string().min(1),
});

export type SendMessageInput = z.infer<typeof sendMessageSchema>;

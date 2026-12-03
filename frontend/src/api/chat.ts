import { apiGet, apiPost } from './client';

export interface ChatMessage {
  id: string;
  bookingId: string;
  senderId: string;
  clientMessageId: string;
  body: string;
  createdAt: string; // ISO 8601
}

const messagesUrl = (bookingId: string) =>
  `/api/bookings/${encodeURIComponent(bookingId)}/messages`;

/** The saved messages of a booking, oldest first. Rejects with a 403 ApiError without access. */
export async function fetchMessages(bookingId: string): Promise<ChatMessage[]> {
  const data = await apiGet<{ messages: ChatMessage[] }>(messagesUrl(bookingId));
  return data.messages;
}

/**
 * Sends a message. A retry must reuse the same `clientMessageId`: the server then returns the
 * stored message instead of creating a copy. `socketId` lets the server skip this tab when it
 * pushes the message live.
 */
export async function sendMessage(
  bookingId: string,
  input: { clientMessageId: string; body: string; socketId?: string },
): Promise<ChatMessage> {
  const data = await apiPost<{ message: ChatMessage }>(messagesUrl(bookingId), input);
  return data.message;
}

import { apiGet, apiPost } from './client';

export interface ChatMessage {
  id: string;
  bookingId: string;
  senderId: string;
  clientMessageId: string;
  body: string;
  createdAt: string; // ISO 8601
}

/** Whether the participants can still send. `endsAt` is when the session ends (ISO 8601). */
export interface ChatState {
  isOpen: boolean;
  endsAt: string;
}

export interface ChatHistory {
  messages: ChatMessage[];
  chat: ChatState;
}

/** One row of the Messages inbox: the chat of one paid session. */
export interface Conversation {
  bookingId: string;
  /** The booked service's name. */
  title: string;
  /** The other participant: the mentor for a student, the student for a mentor. */
  otherName: string;
  scheduledAt: string;
  endsAt: string;
  isOpen: boolean;
  lastMessage: { body: string; senderId: string; createdAt: string } | null;
}

const messagesUrl = (bookingId: string) =>
  `/api/bookings/${encodeURIComponent(bookingId)}/messages`;

/**
 * The saved messages of a booking, oldest first, and whether the chat is still open for sending.
 * Rejects with a 403 ApiError without access. Works after the session ended too.
 */
export function fetchMessages(bookingId: string): Promise<ChatHistory> {
  return apiGet<ChatHistory>(messagesUrl(bookingId));
}

/** The logged-in user's chats, one per paid session, newest activity first. */
export async function fetchConversations(): Promise<Conversation[]> {
  const data = await apiGet<{ conversations: Conversation[] }>('/api/chats');
  return data.conversations;
}

/**
 * Sends a message. A retry must reuse the same `clientMessageId`: the server then returns the
 * stored message instead of creating a copy. `socketId` lets the server skip this tab when it
 * pushes the message live. Rejects with an ApiError coded `chat_closed` after the session ended.
 */
export async function sendMessage(
  bookingId: string,
  input: { clientMessageId: string; body: string; socketId?: string },
): Promise<ChatMessage> {
  const data = await apiPost<{ message: ChatMessage }>(messagesUrl(bookingId), input);
  return data.message;
}

import type { Conversation } from '@/api/chat';

/** The name of an inbox row: the service, then the other participant. */
export function conversationName(conversation: Conversation): string {
  return `${conversation.title} - ${conversation.otherName}`;
}

import { Link } from 'react-router-dom';
import clsx from 'clsx';
import type { Conversation } from '@/api/chat';
import { conversationName } from '@/lib/conversations';

function formatActivity(timestamp: string) {
  return new Date(timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export interface ConversationListProps {
  conversations: Conversation[];
  /** The logged-in user, to prefix their own last message with "You:". */
  currentUserId: string;
  /** The conversation open on the right, highlighted in the list. */
  selectedBookingId?: string;
}

/** The Messages inbox: one row per paid session, like a messaging app's chat list. */
export function ConversationList({
  conversations,
  currentUserId,
  selectedBookingId,
}: ConversationListProps) {
  if (conversations.length === 0) {
    return (
      <p className="p-5 font-sans text-sm text-ink-soft">
        No conversations yet. When a session is booked and paid, its chat appears here.
      </p>
    );
  }

  return (
    <ul aria-label="Conversations" className="flex flex-col">
      {conversations.map((conversation) => {
        const selected = conversation.bookingId === selectedBookingId;
        const last = conversation.lastMessage;
        return (
          <li key={conversation.bookingId} className="border-b border-line last:border-b-0">
            <Link
              to={`/dashboard/messages/${conversation.bookingId}`}
              aria-current={selected ? 'page' : undefined}
              className={clsx(
                'flex flex-col gap-1 px-4 py-3.5',
                selected ? 'bg-primary-soft' : 'hover:bg-canvas',
              )}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate font-sans text-sm font-semibold text-ink">
                  {conversationName(conversation)}
                </span>
                <span className="shrink-0 font-sans text-xs text-ink-muted">
                  {formatActivity(last?.createdAt ?? conversation.scheduledAt)}
                </span>
              </span>
              <span className="truncate font-sans text-sm text-ink-soft">
                {last
                  ? `${last.senderId === currentUserId ? 'You: ' : ''}${last.body}`
                  : 'No messages yet'}
              </span>
              {!conversation.isOpen && (
                <span className="font-sans text-xs text-ink-muted">Session ended</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

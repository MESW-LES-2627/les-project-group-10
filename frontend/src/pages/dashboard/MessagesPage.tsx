import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { fetchConversations } from '@/api/chat';
import type { Conversation } from '@/api/chat';
import { useAuth } from '@/auth/useAuth';
import { BookingChat } from '@/components/chat/BookingChat';
import { ConversationList } from '@/components/chat/ConversationList';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import { conversationName } from '@/lib/conversations';

type ListState =
  { status: 'loading' } | { status: 'ready'; conversations: Conversation[] } | { status: 'error' };

/**
 * The Messages inbox for students and mentors: the chats of all their paid sessions on the
 * left, the selected one on the right. On a small screen only one of the two shows at a time.
 */
export default function MessagesPage() {
  const { bookingId } = useParams();
  const { user } = useAuth();
  const [list, setList] = useState<ListState>({ status: 'loading' });

  // Reload when another conversation opens, so the previews show what was just sent.
  useEffect(() => {
    let cancelled = false;
    fetchConversations()
      .then((conversations) => {
        if (!cancelled) setList({ status: 'ready', conversations });
      })
      .catch(() => {
        if (!cancelled) setList({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [bookingId]);

  const selected =
    list.status === 'ready'
      ? list.conversations.find((conversation) => conversation.bookingId === bookingId)
      : undefined;

  return (
    <DashboardLayout title="Messages">
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-8 lg:grid-cols-[22rem_1fr] lg:px-8">
        <section
          aria-label="Your conversations"
          className={clsx(
            'h-[75vh] flex-col overflow-y-auto rounded-[20px] border border-line bg-surface',
            bookingId ? 'hidden lg:flex' : 'flex',
          )}
        >
          <h1 className="border-b border-line px-4 py-4 font-display text-xl font-bold text-ink">
            Messages
          </h1>
          {list.status === 'loading' && (
            <p role="status" className="p-5 font-sans text-sm text-ink-muted">
              Loading conversations…
            </p>
          )}
          {list.status === 'error' && (
            <p role="alert" className="p-5 font-sans text-sm text-danger">
              Could not load your conversations. Refresh the page to try again.
            </p>
          )}
          {list.status === 'ready' && user && (
            <ConversationList
              conversations={list.conversations}
              currentUserId={user.id}
              selectedBookingId={bookingId}
            />
          )}
        </section>

        <section
          aria-label="Conversation"
          className={clsx(
            'h-[75vh] flex-col overflow-hidden rounded-[20px] border border-line bg-surface',
            bookingId ? 'flex' : 'hidden lg:flex',
          )}
        >
          {bookingId && user ? (
            <>
              <div className="flex items-center gap-3 border-b border-line px-4 py-4">
                <Link
                  to="/dashboard/messages"
                  aria-label="Back to conversations"
                  className="text-secondary lg:hidden"
                >
                  <ArrowLeft aria-hidden="true" className="size-5" />
                </Link>
                <h2 className="truncate font-display text-lg font-semibold text-ink">
                  {selected ? conversationName(selected) : 'Session chat'}
                </h2>
              </div>
              {/* key resets the chat state when moving from one conversation to another */}
              <BookingChat
                key={`${user.id}:${bookingId}`}
                bookingId={bookingId}
                currentUserId={user.id}
                className="min-h-0 flex-1"
              />
            </>
          ) : (
            <p className="m-auto px-6 text-center font-sans text-sm text-ink-muted">
              Select a conversation to read it.
            </p>
          )}
        </section>
      </main>
    </DashboardLayout>
  );
}

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Button } from '@/components/ui';
import { useBookingChat } from '@/lib/useBookingChat';

const MAX_LENGTH = 2000;

export interface BookingChatProps {
  bookingId: string;
  /** The logged-in user, used to tell their messages from the other participant's. */
  currentUserId: string;
  /** Size and border of the chat box. The Messages page replaces it to fit its own panel. */
  className?: string;
}

function formatSentAt(timestamp: string) {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * The chat of one paid booking: history, live messages, a send form and retry for failures.
 * Once the session ends the send form is replaced by a notice and the history stays readable.
 */
export function BookingChat({
  bookingId,
  currentUserId,
  className = 'h-[70vh] rounded-[20px] border border-line',
}: BookingChatProps) {
  const { status, messages, outbox, isOpen, liveError, send, retry } = useBookingChat(bookingId);
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  // Keep the newest message in view.
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, outbox.length]);

  function submit() {
    if (send(draft)) setDraft('');
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit();
  }

  // Enter sends; Shift+Enter starts a new line.
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  if (status === 'loading') {
    return (
      <p role="status" className="font-sans text-sm text-ink-muted">
        Loading messages…
      </p>
    );
  }
  if (status === 'forbidden') {
    return (
      <p role="alert" className="font-sans text-sm text-ink-soft">
        This chat opens once the booking is confirmed and paid.
      </p>
    );
  }
  if (status === 'error') {
    return (
      <p role="alert" className="font-sans text-sm text-danger">
        Could not load the messages. Refresh the page to try again.
      </p>
    );
  }

  return (
    <section aria-label="Session chat" className={`flex flex-col bg-surface ${className}`}>
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-4 sm:p-5">
        {messages.length === 0 && outbox.length === 0 && (
          <p className="m-auto font-sans text-sm text-ink-muted">No messages yet. Say hello!</p>
        )}

        {messages.map((message) => {
          const mine = message.senderId === currentUserId;
          return (
            <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 font-sans text-sm ${
                  mine ? 'bg-primary text-ink-inverse' : 'bg-canvas text-ink'
                }`}
              >
                <p className="break-words whitespace-pre-wrap">{message.body}</p>
                <time dateTime={message.createdAt} className="mt-1 block text-xs opacity-70">
                  {formatSentAt(message.createdAt)}
                </time>
              </div>
            </div>
          );
        })}

        {outbox.map((item) => (
          <div key={item.clientMessageId} className="flex justify-end">
            <div className="max-w-[80%] rounded-2xl bg-primary/60 px-4 py-2.5 font-sans text-sm text-ink-inverse">
              <p className="break-words whitespace-pre-wrap">{item.body}</p>
              {item.state === 'sending' ? (
                <span className="mt-1 block text-xs">Sending…</span>
              ) : (
                <span role="alert" className="mt-1 block text-xs">
                  Not sent.{' '}
                  <button
                    type="button"
                    className="font-semibold underline"
                    onClick={() => retry(item)}
                  >
                    Retry
                  </button>
                </span>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {liveError && (
        <p
          role="status"
          className="border-t border-line px-4 py-2 font-sans text-xs text-accent-strong"
        >
          Live updates are unavailable right now. New messages appear when you refresh.
        </p>
      )}

      {!isOpen ? (
        <p
          role="status"
          className="border-t border-line bg-canvas px-4 py-3 text-center font-sans text-sm text-ink-soft"
        >
          This session has ended, so you can no longer send messages. The history is kept.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="flex gap-2 border-t border-line p-3">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={MAX_LENGTH}
            rows={2}
            aria-label="Message"
            placeholder="Write a message"
            className="flex-1 resize-none rounded-[10px] border border-line bg-surface p-3 font-sans text-sm text-ink placeholder:text-ink-muted focus:border-line-strong focus:outline-none"
          />
          <Button type="submit" size="md" disabled={!draft.trim()} className="self-end">
            Send
          </Button>
        </form>
      )}
    </section>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { fetchMessages, sendMessage, type ChatHistory, type ChatMessage } from '@/api/chat';
import { ApiError } from '@/api/client';
import { mergeMessages } from './chatMessages';
import {
  channelForBooking,
  getPusher,
  getSocketId,
  isPusherConfigured,
  MESSAGE_EVENT,
} from './pusher';

export type ChatStatus = 'loading' | 'ready' | 'forbidden' | 'error';

/** A message typed in this tab that the server has not confirmed yet. */
export interface OutboxItem {
  clientMessageId: string;
  body: string;
  state: 'sending' | 'failed';
}

// setTimeout fires immediately for delays above this (about 24.8 days).
const MAX_TIMEOUT_MS = 2_147_483_647;

function withState(items: OutboxItem[], id: string, state: OutboxItem['state']): OutboxItem[] {
  return items.map((item) => (item.clientMessageId === id ? { ...item, state } : item));
}

/**
 * The chat of one booking: saved history, live messages and sending.
 * `messages` holds what the server has saved; `outbox` holds what this tab sent that the server
 * has not confirmed yet, each item `sending` or `failed`.
 * `isOpen` turns false when the session ends: the server says so, or the end time passes while
 * the page is open. The history stays readable.
 */
export function useBookingChat(bookingId: string) {
  const [status, setStatus] = useState<ChatStatus>('loading');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [liveError, setLiveError] = useState(false);
  const [isOpen, setIsOpen] = useState(true);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const pusherConfigured = isPusherConfigured();

  // Add saved messages and remove the outbox items they confirm.
  const addMessages = useCallback((incoming: ChatMessage[]) => {
    setMessages((current) => mergeMessages(current, incoming));
    const confirmed = new Set(incoming.map((message) => message.clientMessageId));
    setOutbox((current) => current.filter((item) => !confirmed.has(item.clientMessageId)));
  }, []);

  // The history response also says whether the chat is still open.
  const applyHistory = useCallback(
    (history: ChatHistory) => {
      addMessages(history.messages);
      setIsOpen(history.chat.isOpen);
      setEndsAt(history.chat.endsAt);
    },
    [addMessages],
  );

  const showLoadError = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 403) setStatus('forbidden');
    // A failed background reload keeps the chat on screen; only a failed first load shows an error.
    else setStatus((current) => (current === 'ready' ? current : 'error'));
  }, []);

  const reload = useCallback(async () => {
    try {
      applyHistory(await fetchMessages(bookingId));
      setStatus('ready');
    } catch (error) {
      showLoadError(error);
    }
  }, [bookingId, applyHistory, showLoadError]);

  // 1. Load the saved history. This works even when Pusher is unreachable. `cancelled` ignores
  //    an answer that arrives after the chat closed or moved to another booking.
  useEffect(() => {
    let cancelled = false;
    fetchMessages(bookingId)
      .then((history) => {
        if (cancelled) return;
        applyHistory(history);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (!cancelled) showLoadError(error);
      });
    return () => {
      cancelled = true;
    };
  }, [bookingId, applyHistory, showLoadError]);

  // Close the chat when the session ends while the page stays open. The server refuses late
  // messages anyway; this only updates what the user sees.
  useEffect(() => {
    if (!isOpen || !endsAt) return;
    const delay = Math.max(Date.parse(endsAt) - Date.now(), 0);
    if (delay > MAX_TIMEOUT_MS) return;
    const timer = setTimeout(() => setIsOpen(false), delay);
    return () => clearTimeout(timer);
  }, [isOpen, endsAt]);

  // 2. Live updates. pusher-js resubscribes after every reconnect, and each successful
  //    subscription reloads once to fill any gap: messages sent before the subscription was
  //    ready, or while the connection was down.
  useEffect(() => {
    if (!pusherConfigured) return;
    const pusher = getPusher();
    const channelName = channelForBooking(bookingId);
    const channel = pusher.subscribe(channelName);

    const onMessage = (message: ChatMessage) => addMessages([message]);
    const onSubscribed = () => {
      setLiveError(false);
      void reload();
    };
    const onSubscriptionError = () => setLiveError(true);
    const onStateChange = ({ current }: { current: string }) => {
      if (current === 'unavailable' || current === 'failed') setLiveError(true);
    };

    channel.bind(MESSAGE_EVENT, onMessage);
    channel.bind('pusher:subscription_succeeded', onSubscribed);
    channel.bind('pusher:subscription_error', onSubscriptionError);
    pusher.connection.bind('state_change', onStateChange);

    return () => {
      channel.unbind(MESSAGE_EVENT, onMessage);
      channel.unbind('pusher:subscription_succeeded', onSubscribed);
      channel.unbind('pusher:subscription_error', onSubscriptionError);
      pusher.connection.unbind('state_change', onStateChange);
      pusher.unsubscribe(channelName);
    };
  }, [bookingId, addMessages, reload, pusherConfigured]);

  // Sends a new message, or retries a failed one with the SAME clientMessageId.
  const deliver = useCallback(
    async (clientMessageId: string, body: string) => {
      setOutbox((current) =>
        current.some((item) => item.clientMessageId === clientMessageId)
          ? withState(current, clientMessageId, 'sending')
          : [...current, { clientMessageId, body, state: 'sending' }],
      );
      try {
        const saved = await sendMessage(bookingId, {
          clientMessageId,
          body,
          socketId: getSocketId(),
        });
        addMessages([saved]);
      } catch (error) {
        if (error instanceof ApiError && error.code === 'chat_closed') {
          // The session ended: retrying can never work, so drop it and show the closed notice.
          setOutbox((current) =>
            current.filter((item) => item.clientMessageId !== clientMessageId),
          );
          setIsOpen(false);
        } else {
          setOutbox((current) => withState(current, clientMessageId, 'failed'));
        }
      }
    },
    [bookingId, addMessages],
  );

  /** Returns false when the text is blank, so the UI keeps the draft. */
  const send = useCallback(
    (text: string): boolean => {
      const body = text.trim();
      if (!body) return false;
      void deliver(crypto.randomUUID(), body);
      return true;
    },
    [deliver],
  );

  const retry = useCallback(
    (item: OutboxItem) => {
      void deliver(item.clientMessageId, item.body);
    },
    [deliver],
  );

  // Without a Pusher key there are no live updates, the same as when Pusher is unreachable.
  return {
    status,
    messages,
    outbox,
    isOpen,
    liveError: liveError || !pusherConfigured,
    send,
    retry,
  };
}

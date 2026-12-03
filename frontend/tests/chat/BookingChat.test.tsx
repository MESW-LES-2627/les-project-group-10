import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchMessages, sendMessage } from '@/api/chat';
import type { ChatHistory, ChatMessage } from '@/api/chat';
import { ApiError } from '@/api/client';
import { BookingChat } from '@/components/chat/BookingChat';

vi.mock('@/api/chat', () => ({ fetchMessages: vi.fn(), sendMessage: vi.fn() }));

// A fake Pusher that records the handlers the chat binds, so a test can fire events by hand.
const pusher = vi.hoisted(() => {
  const channelHandlers = new Map<string, (data?: unknown) => void>();
  const connectionHandlers = new Map<string, (data?: unknown) => void>();
  return {
    channelHandlers,
    connectionHandlers,
    configured: true,
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  };
});

vi.mock('@/lib/pusher', () => ({
  MESSAGE_EVENT: 'message:new',
  channelForBooking: (bookingId: string) => `private-booking-${bookingId}`,
  getSocketId: () => '1234.5678',
  isPusherConfigured: () => pusher.configured,
  getPusher: () => ({
    subscribe: pusher.subscribe.mockImplementation(() => ({
      bind: (event: string, handler: (data?: unknown) => void) =>
        pusher.channelHandlers.set(event, handler),
      unbind: (event: string) => pusher.channelHandlers.delete(event),
    })),
    unsubscribe: pusher.unsubscribe,
    connection: {
      bind: (event: string, handler: (data?: unknown) => void) =>
        pusher.connectionHandlers.set(event, handler),
      unbind: (event: string) => pusher.connectionHandlers.delete(event),
    },
  }),
}));

const me = 'student-id';
const bookingId = 'booking-1';

function message(
  id: string,
  senderId: string,
  body: string,
  createdAt: string,
  clientMessageId = `client-${id}`,
): ChatMessage {
  return { id, bookingId, senderId, clientMessageId, body, createdAt };
}

/** What the server answers for a chat that is still open (the session ends in 2031). */
function loaded(messages: ChatMessage[], isOpen = true): ChatHistory {
  return { messages, chat: { isOpen, endsAt: '2031-01-01T11:00:00Z' } };
}

const history = [
  message('m1', 'mentor-id', 'Welcome! Ready when you are.', '2030-01-01T10:00:00Z'),
  message('m2', me, 'Can we start with recursion?', '2030-01-01T10:01:00Z'),
];

/** Like the real server: saves the message and echoes the client id the chat generated. */
function echoSaved(id: string) {
  return async (_bookingId: string, input: { clientMessageId: string; body: string }) =>
    message(id, me, input.body, '2030-01-01T10:02:00Z', input.clientMessageId);
}

async function openChat() {
  render(<BookingChat bookingId={bookingId} currentUserId={me} />);
  await screen.findByLabelText('Message');
}

/** Fires a Pusher event the chat bound a handler for. */
function emit(event: string, data?: unknown) {
  act(() => pusher.channelHandlers.get(event)?.(data));
}

beforeEach(() => {
  vi.resetAllMocks();
  pusher.channelHandlers.clear();
  pusher.connectionHandlers.clear();
  pusher.configured = true;
  vi.mocked(fetchMessages).mockResolvedValue(loaded(history));
});

describe('BookingChat history', () => {
  it('shows the saved messages in order and subscribes to the booking channel', async () => {
    await openChat();

    const bodies = screen.getAllByText(/./, { selector: 'p.whitespace-pre-wrap' });
    expect(bodies.map((p) => p.textContent)).toEqual([
      'Welcome! Ready when you are.',
      'Can we start with recursion?',
    ]);
    expect(pusher.subscribe).toHaveBeenCalledWith('private-booking-booking-1');
  });

  it('invites the first message when the chat is empty', async () => {
    vi.mocked(fetchMessages).mockResolvedValue(loaded([]));
    await openChat();
    expect(screen.getByText('No messages yet. Say hello!')).toBeInTheDocument();
  });

  it('explains that the chat is closed when the API answers 403', async () => {
    vi.mocked(fetchMessages).mockRejectedValue(new ApiError(403, 'No access'));
    render(<BookingChat bookingId={bookingId} currentUserId={me} />);
    expect(await screen.findByText(/opens once the booking is confirmed and paid/)).toBeVisible();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
  });

  it('shows an error when the first load fails for another reason', async () => {
    vi.mocked(fetchMessages).mockRejectedValue(new ApiError(500, 'Boom'));
    render(<BookingChat bookingId={bookingId} currentUserId={me} />);
    expect(await screen.findByText(/Could not load the messages/)).toBeVisible();
  });
});

describe('BookingChat sending', () => {
  it('keeps Send disabled for blank text', async () => {
    const user = userEvent.setup();
    await openChat();
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();

    await user.type(screen.getByLabelText('Message'), '   ');
    expect(send).toBeDisabled();
  });

  it('sends the trimmed text with a client id and the socket id, then shows it once saved', async () => {
    const user = userEvent.setup();
    vi.mocked(sendMessage).mockImplementation(echoSaved('m3'));
    await openChat();

    await user.type(screen.getByLabelText('Message'), '  Free at 18:00?  ');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(sendMessage).toHaveBeenCalledWith(bookingId, {
      clientMessageId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      body: 'Free at 18:00?',
      socketId: '1234.5678',
    });
    expect(await screen.findByText('Free at 18:00?')).toBeVisible();
    expect(screen.getByLabelText('Message')).toHaveValue('');
    expect(screen.queryByText('Sending…')).not.toBeInTheDocument();
  });

  it('sends with Enter and keeps a new line for Shift+Enter', async () => {
    const user = userEvent.setup();
    vi.mocked(sendMessage).mockImplementation(echoSaved('m3'));
    await openChat();

    const box = screen.getByLabelText('Message');
    await user.type(box, 'Line one{Shift>}{Enter}{/Shift}Line two');
    expect(sendMessage).not.toHaveBeenCalled();

    await user.type(box, '{Enter}');
    expect(sendMessage).toHaveBeenCalledWith(
      bookingId,
      expect.objectContaining({ body: 'Line one\nLine two' }),
    );
  });

  it('offers a retry after a failure and reuses the same client id, so no copy is created', async () => {
    const user = userEvent.setup();
    vi.mocked(sendMessage)
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementationOnce(echoSaved('m3'));
    await openChat();

    await user.type(screen.getByLabelText('Message'), 'Hello again');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not sent.');

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Hello again')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByText('Hello again')).toHaveLength(1);

    const [firstCall, secondCall] = vi.mocked(sendMessage).mock.calls;
    expect(secondCall?.[1].clientMessageId).toBe(firstCall?.[1].clientMessageId);
    expect(secondCall?.[1].body).toBe('Hello again');
  });
});

describe('BookingChat live updates', () => {
  it('adds a message pushed by Pusher without a reload', async () => {
    await openChat();

    emit('message:new', message('m9', 'mentor-id', 'See you at 18:00', '2030-01-01T10:05:00Z'));

    expect(await screen.findByText('See you at 18:00')).toBeVisible();
    expect(fetchMessages).toHaveBeenCalledTimes(1);
  });

  it('ignores a pushed message it already has', async () => {
    await openChat();
    const pushed = message('m9', 'mentor-id', 'See you at 18:00', '2030-01-01T10:05:00Z');

    emit('message:new', pushed);
    emit('message:new', pushed);

    expect(await screen.findAllByText('See you at 18:00')).toHaveLength(1);
  });

  it('reloads the history when a subscription succeeds, to fill any gap', async () => {
    await openChat();
    vi.mocked(fetchMessages).mockResolvedValue(
      loaded([
        ...history,
        message('m8', 'mentor-id', 'Sent while you were offline', '2030-01-01T10:04:00Z'),
      ]),
    );

    emit('pusher:subscription_succeeded');

    expect(await screen.findByText('Sent while you were offline')).toBeVisible();
  });

  it('keeps the history and warns when live updates are unavailable', async () => {
    await openChat();

    emit('pusher:subscription_error');

    expect(await screen.findByText(/Live updates are unavailable/)).toBeVisible();
    expect(screen.getByText('Can we start with recursion?')).toBeVisible();
  });

  it('still works, without live updates, when no Pusher key is configured', async () => {
    pusher.configured = false;
    await openChat();

    expect(pusher.subscribe).not.toHaveBeenCalled();
    expect(screen.getByText('Can we start with recursion?')).toBeVisible();
    expect(screen.getByText(/Live updates are unavailable/)).toBeVisible();
  });

  it('leaves the channel when the chat closes', async () => {
    const { unmount } = render(<BookingChat bookingId={bookingId} currentUserId={me} />);
    await screen.findByLabelText('Message');
    unmount();
    expect(pusher.unsubscribe).toHaveBeenCalledWith('private-booking-booking-1');
  });
});

describe('BookingChat after the session ends', () => {
  it('keeps the history readable and replaces the send form with a notice', async () => {
    vi.mocked(fetchMessages).mockResolvedValue(loaded(history, false));
    render(<BookingChat bookingId={bookingId} currentUserId={me} />);

    expect(
      await screen.findByText(/This session has ended, so you can no longer send/),
    ).toBeVisible();
    expect(screen.getByText('Can we start with recursion?')).toBeVisible();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
  });

  it('shows the notice, without a retry, when the server refuses a send as closed', async () => {
    const user = userEvent.setup();
    vi.mocked(sendMessage).mockRejectedValue(
      new ApiError(409, 'This session has ended.', 'chat_closed'),
    );
    await openChat();

    await user.type(screen.getByLabelText('Message'), 'One more thing');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText(/This session has ended, so you can no longer send/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.queryByText('One more thing')).not.toBeInTheDocument();
  });

  it('closes the chat when the end time passes while the page is open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      vi.setSystemTime(new Date('2030-12-31T10:00:00Z'));
      vi.mocked(fetchMessages).mockResolvedValue(loaded(history));
      render(<BookingChat bookingId={bookingId} currentUserId={me} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByLabelText('Message')).toBeInTheDocument();

      // endsAt is 2031-01-01T11:00:00Z, about 25 hours away.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(26 * 60 * 60 * 1000);
      });

      expect(screen.getByText(/This session has ended, so you can no longer send/)).toBeVisible();
      expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchConversations, fetchMessages } from '@/api/chat';
import type { Conversation } from '@/api/chat';
import type { AuthContextValue } from '@/auth/authContext';
import MessagesPage from '@/pages/dashboard/MessagesPage';
import { renderWithProviders } from '../support/render';

vi.mock('@/api/chat', () => ({
  fetchConversations: vi.fn(),
  fetchMessages: vi.fn(),
  sendMessage: vi.fn(),
}));
// No live connection in these tests: the chat then loads its history over the API only.
vi.mock('@/lib/pusher', () => ({
  MESSAGE_EVENT: 'message:new',
  channelForBooking: (id: string) => `private-booking-${id}`,
  getSocketId: () => undefined,
  isPusherConfigured: () => false,
  getPusher: () => {
    throw new Error('Pusher must not be used when it is not configured');
  },
}));

const me = 'user-1';

const authValue: AuthContextValue = {
  user: {
    id: me,
    username: 'Gustavo',
    email: 'gustavo@example.com',
    isStudent: true,
    isMentor: false,
    isAdmin: false,
    onboardingFinished: true,
  },
  loading: false,
  refresh: vi.fn(),
  login: vi.fn(),
  registerStudent: vi.fn(),
  registerMentor: vi.fn(),
  logout: vi.fn(),
};

const upcoming: Conversation = {
  bookingId: 'b-upcoming',
  title: 'Object-Oriented Design',
  otherName: 'Diogo Brandão',
  scheduledAt: '2031-01-01T10:00:00Z',
  endsAt: '2031-01-01T11:00:00Z',
  isOpen: true,
  lastMessage: { body: 'See you tomorrow', senderId: me, createdAt: '2030-12-30T10:00:00Z' },
};

const finished: Conversation = {
  bookingId: 'b-finished',
  title: 'Databases',
  otherName: 'Ana Silva',
  scheduledAt: '2030-01-01T10:00:00Z',
  endsAt: '2030-01-01T11:00:00Z',
  isOpen: false,
  lastMessage: { body: 'Thanks for the help', senderId: 'ana', createdAt: '2030-01-01T11:30:00Z' },
};

const empty: Conversation = {
  bookingId: 'b-empty',
  title: 'Algorithms',
  otherName: 'Rui Costa',
  scheduledAt: '2031-02-01T10:00:00Z',
  endsAt: '2031-02-01T11:00:00Z',
  isOpen: true,
  lastMessage: null,
};

function renderPage(route: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/dashboard/messages" element={<MessagesPage />} />
      <Route path="/dashboard/messages/:bookingId" element={<MessagesPage />} />
    </Routes>,
    { route, authValue },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchConversations).mockResolvedValue([upcoming, finished, empty]);
  vi.mocked(fetchMessages).mockResolvedValue({
    messages: [],
    chat: { isOpen: true, endsAt: '2031-01-01T11:00:00Z' },
  });
});

describe('Messages inbox', () => {
  it('lists every conversation named after the service and the other person', async () => {
    renderPage('/dashboard/messages');

    const list = await screen.findByRole('list', { name: 'Conversations' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Object-Oriented Design - Diogo Brandão')).toBeVisible();
    expect(within(rows[1]).getByText('Databases - Ana Silva')).toBeVisible();
    expect(screen.getByText('Select a conversation to read it.')).toBeInTheDocument();
  });

  it('previews the last message, prefixing your own, and marks sessions that ended', async () => {
    renderPage('/dashboard/messages');

    expect(await screen.findByText('You: See you tomorrow')).toBeVisible();
    expect(screen.getByText('Thanks for the help')).toBeVisible();
    expect(screen.getByText('No messages yet')).toBeVisible();
    expect(screen.getAllByText('Session ended')).toHaveLength(1);
  });

  it('explains the empty inbox', async () => {
    vi.mocked(fetchConversations).mockResolvedValue([]);
    renderPage('/dashboard/messages');
    expect(await screen.findByText(/No conversations yet/)).toBeVisible();
  });

  it('shows an error when the conversations cannot be loaded', async () => {
    vi.mocked(fetchConversations).mockRejectedValue(new Error('offline'));
    renderPage('/dashboard/messages');
    expect(await screen.findByText(/Could not load your conversations/)).toBeVisible();
  });

  it('opens a conversation that is still open with the send box', async () => {
    renderPage('/dashboard/messages/b-upcoming');

    expect(await screen.findByLabelText('Message')).toBeVisible();
    expect(fetchMessages).toHaveBeenCalledWith('b-upcoming');
    const pane = screen.getByRole('region', { name: 'Conversation' });
    expect(await within(pane).findByText('Object-Oriented Design - Diogo Brandão')).toBeVisible();
  });

  it('opens a finished conversation read-only with the warning at the bottom', async () => {
    vi.mocked(fetchMessages).mockResolvedValue({
      messages: [
        {
          id: 'm1',
          bookingId: 'b-finished',
          senderId: 'ana',
          clientMessageId: 'c1',
          body: 'Thanks for the help',
          createdAt: '2030-01-01T11:30:00Z',
        },
      ],
      chat: { isOpen: false, endsAt: '2030-01-01T11:00:00Z' },
    });
    renderPage('/dashboard/messages/b-finished');

    expect(
      await screen.findByText(/This session has ended, so you can no longer send/),
    ).toBeVisible();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
    const pane = screen.getByRole('region', { name: 'Conversation' });
    expect(await within(pane).findByText('Thanks for the help')).toBeVisible();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { apiGet, ApiError } from '@/api/client';
import { AuthProvider } from '@/auth/AuthProvider';
import { RequireAuth } from '@/layouts/RequireAuth';
import { disconnectPusher } from '@/lib/pusher';
import { onSessionEnded, sessionEndReasonFor } from '@/lib/sessionEvents';
import LoginPage from '@/pages/auth/LoginPage';

vi.mock('@/lib/pusher', () => ({ disconnectPusher: vi.fn() }));

const me = {
  id: 'user-1',
  username: 'Carlos Mendes',
  email: 'carlos@example.com',
  isStudent: true,
  isMentor: false,
  isAdmin: false,
  onboardingFinished: false,
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const errorBody = (code: string) => ({ error: { code, message: `error ${code}` } });

/** Answers /api/me with `meResponse` and /api/thing with `thingResponse`. */
function mockFetch(meResponse: () => Response, thingResponse: () => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url === '/api/me' ? meResponse() : thingResponse())),
  );
}

/** A protected page whose button makes one API call, like any page of the app. */
function ProtectedPage() {
  return (
    <button type="button" onClick={() => apiGet('/api/thing').catch(() => {})}>
      Load
    </button>
  );
}

function open(initialEntry = '/dashboard') {
  const router = createMemoryRouter(
    [
      {
        path: '/dashboard',
        element: (
          <RequireAuth>
            <ProtectedPage />
          </RequireAuth>
        ),
      },
      { path: '/login', element: <LoginPage /> },
    ],
    { initialEntries: [initialEntry] },
  );
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

beforeEach(() => {
  vi.mocked(disconnectPusher).mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sessionEndReasonFor', () => {
  it('maps banned and unauthenticated to a session end, and nothing else', () => {
    expect(sessionEndReasonFor('banned')).toBe('banned');
    expect(sessionEndReasonFor('unauthenticated')).toBe('expired');
    for (const code of ['not_an_admin', 'invalid_credentials', 'validation_error', 'unknown']) {
      expect(sessionEndReasonFor(code)).toBeNull();
    }
  });
});

describe('api client', () => {
  it.each([
    [403, 'banned', 'banned'],
    [401, 'unauthenticated', 'expired'],
  ])(
    'reports a session end for %i %s and still throws the ApiError',
    async (status, code, reason) => {
      mockFetch(
        () => json(200, { user: me }),
        () => json(status, errorBody(code)),
      );
      const listener = vi.fn();
      const unsubscribe = onSessionEnded(listener);

      const error = await apiGet('/api/thing').catch((caught: unknown) => caught);
      unsubscribe();

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe(code);
      expect(listener).toHaveBeenCalledExactlyOnceWith(reason);
    },
  );

  it.each([
    [403, 'not_an_admin'],
    [401, 'invalid_credentials'],
    [400, 'validation_error'],
    [500, 'internal_error'],
  ])('does not report a session end for %i %s', async (status, code) => {
    mockFetch(
      () => json(200, { user: me }),
      () => json(status, errorBody(code)),
    );
    const listener = vi.fn();
    const unsubscribe = onSessionEnded(listener);
    await apiGet('/api/thing').catch(() => {});
    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('open tab of a user whose session ends', () => {
  it('redirects a banned user to login with the reason and disconnects Pusher', async () => {
    const user = userEvent.setup();
    mockFetch(
      () => json(200, { user: me }),
      () => json(403, errorBody('banned')),
    );
    const router = open();

    await user.click(await screen.findByRole('button', { name: 'Load' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get('next')).toBe('/dashboard');
    expect(params.get('reason')).toBe('banned');
    expect(await screen.findByRole('status')).toHaveTextContent('Your account has been banned');
    expect(disconnectPusher).toHaveBeenCalledTimes(1);
  });

  it('redirects with reason=expired when the session is no longer valid', async () => {
    const user = userEvent.setup();
    mockFetch(
      () => json(200, { user: me }),
      () => json(401, errorBody('unauthenticated')),
    );
    const router = open();

    await user.click(await screen.findByRole('button', { name: 'Load' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.search).get('reason')).toBe('expired');
    expect(await screen.findByRole('status')).toHaveTextContent('Your session ended');
  });

  it('stays on the page for errors that do not end the session', async () => {
    const user = userEvent.setup();
    mockFetch(
      () => json(200, { user: me }),
      () => json(403, errorBody('not_an_admin')),
    );
    const router = open();

    await user.click(await screen.findByRole('button', { name: 'Load' }));

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/thing', expect.anything()));
    expect(router.state.location.pathname).toBe('/dashboard');
    expect(disconnectPusher).not.toHaveBeenCalled();
  });

  it('sends a visitor who was never logged in to login without a reason or note', async () => {
    mockFetch(
      () => json(401, errorBody('unauthenticated')),
      () => json(200, {}),
    );
    const router = open();

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.search).get('reason')).toBeNull();
    await screen.findByRole('heading', { name: 'Log in' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(disconnectPusher).not.toHaveBeenCalled();
  });
});

import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';

/**
 * Sends logged-out visitors to login, remembering the page they wanted.
 * Waits for the first `/api/me` check so a logged-in user isn't bounced.
 * When the server ended the session (banned, expired), `reason` tells the login page why.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { user, loading, sessionEndReason } = useAuth();

  if (loading) return null;

  if (!user) {
    const next = `${location.pathname}${location.search}${location.hash}`;
    const reason = sessionEndReason ? `&reason=${sessionEndReason}` : '';
    return <Navigate to={`/login?next=${encodeURIComponent(next)}${reason}`} replace />;
  }

  return children;
}

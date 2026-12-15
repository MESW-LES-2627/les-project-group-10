/**
 * Why the server ended a session: the account was banned, or the session is no longer valid
 * (expired cookie, deleted account). Shown on the login page as `?reason=`.
 */
export type SessionEndReason = 'banned' | 'expired';

type Listener = (reason: SessionEndReason) => void;

const listeners = new Set<Listener>();

/**
 * Maps a backend error code to a session end. Only these two codes mean "this session is no
 * longer usable": `not_an_admin`, `invalid_credentials` and validation errors must not log
 * anyone out.
 */
export function sessionEndReasonFor(code: string): SessionEndReason | null {
  if (code === 'banned') return 'banned';
  if (code === 'unauthenticated') return 'expired';
  return null;
}

/** Subscribes to session ends. Returns the function that unsubscribes. */
export function onSessionEnded(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called by the API client when a response says the session ended. */
export function reportSessionEnded(reason: SessionEndReason): void {
  for (const listener of listeners) listener(reason);
}

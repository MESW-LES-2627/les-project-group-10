import { useCallback, useEffect, useRef } from 'react';

/**
 * Runs an action after a pause, starting the pause again if another action is scheduled first
 * (a debounce). A pending action is dropped when the component goes away.
 */
export function useDelayedAction(delayMs: number) {
  const timer = useRef<number | undefined>(undefined);

  const cancel = useCallback(() => window.clearTimeout(timer.current), []);
  const schedule = useCallback(
    (action: () => void) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(action, delayMs);
    },
    [delayMs],
  );
  useEffect(() => cancel, [cancel]);

  return { schedule, cancel };
}

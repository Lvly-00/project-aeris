import { useEffect, useState } from 'react';

/**
 * Whole seconds left until an absolute deadline (ms since epoch).
 *
 * Like the code-expiry clock, this recalculates from `Date.now()` instead of
 * decrementing a counter, so a throttled tab shows the correct number as soon
 * as it is visible again.
 */
export function useRetryCountdown(deadline: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (deadline === null) return;

    const refresh = () => setNow(Date.now());
    refresh();

    const interval = setInterval(refresh, 1000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [deadline]);

  if (deadline === null) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

import type { VerificationTimings } from '../../types';
import { secondsUntil } from './verificationMeta';

/**
 * Counts down to the backend's absolute deadlines.
 *
 * A plain decrementing `setInterval` drifts when a tab is throttled: the
 * browser may skip ticks, so the number on screen no longer matches the
 * server-side expiry. Here the interval only refreshes the display; the value
 * is always recalculated from `Date.now()`, and tab focus/visibility forces an
 * immediate recalculation.
 */
export function useVerificationTimers(
  enabled: boolean,
  timings: VerificationTimings | null,
  setTimings: Dispatch<SetStateAction<VerificationTimings | null>>,
) {
  const [, forceRefresh] = useState(0);

  useEffect(() => {
    if (!enabled) return;

    const refresh = () => forceRefresh((tick) => tick + 1);
    const onVisibilityChange = () => {
      if (!document.hidden) refresh();
    };
    const interval = setInterval(refresh, 1000);

    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled]);

  const expirySeconds = secondsUntil(timings?.expires_at);
  const resendSeconds = secondsUntil(timings?.resend_available_at);

  return {
    countdown: expirySeconds ?? 0,
    resendTimer: resendSeconds ?? 0,
    hasTimings: expirySeconds !== null && resendSeconds !== null,
    setTimings,
  };
}

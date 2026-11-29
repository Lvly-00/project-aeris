/** Shared copy and helpers for the verification-code flow. */

import type { VerificationTimings } from '../../types';

/** mm:ss for the code's remaining lifetime. */
export function formatClock(totalSeconds: number) {
  const safe = Math.max(totalSeconds, 0);
  const minutes = Math.floor(safe / 60).toString().padStart(2, '0');
  const seconds = (safe % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

/** Matches the backend's per-code attempt budget. */
export const MAX_VERIFICATION_ATTEMPTS = 5;

/** Shared verification copy, mirrored in accounts/views.py. */
export const VERIFICATION_CODE_INVALID_MESSAGE = 'The verification code is invalid. Please try again.';
export const VERIFICATION_CODE_EXPIRED_MESSAGE = (
  'This verification code has expired. Request a new code to continue.'
);
/** Mirrors the backend's retry window for exhausted codes and rate limits. */
export const VERIFICATION_RETRY_SECONDS = 60;
export const VERIFICATION_ATTEMPTS_RETRY_MESSAGE = (
  'Too many verification attempts. Please try again in {seconds} seconds.'
);

/** The server supplies the seconds; the UI refreshes this text every tick. */
export function formatRetryMessage(seconds: number): string {
  return VERIFICATION_ATTEMPTS_RETRY_MESSAGE.replace(
    '{seconds}',
    String(Math.max(0, Math.floor(seconds))),
  );
}

/**
 * Pulls the absolute deadlines out of an API response body. Returns `null`
 * when the backend omitted them — the UI must then show an expired state
 * instead of inventing a client-side lifetime.
 */
export function getVerificationTimings(payload: unknown): VerificationTimings | null {
  if (!payload || typeof payload !== 'object') return null;
  const { expires_at, resend_available_at } = payload as Record<string, unknown>;
  if (typeof expires_at !== 'string' || typeof resend_available_at !== 'string') {
    return null;
  }
  return { expires_at, resend_available_at };
}

/** Whole seconds left until a server timestamp; `null` means unknown. */
export function secondsUntil(timestamp: string | null | undefined): number | null {
  if (!timestamp) return null;
  const deadline = new Date(timestamp).getTime();
  if (!Number.isFinite(deadline)) return null;
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

/** Keeps most of the address private while still being recognisable. */
export function maskEmail(value: string) {
  if (!value) return '';
  const [name, domain] = value.split('@');
  return `${name.substring(0, 2)}${'*'.repeat(8)}@${domain}`;
}

/**
 * Keeps the last remaining-attempt count for a verification code.
 *
 * The backend owns the real counter, but the count shown in the UI used to be
 * recreated at 5 every time the page remounted or the modal reopened, so a
 * person who had already spent tries saw a number that no longer matched the
 * server. Persisting it per code keeps the display stable; only a newly issued
 * code starts a fresh budget.
 */

import { MAX_VERIFICATION_ATTEMPTS } from './verificationMeta';

const STORAGE_PREFIX = 'aeris-verification-attempts:';

type StoredAttempts = {
  expiresAt: string | null;
  remaining: number;
};

function clamp(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return MAX_VERIFICATION_ATTEMPTS;
  }
  return Math.min(MAX_VERIFICATION_ATTEMPTS, Math.max(0, Math.floor(value)));
}

function read(key: string): StoredAttempts | null {
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAttempts>;
    if (typeof parsed.remaining !== 'number') return null;
    return {
      remaining: clamp(parsed.remaining),
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : null,
    };
  } catch {
    return null;
  }
}

function write(key: string, value: StoredAttempts): void {
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Storage can be blocked (private mode); React state still holds the value.
  }
}

/**
 * Restore the last count for this code. A different expiry means a genuinely
 * new code was issued, so that code gets a fresh budget instead of inheriting
 * the old number.
 */
export function loadAttemptsRemaining(key: string, expiresAt?: string | null): number {
  const saved = read(key);
  if (!saved) return MAX_VERIFICATION_ATTEMPTS;
  if (expiresAt && saved.expiresAt !== expiresAt) return MAX_VERIFICATION_ATTEMPTS;
  return saved.remaining;
}

/** Remember the count returned by the API for the current code. */
export function saveAttemptsRemaining(
  key: string,
  remaining: number,
  expiresAt?: string | null,
): void {
  write(key, { remaining: clamp(remaining), expiresAt: expiresAt ?? null });
}

/** A resend (or any fresh issuance) resets the budget and its deadline. */
export function resetAttemptsRemaining(
  key: string,
  expiresAt?: string | null,
): number {
  const remaining = MAX_VERIFICATION_ATTEMPTS;
  write(key, { remaining, expiresAt: expiresAt ?? null });
  return remaining;
}

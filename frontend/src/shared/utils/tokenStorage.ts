/**
 * In-memory access token storage (NFR-LG-002).
 *
 * - The refresh token is now an HttpOnly cookie owned by the backend, so it
 *   is never visible to (or writable by) JavaScript.
 * - The access token lives only in this module-level variable. It disappears
 *   on a full page reload, where a silent cookie refresh restores the session.
 *   Nothing token-related is ever written to localStorage/sessionStorage.
 */

const SESSION_HINT_KEY = 'aeris_has_session';
const SESSION_HINT_COOKIE = 'aeris_has_session=';

let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string): void {
  accessToken = token;
}

/** Readable hint (no secret) so we can skip a pointless refresh call when the
 *  user definitely has no session. The backend also sets a same-named cookie;
 *  we mirror it in localStorage for the case where cookies are not readable. */
export function hasSessionHint(): boolean {
  if (typeof document !== 'undefined' && document.cookie.includes(`${SESSION_HINT_COOKIE}1`)) {
    return true;
  }
  const v = localStorage.getItem(SESSION_HINT_KEY);
  if (v === '1') return true;
  if (v === '0') return false;
  // Unknown (pre-migration / storage cleared). Attempt restore once so an
  // existing session is not lost; the outcome will be recorded.
  return true;
}

export function markSession(): void {
  localStorage.setItem(SESSION_HINT_KEY, '1');
}

export function markNoSession(): void {
  localStorage.setItem(SESSION_HINT_KEY, '0');
}

/** Drops the in-memory token and any non-auth view preference on sign-out. */
export function clearTokens(): void {
  accessToken = null;
  markNoSession();
  localStorage.removeItem('viewMode');
}

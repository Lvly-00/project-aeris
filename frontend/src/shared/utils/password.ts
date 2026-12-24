/**
 * Shared password security rules (FR-PP-005).
 * Mirrors the Django-side ComplexityPasswordValidator so the UI surfaces the
 * exact same requirements before the backend rejects the request.
 */

import { authAPI } from '../services/api';

export const PASSWORD_MIN_LENGTH = 8;

/**
 * Project-specific common-password blocklist.
 *
 * The canonical list lives on the backend (`DISALLOWED_COMMON_PASSWORDS`) and
 * is fetched once at app startup via /accounts/password-policy/. Keeping a
 * local copy here is what caused the two lists to drift before, so there is
 * intentionally no hardcoded list in the frontend.
 */
let commonPasswords = new Set<string>();

export function setCommonPasswords(passwords: Iterable<string>): void {
  commonPasswords = new Set(
    Array.from(passwords, (entry) => String(entry).trim().toLowerCase()).filter(Boolean),
  );
}

/**
 * Fetch the blocklist from the backend. Called during boot; on failure the
 * local set stays empty and the server still enforces the rule on submit.
 */
export async function loadPasswordPolicy(): Promise<void> {
  try {
    const res = await authAPI.getPasswordPolicy();
    const list = res.data?.common_passwords;
    if (Array.isArray(list)) setCommonPasswords(list);
  } catch {
    /* backend unreachable — server-side validation remains authoritative */
  }
}

export interface PasswordCheck {
  label: string;
  ok: boolean;
}

export function isCommonPassword(password: string): boolean {
  return commonPasswords.has((password || '').toLowerCase());
}

export function getPasswordChecks(password: string): PasswordCheck[] {
  const value = password || '';
  return [
    { label: 'At least 8 characters', ok: value.length >= PASSWORD_MIN_LENGTH },
    { label: 'One uppercase letter', ok: /[A-Z]/.test(value) },
    { label: 'One lowercase letter', ok: /[a-z]/.test(value) },
    { label: 'One number', ok: /\d/.test(value) },
    { label: 'One special character', ok: /[^A-Za-z0-9]/.test(value) },
    { label: 'Not a commonly used password', ok: !isCommonPassword(value) },
  ];
}

export type PasswordStrength = 'Weak' | 'Fair' | 'Strong';

export function getPasswordStrength(password: string): PasswordStrength {
  const value = password || '';

  if (!value || isCommonPassword(value)) return 'Weak';
  if (value.length < PASSWORD_MIN_LENGTH) return 'Weak';

  const variety = [/[A-Z]/, /[a-z]/, /\d/, /[^A-Za-z0-9]/]
    .filter((re) => re.test(value)).length;

  let score = value.length >= 12 ? 2 : 1;
  score += variety; // 0..4 → total 1..6

  if (score <= 2) return 'Weak';
  if (score <= 4) return 'Fair';
  return 'Strong';
}

/**
 * Returns an error message when the password does not meet every requirement,
 * or `null` when it is acceptable.
 */
export function validatePassword(password: string): string | null {
  if (!password || !password.trim()) return 'Password is required.';
  if (isCommonPassword(password)) {
    return 'This password is too common. Please choose a stronger one.';
  }
  const failed = getPasswordChecks(password).find((c) => !c.ok);
  return failed ? failed.label : null;
}
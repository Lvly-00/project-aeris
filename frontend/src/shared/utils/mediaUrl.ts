/**
 * Resolves backend-relative media paths into absolute URLs.
 *
 * Login/register/2FA payloads used to serialize ImageFields without a request
 * context, producing relative `/media/...` paths that fail to load against
 * the Vite origin. New payloads carry absolute URLs, but this keeps any
 * stale value working.
 */
export function resolveMediaUrl(src?: string | null): string | undefined {
  if (!src) return undefined;
  // Already absolute
  if (/^https?:\/\//i.test(src)) return src;
  const rawBackend = ((import.meta.env.VITE_BACKEND_URL as string | undefined) || '').trim();
  const normalizedBackend =
    rawBackend === '/' || rawBackend === 'same-origin' ? '' : rawBackend.replace(/\/+$/, '');
  const rawWs = (import.meta.env.VITE_WS_BACKEND_URL as string | undefined) || '';
  const wsOrigin = rawWs.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:').replace(/\/+$/, '');
  // VITE_BACKEND_URL may be empty when /api is same-origin proxied through Vercel;
  // media/stream files still live on the real backend.
  const base = normalizedBackend || wsOrigin || 'http://localhost:8000';
  // Media is served from the server root, so drop any API path (".../api").
  const origin = base.replace(/\/api$/, '');
  // Absolute path: prepend backend origin
  if (src.startsWith('/')) return `${origin}${src}`;
  // Relative path like "media/evidence/..." — add a leading slash then prepend
  return `${origin}/${src}`;
}
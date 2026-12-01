/**
 * Same-origin API proxy for the Vercel-hosted SPA.
 *
 * The browser calls /api/* on the Vercel domain, so the HttpOnly refresh
 * cookie is first-party and survives page reloads even when third-party
 * cookies are blocked. Vercel rewrites /api/* to this static function and
 * passes the original path in __api_path, because the nested catch-all route
 * is not reliably matched for multi-segment API paths.
 *
 * Required Vercel env var (Production scope):
 *   API_PROXY_TARGET=https://project-aeris-09w4.onrender.com
 *
 * For a separate staging Vercel project, set the equivalent staging URL.
 */

export const config = {
  runtime: 'nodejs',
  maxDuration: 30,
};

const PATH_PARAM = '__api_path';

// Headers that must not be copied between the browser and the backend.
const HOP_BY_HOP = new Set([
  'accept-encoding', // fetch() transparently decompresses the upstream body
  'connection',
  'content-encoding',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function getTargetBase() {
  const raw = (process.env.API_PROXY_TARGET || '').trim();
  return raw.replace(/\/+$/, '').replace(/\/api$/, '');
}

/**
 * Make backend-issued cookies work on the proxied same-origin domain.
 *
 * The backend sets SameSite=None (required for cross-site requests). Because
 * the Vercel proxy makes all /api/* calls same-origin, we rewrite to
 * SameSite=Strict so the cookie is sent on every request — including
 * background fetch() calls like the token refresh. SameSite=Lax would NOT
 * work here because Lax only covers top-level navigations, not XHR/fetch.
 */
function rewriteSetCookie(cookie) {
  return cookie.replace(/(;\s*SameSite=)none/i, '$1Strict');
}

function errorResponse(message, status = 502) {
  return Response.json(
    { detail: message },
    { status, headers: { 'cache-control': 'no-store' } }
  );
}

function safeOutboundHeaders(requestHeaders) {
  const headers = new Headers();
  for (const [key, value] of requestHeaders.entries()) {
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    headers.append(key, value);
  }
  // Django expects forwarded HTTPS from a TLS-terminating proxy.
  if (!headers.has('x-forwarded-proto')) {
    headers.set('x-forwarded-proto', 'https');
  }
  return headers;
}

function getApiPath(incoming) {
  const rewritten = incoming.searchParams.get(PATH_PARAM);
  if (rewritten !== null) {
    return `/api/${rewritten.replace(/^\/+/, '')}`;
  }
  return incoming.pathname;
}

async function proxy(request) {
  const targetBase = getTargetBase();
  if (!targetBase || targetBase === 'same-origin') {
    return errorResponse(
      'API proxy target is not configured. Set API_PROXY_TARGET on the Vercel project.',
      500
    );
  }

  const incoming = new URL(request.url);
  const method = (request.method || 'GET').toUpperCase();

  // Django/DRF routes are canonical with a trailing slash. Normalising here
  // keeps the upstream request consistent regardless of Vercel's slash
  // handling.
  const rawPath = getApiPath(incoming);
  const pathname = rawPath.endsWith('/') ? rawPath : `${rawPath}/`;

  // The rewrite adds __api_path; strip it before forwarding the real query.
  const outgoingSearch = new URLSearchParams(incoming.search);
  outgoingSearch.delete(PATH_PARAM);
  const search = outgoingSearch.toString();
  const targetUrl = `${targetBase}${pathname}${search ? `?${search}` : ''}`;

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers: safeOutboundHeaders(request.headers),
      body: method === 'GET' || method === 'HEAD'
        ? undefined
        : await request.arrayBuffer(),
      redirect: 'manual',
      signal: request.signal,
    });

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (HOP_BY_HOP.has(lower) || lower === 'set-cookie') return;
      responseHeaders.append(key, value);
    });

    // getSetCookie() preserves multiple Set-Cookie headers, which a plain
    // Headers iteration can collapse. This is required for the refresh token
    // plus its remember-me companion cookie.
    const setCookies = upstream.headers.getSetCookie?.() ?? [];
    for (const cookie of setCookies) {
      responseHeaders.append('set-cookie', rewriteSetCookie(cookie));
    }

    responseHeaders.set('cache-control', 'no-store');

    // 204/304 responses must not carry a body.
    const body = upstream.status === 204 || upstream.status === 304
      ? null
      : upstream.body;

    return new Response(body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error('[api-proxy] upstream request failed', error);
    return errorResponse('API proxy request failed.');
  }
}

// Vercel's Web Handler form. A bare default function would be interpreted as
// the legacy Node (req, res) signature, where request.url is relative.
export default { fetch: proxy };

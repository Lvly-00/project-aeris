/**
 * Same-origin API proxy for the Vercel-hosted SPA.
 *
 * Every /api/* request from the browser lands here. This function forwards
 * it to the real Django backend on Render and returns the response intact,
 * including Set-Cookie headers rewritten so the HttpOnly refresh cookie is
 * treated as first-party (same-origin on Vercel).
 *
 * Required Vercel env var (Production scope):
 *   API_PROXY_TARGET=https://project-aeris-09w4.onrender.com
 */

export const config = {
  runtime: 'nodejs',
  maxDuration: 30,
};

// Headers that must not be forwarded between client and backend.
const HOP_BY_HOP = new Set([
  'accept-encoding',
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
 * Rewrite SameSite=None → SameSite=Strict.
 * The backend sets None for cross-site use; since the proxy makes the
 * cookie same-origin on Vercel, Strict is more secure and ensures the
 * cookie is sent on every request including background fetch() calls.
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
  // Tell Django this came over HTTPS.
  if (!headers.has('x-forwarded-proto')) {
    headers.set('x-forwarded-proto', 'https');
  }
  return headers;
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

  // Django requires a trailing slash on every route.
  const pathname = incoming.pathname.endsWith('/')
    ? incoming.pathname
    : `${incoming.pathname}/`;

  const targetUrl = `${targetBase}${pathname}${incoming.search}`;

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

    // getSetCookie() preserves multiple Set-Cookie headers without collapsing
    // them (a plain Headers iteration merges them into one, breaking cookies).
    const setCookies = upstream.headers.getSetCookie?.() ?? [];
    for (const cookie of setCookies) {
      responseHeaders.append('set-cookie', rewriteSetCookie(cookie));
    }

    responseHeaders.set('cache-control', 'no-store');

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

export default { fetch: proxy };

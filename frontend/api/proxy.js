/**
 * Same-origin API proxy for the Vercel-hosted SPA.
 *
 * The browser calls /api/* on the Vercel domain, so the HttpOnly refresh
 * cookie is first-party and survives page reloads even when third-party
 * cookies are blocked. Vercel rewrites /api/* to this static function and
 * passes the original path in __api_path.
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

/** Make backend-issued cookies first-party/same-site friendly. */
function rewriteSetCookie(cookie) {
  return cookie.replace(/(;\s*SameSite=)none/i, '$1Lax');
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
    const clean = rewritten.replace(/^\/+/, '').replace(/\/+$/, '');
    return `/api/${clean}/`;
  }
  const pathname = incoming.pathname.replace(/\/+$/, '');
  return `${pathname}/`;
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
  const pathname = getApiPath(incoming);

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

// Vercel's Web Handler form.
export default { fetch: proxy };

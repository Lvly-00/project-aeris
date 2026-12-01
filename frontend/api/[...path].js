/**
 * Vercel catch-all serverless function — same-origin API proxy.
 *
 * Forwards every /api/* browser request to the Django backend on Render,
 * preserving headers and Set-Cookie so the HttpOnly refresh cookie is
 * first-party on the Vercel domain.
 *
 * Required Vercel env var: API_PROXY_TARGET=https://project-aeris-09w4.onrender.com
 */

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

function rewriteSetCookie(cookie) {
  return cookie.replace(/(;\s*SameSite=)none/i, '$1Strict');
}

export default async function handler(req, res) {
  const targetBase = getTargetBase();
  if (!targetBase) {
    res.status(500).json({ detail: 'API_PROXY_TARGET is not configured.' });
    return;
  }

  // Build the upstream URL — Django needs a trailing slash.
  const pathname = req.url.endsWith('/') ? req.url : `${req.url}/`;
  const targetUrl = `${targetBase}${pathname}`;

  // Forward request headers, dropping hop-by-hop ones.
  const outHeaders = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    outHeaders[key] = value;
  }
  outHeaders['x-forwarded-proto'] = 'https';

  // Read request body for non-GET/HEAD requests.
  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    body = await new Promise((resolve) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => resolve(Buffer.concat(chunks)));
    });
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: outHeaders,
      body: body || undefined,
      redirect: 'manual',
    });

    // Forward status and non-hop-by-hop response headers.
    res.status(upstream.status);
    upstream.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (HOP_BY_HOP.has(lower) || lower === 'set-cookie') return;
      res.setHeader(key, value);
    });

    // Forward Set-Cookie headers, rewriting SameSite=None → Strict.
    const setCookies = upstream.headers.getSetCookie?.() ?? [];
    if (setCookies.length > 0) {
      res.setHeader('set-cookie', setCookies.map(rewriteSetCookie));
    }

    res.setHeader('cache-control', 'no-store');

    if (upstream.status === 204 || upstream.status === 304) {
      res.end();
      return;
    }

    const responseBody = await upstream.arrayBuffer();
    res.end(Buffer.from(responseBody));
  } catch (error) {
    console.error('[api-proxy] upstream request failed', error);
    res.status(502).json({ detail: 'API proxy request failed.' });
  }
}

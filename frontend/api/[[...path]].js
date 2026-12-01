import { Readable } from 'node:stream';

export const config = {
  api: {
    bodyParser: false,
  },
};

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

function getTargetBase() {
  const raw =
    process.env.API_PROXY_TARGET ||
    process.env.VITE_BACKEND_URL ||
    '';
  return raw.replace(/\/$/, '');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function forwardHeaders(req) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (!value) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower)) continue;
    if (lower === 'x-forwarded-host') continue;
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

export default async function handler(req, res) {
  const targetBase = getTargetBase();
  if (!targetBase) {
    res.status(500).json({
      detail:
        'API proxy target is not configured. Set API_PROXY_TARGET on the Vercel project.',
    });
    return;
  }

  const targetUrl = `${targetBase}${req.url || '/api'}`;
  const method = (req.method || 'GET').toUpperCase();
  const headers = forwardHeaders(req);

  try {
    const body =
      method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);

    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: 'manual',
    });

    res.status(upstream.status);

    // Pass headers through, including multiple set-cookie values.
    const getSetCookie = upstream.headers.getSetCookie?.bind(upstream.headers);
    const setCookies = getSetCookie ? getSetCookie() : [];
    upstream.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'set-cookie') return;
      res.setHeader(key, value);
    });
    if (setCookies.length > 0) {
      res.setHeader('set-cookie', setCookies);
    } else {
      const single = upstream.headers.get('set-cookie');
      if (single) res.setHeader('set-cookie', single);
    }

    if (upstream.body) {
      Readable.fromWeb(upstream.body).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    console.error('[api-proxy] upstream request failed', error);
    res.status(502).json({ detail: 'API proxy request failed.' });
  }
}

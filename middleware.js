// Proxies Clerk Frontend API through /__clerk (required on *.vercel.app).
// Mirrors @clerk/backend clerkFrontendApiProxy — no DNS for vercel.app.
// See https://clerk.com/docs/guides/dashboard/dns-domains/proxy-fapi

export const config = {
  matcher: '/__clerk/:path*',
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
]);
const STRIP_RESPONSE = new Set(['content-encoding', 'content-length']);
const FAPI = 'https://frontend-api.clerk.dev';

function clientIp(request) {
  return (
    request.headers.get('x-real-ip') ||
    request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    ''
  );
}

function publicOrigin(request, url) {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (proto && host) return `${proto}://${host}`;
  return url.origin;
}

export default async function middleware(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': new URL(request.url).origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers':
          request.headers.get('access-control-request-headers') || '*',
      },
    });
  }

  const secret = process.env.CLERK_SECRET_KEY;
  if (!secret) {
    return new Response(JSON.stringify({ error: 'CLERK_SECRET_KEY missing' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  const incoming = new URL(request.url);
  const origin = publicOrigin(request, incoming);

  // OAuth failed at Google→Clerk callback: don't leave users on raw JSON
  // (Chrome shows that as chromewebdata + confusing extension errors).
  if (
    incoming.pathname === '/__clerk/v1/oauth_callback' &&
    incoming.searchParams.get('err_code')
  ) {
    const err = incoming.searchParams.get('err_code');
    const destHome = new URL('/', origin);
    destHome.searchParams.set('auth_error', err);
    return Response.redirect(destHome.toString(), 302);
  }

  const path = incoming.pathname.replace(/^\/__clerk/, '') || '/';
  const dest = new URL(path + incoming.search, FAPI);
  const proxyUrl = `${origin}/__clerk`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (!HOP_BY_HOP.has(lower)) headers.set(key, value);
  });
  headers.set('Clerk-Proxy-Url', proxyUrl);
  headers.set('Clerk-Secret-Key', secret);
  headers.set('Host', new URL(FAPI).host);
  headers.set('Accept-Encoding', 'identity');
  headers.set('X-Forwarded-Host', incoming.host);
  headers.set('X-Forwarded-Proto', incoming.protocol.replace(':', ''));
  const ip = clientIp(request);
  if (ip) headers.set('X-Forwarded-For', ip);

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.body) {
    init.body = request.body;
    init.duplex = 'half';
  }

  let upstream;
  try {
    upstream = await fetch(dest, init);
  } catch (err) {
    return new Response(
      JSON.stringify({
        errors: [{ code: 'proxy_request_failed', message: String(err?.message || err) }],
      }),
      { status: 502, headers: { 'content-type': 'application/json' } },
    );
  }

  const outHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || STRIP_RESPONSE.has(lower)) return;
    if (lower === 'set-cookie') outHeaders.append(key, value);
    else outHeaders.set(key, value);
  });

  const location = upstream.headers.get('location');
  if (location) {
    try {
      const loc = new URL(location, FAPI);
      // Failed OAuth callbacks redirect to err_code on FAPI — send users home instead.
      if (
        loc.pathname.replace(/\/$/, '') === '/v1/oauth_callback' &&
        loc.searchParams.get('err_code')
      ) {
        const destHome = new URL('/', origin);
        destHome.searchParams.set('auth_error', loc.searchParams.get('err_code'));
        outHeaders.set('Location', destHome.toString());
      } else if (loc.host === new URL(FAPI).host) {
        outHeaders.set('Location', `${proxyUrl}${loc.pathname}${loc.search}${loc.hash}`);
      }
    } catch {
      /* keep upstream Location */
    }
  }

  outHeaders.set('Access-Control-Allow-Origin', origin);
  outHeaders.set('Access-Control-Allow-Credentials', 'true');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders,
  });
}

// Proxies Clerk Frontend API through /__clerk (required on *.vercel.app).
// See https://clerk.com/docs/guides/dashboard/dns-domains/proxy-fapi

export const config = {
  matcher: '/__clerk/:path*',
};

export default async function middleware(request) {
  const incoming = new URL(request.url);
  const path = incoming.pathname.replace(/^\/__clerk/, '') || '/';
  const dest = new URL(path + incoming.search, 'https://frontend-api.clerk.dev');

  const secret = process.env.CLERK_SECRET_KEY;
  if (!secret) {
    return new Response(JSON.stringify({ error: 'CLERK_SECRET_KEY missing' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  const headers = new Headers(request.headers);
  headers.set('Clerk-Proxy-Url', `${incoming.origin}/__clerk`);
  headers.set('Clerk-Secret-Key', secret);
  const forwarded = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
  headers.set('X-Forwarded-For', forwarded.split(',')[0].trim() || '0.0.0.0');
  // Avoid leaking hop-by-hop headers
  headers.delete('host');
  headers.delete('connection');

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
    init.duplex = 'half';
  }

  const upstream = await fetch(dest, init);
  const outHeaders = new Headers(upstream.headers);
  outHeaders.set('Access-Control-Allow-Origin', incoming.origin);
  outHeaders.set('Access-Control-Allow-Credentials', 'true');
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders,
  });
}

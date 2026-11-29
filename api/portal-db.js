// Proxies portal document ops to the Supabase Edge Function after verifying Clerk.
import { createClerkClient, verifyToken } from '@clerk/backend';

const OWNER_EMAILS = ['ingagewithzenith@gmail.com', 'ebnazmul06@gmail.com'];
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://cxirohonyuudtkjogger.supabase.co';
const EDGE_URL = process.env.PORTAL_EDGE_URL || `${SUPABASE_URL}/functions/v1/portal-db`;
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_RpbY93CvwkC9QLibQ6SVXQ_2MCLPeMR';

function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return {};
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  try {
    const auth = String(req.headers.authorization || '');
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    if (!token) return res.status(401).json({ error: 'Not signed in' });

    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) return res.status(500).json({ error: 'CLERK_SECRET_KEY missing in Vercel env' });
    const internal = process.env.PORTAL_INTERNAL_SECRET;
    if (!internal) return res.status(500).json({ error: 'PORTAL_INTERNAL_SECRET missing in Vercel env' });

    // Verify against the same Clerk instance as CLERK_SECRET_KEY (must be sk_live_ with pk_live_).
    await verifyToken(token, { secretKey });

    const payload = decodeJwtPayload(token);
    const uid = String(payload.sub || '');
    if (!uid) return res.status(401).json({ error: 'Invalid token (no sub)' });

    let email = String(payload.email || payload.primary_email_address || '').toLowerCase();
    if (!email) {
      const clerk = createClerkClient({ secretKey });
      const user = await clerk.users.getUser(uid);
      email = (
        user.emailAddresses?.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ||
        user.emailAddresses?.[0]?.emailAddress ||
        ''
      ).toLowerCase();
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const r = await fetch(EDGE_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: ANON_KEY,
        authorization: `Bearer ${ANON_KEY}`,
        'x-portal-secret': internal,
        'x-portal-uid': uid,
        'x-portal-email': email,
      },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    let json;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: text || 'Bad gateway' };
    }
    if (r.status === 403) {
      json.debug = { uid, emailPresent: Boolean(email), isOwnerEmail: OWNER_EMAILS.includes(email) };
    }
    return res.status(r.status).json(json);
  } catch (e) {
    const msg = String(e?.errors?.[0]?.message || e?.message || e);
    const hint =
      /secret|instance|key|jwt|token|azp|authorized/i.test(msg)
        ? ' Check that config.js clerkPublishableKey and Vercel CLERK_SECRET_KEY are from the same Clerk instance (both test or both live).'
        : '';
    return res.status(401).json({ error: msg + hint });
  }
}

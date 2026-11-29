// Proxies portal document ops to the Supabase Edge Function after verifying Clerk.
// Resolves the user's email via Clerk Backend API (session JWTs don't include it by default).
import { createClerkClient, verifyToken } from '@clerk/backend';

const OWNER_EMAILS = ['ingagewithzenith@gmail.com', 'ebnazmul06@gmail.com'];
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://cxirohonyuudtkjogger.supabase.co';
const EDGE_URL = process.env.PORTAL_EDGE_URL || `${SUPABASE_URL}/functions/v1/portal-db`;
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_RpbY93CvwkC9QLibQ6SVXQ_2MCLPeMR';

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
    if (!secretKey) return res.status(500).json({ error: 'CLERK_SECRET_KEY missing' });
    const internal = process.env.PORTAL_INTERNAL_SECRET;
    if (!internal) return res.status(500).json({ error: 'PORTAL_INTERNAL_SECRET missing' });

    await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    const uid = String(payload.sub || '');
    if (!uid) return res.status(401).json({ error: 'Invalid token' });

    let email = String(payload.email || payload.primary_email_address || '').toLowerCase();
    if (!email) {
      const user = await clerk.users.getUser(uid);
      email = (user.emailAddresses?.find((e) => e.id === user.primaryEmailAddressId)?.emailAddress ||
        user.emailAddresses?.[0]?.emailAddress ||
        '').toLowerCase();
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
    // Helpful debug for owner detection without leaking secrets
    if (r.status === 403) {
      json.debug = {
        uid,
        emailPresent: Boolean(email),
        isOwnerEmail: OWNER_EMAILS.includes(email),
      };
    }
    return res.status(r.status).json(json);
  } catch (e) {
    const msg = String(e?.message || e);
    const status = /jwt|token|unauthor/i.test(msg) ? 401 : 500;
    return res.status(status).json({ error: msg });
  }
}

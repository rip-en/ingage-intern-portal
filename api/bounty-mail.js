// Emails approved interns when an admin posts a new bounty.
// Mail goes out through a Gmail account (SMTP + App Password).
//
// Environment variables (Vercel):
//   GMAIL_USER            the Gmail address mail is sent from
//   GMAIL_APP_PASSWORD    App Password for that account (2-Step Verification required)
//   CLERK_SECRET_KEY      same key the portal already uses
//   PORTAL_INTERNAL_SECRET
//   PORTAL_URL            optional public site URL, e.g. https://ingage-intern-portal.vercel.app
import { createClerkClient, verifyToken } from '@clerk/backend';
import nodemailer from 'nodemailer';

export const maxDuration = 60;

const OWNER_EMAILS = ['ingagewithzenith@gmail.com', 'ebnazmul06@gmail.com'];
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://cxirohonyuudtkjogger.supabase.co';
const EDGE_URL = process.env.PORTAL_EDGE_URL || `${SUPABASE_URL}/functions/v1/portal-db`;
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_RpbY93CvwkC9QLibQ6SVXQ_2MCLPeMR';
const DEFAULT_ORIGIN = 'https://ingage-intern-portal.vercel.app';
const FRESH_MS = 15 * 60 * 1000;

const AREAS = [
  ['creativity', 'Creativity'],
  ['effort', 'Effort'],
  ['organisation', 'Organisation'],
  ['diligence', 'Diligence'],
  ['impact', 'Impact'],
];
const BOOSTS = {
  production: 'Production',
  camera: 'Camera operator observation',
  tournament: 'Leading a tournament project',
  sponsor: 'Securing a sponsor',
  zenith: "Zenith's Request",
};

function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return {};
  }
}

function portalOrigin(req) {
  const configured = String(process.env.PORTAL_URL || '').trim().replace(/\/$/, '');
  if (/^https:\/\/[a-z0-9.-]+$/i.test(configured)) return configured;
  const origin = String(req.headers.origin || '').replace(/\/$/, '');
  try {
    const url = new URL(origin);
    const host = url.hostname.toLowerCase();
    if (url.protocol === 'https:' && (host === 'ingage-intern-portal.vercel.app' || host.endsWith('.ingage-intern-portal.vercel.app'))) {
      return url.origin;
    }
  } catch {
    /* fall through */
  }
  return DEFAULT_ORIGIN;
}

function uidFrom(path, collection) {
  const parts = String(path || '').split('/').filter(Boolean);
  const at = parts.lastIndexOf(collection);
  return at >= 0 ? parts[at + 1] || '' : parts[parts.length - 1] || '';
}

function primaryEmail(user) {
  const list = user?.emailAddresses || [];
  const primary = list.find((entry) => entry.id === user.primaryEmailAddressId) || list[0];
  const address = String(primary?.emailAddress || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return '';
  const status = primary?.verification?.status;
  if (status && status !== 'verified') return '';
  return address;
}

function dueText(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '';
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function expFor(points, boost) {
  const total = AREAS.reduce((sum, [key]) => sum + (+points?.[key] || 0), 0);
  return (50 + 10 * total) * (boost ? 5 : 1);
}

function messageFor({ name, task, deptNames, deptIds, link }) {
  const first = String(name || '').trim().split(/\s+/)[0];
  const lines = [
    `Hi${first ? ` ${first}` : ''},`,
    '',
    'A new bounty is up on the INGAGE Intern Portal.',
    '',
    task.title,
  ];
  if (task.desc) lines.push('', task.desc);
  const who = deptNames.length ? deptNames.join(', ') : deptIds.length ? 'selected departments' : 'everyone';
  lines.push('', `Who can take it: ${who}`);
  const slots = Math.max(1, Math.min(30, +task.slots || 1));
  if (task.team) {
    lines.push(`Team bounty for ${slots} ${slots === 1 ? 'intern' : 'interns'}. They share one submission, and each approved member earns the full EXP.`);
  } else {
    lines.push(`Places: ${slots}`);
  }
  const due = dueText(task.due);
  if (due) lines.push(`Due: ${due}`);
  if (BOOSTS[task.boost]) lines.push(`EXP boost: x5 (${BOOSTS[task.boost]})`);
  const scored = AREAS.filter(([key]) => +task.points?.[key] > 0).map(([key, label]) => `${label} ${+task.points[key]}`);
  const exp = expFor(task.points, task.boost).toLocaleString('en-GB');
  lines.push(scored.length ? `Worth ${exp} EXP (${scored.join(', ')}).` : `Worth ${exp} EXP.`);
  lines.push('', 'Open the bounty board:', link, '', 'INGAGE Intern Portal');
  return lines.join('\n');
}

function publicMailError(error) {
  const msg = String(error?.message || error);
  if (/invalid login|username and password|535|534|badcredentials|application-specific password/i.test(msg)) {
    return 'Gmail rejected the sign-in. Check GMAIL_USER and GMAIL_APP_PASSWORD on Vercel.';
  }
  if (/ECONN|ETIMEDOUT|ENOTFOUND|certificate|EAI_AGAIN/i.test(msg)) {
    return 'Could not reach Gmail to send the message.';
  }
  return 'The email could not be sent.';
}

async function portal(uid, email, body) {
  const internal = process.env.PORTAL_INTERNAL_SECRET;
  if (!internal) {
    const error = new Error('PORTAL_INTERNAL_SECRET missing in Vercel env');
    error.status = 500;
    throw error;
  }
  const response = await fetch(EDGE_URL, {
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
  const text = await response.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text || 'Bad gateway' };
  }
  if (!response.ok) {
    const error = new Error(json.error || 'Could not read the portal');
    error.status = response.status;
    throw error;
  }
  return json;
}

async function clerkEmails(secretKey, ids) {
  const clerk = createClerkClient({ secretKey });
  const found = new Map();
  for (let index = 0; index < ids.length; index += 100) {
    const userId = ids.slice(index, index + 100);
    const page = await clerk.users.getUserList({ userId, limit: userId.length });
    for (const user of page.data || []) {
      const address = primaryEmail(user);
      if (address) found.set(user.id, address);
    }
  }
  return found;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return res.status(500).json({ error: 'CLERK_SECRET_KEY missing in Vercel env' });

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return res.status(401).json({ error: 'Not signed in' });

  try {
    await verifyToken(token, { secretKey });
  } catch {
    return res.status(401).json({ error: 'Not signed in' });
  }

  const payload = decodeJwtPayload(token);
  const uid = String(payload.sub || '');
  if (!uid) return res.status(401).json({ error: 'Not signed in' });

  let email = String(payload.email || payload.primary_email_address || '').toLowerCase();
  if (!email) {
    try {
      const clerk = createClerkClient({ secretKey });
      const user = await clerk.users.getUser(uid);
      email = primaryEmail(user);
    } catch {
      email = '';
    }
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const id = String(body.id || '');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) return res.status(400).json({ error: 'Missing bounty' });

  try {
    const [adminsDoc, approvedDoc] = await Promise.all([
      portal(uid, email, { op: 'get', path: 'config/admins' }),
      portal(uid, email, { op: 'get', path: 'config/approved' }),
    ]);
    const adminUids = adminsDoc.row?.data?.uids || [];
    if (!OWNER_EMAILS.includes(email) && !adminUids.includes(uid)) {
      return res.status(403).json({ error: 'Only an admin can send bounty emails' });
    }

    const taskDoc = await portal(uid, email, { op: 'get', path: `tasks/${id}` });
    const task = taskDoc.row?.data;
    if (!task || task.kind !== 'bounty') return res.status(404).json({ error: 'Bounty not found' });
    if (task.createdBy !== uid) return res.status(403).json({ error: 'Only the person who posted this bounty can email it' });
    if (task.closed) return res.status(400).json({ error: 'That bounty is closed' });
    if (task.mailedAt) return res.status(200).json({ already: true, sent: +task.mailSent || 0 });

    const createdAt = +task.createdAt || 0;
    const age = Date.now() - createdAt;
    if (!createdAt || age > FRESH_MS || age < -60_000) {
      return res.status(400).json({ error: 'This bounty is no longer eligible for an email' });
    }

    const gmailUser = String(process.env.GMAIL_USER || '').trim();
    const appPassword = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmailUser) || appPassword.length < 8) {
      return res.status(200).json({ unconfigured: true, sent: 0 });
    }

    const approved = (approvedDoc.row?.data?.uids || []).filter((person) => person && person !== uid);
    const [memberRows, profileRows, requestRows, deptDoc] = await Promise.all([
      portal(uid, email, { op: 'list', path: 'members' }).then((json) => json.rows || []),
      portal(uid, email, { op: 'list', path: 'profiles' }).then((json) => json.rows || []),
      portal(uid, email, { op: 'list', path: 'requests' }).then((json) => json.rows || []).catch(() => []),
      portal(uid, email, { op: 'get', path: 'settings/departments' }),
    ]);

    const deptIds = Array.isArray(task.depts) ? task.depts.filter(Boolean) : [];
    const memberDepts = new Map(memberRows.map((row) => [uidFrom(row.path, 'members'), row.data?.departments || []]));
    const eligible = approved.filter((person) => {
      if (!deptIds.length) return true;
      const theirs = memberDepts.get(person) || [];
      return deptIds.some((deptId) => theirs.includes(deptId));
    });

    const addresses = await clerkEmails(secretKey, eligible);
    for (const row of requestRows) {
      const person = uidFrom(row.path, 'requests');
      if (!person || addresses.has(person) || !eligible.includes(person)) continue;
      const fallback = String(row.data?.email || '').trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fallback)) addresses.set(person, fallback);
    }

    const names = new Map();
    for (const row of profileRows) {
      const person = uidFrom(row.path, 'profiles');
      const name = String(row.data?.name || '').trim();
      if (person && name) names.set(person, name);
    }

    const deptNames = (deptDoc.row?.data?.list || [])
      .filter((dept) => deptIds.includes(dept.id))
      .map((dept) => String(dept.name || '').trim())
      .filter(Boolean);
    const link = `${portalOrigin(req)}/#board`;
    const title = String(task.title || 'New bounty').replace(/[\r\n]+/g, ' ').slice(0, 120);
    const safeTask = { ...task, title, desc: String(task.desc || '').slice(0, 1500) };
    const recipients = [...new Set(eligible.map((person) => addresses.get(person)).filter(Boolean))].slice(0, 200);
    const skipped = eligible.filter((person) => !addresses.get(person)).length;

    if (!recipients.length) {
      await portal(uid, email, { op: 'update', path: `tasks/${id}`, data: { mailedAt: Date.now(), mailSent: 0 } });
      return res.status(200).json({ sent: 0, skipped });
    }

    const byAddress = new Map();
    for (const person of eligible) {
      const address = addresses.get(person);
      if (address && !byAddress.has(address)) byAddress.set(address, names.get(person) || '');
    }

    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      pool: true,
      maxConnections: 3,
      auth: { user: gmailUser, pass: appPassword },
    });

    let sent = 0;
    let failed = 0;
    let firstError = null;
    try {
      const jobs = recipients.map((address) => async () => {
        await transport.sendMail({
          from: `"INGAGE Intern Portal" <${gmailUser}>`,
          to: address,
          replyTo: gmailUser,
          subject: `New bounty: ${title}`,
          text: messageFor({ name: byAddress.get(address), task: safeTask, deptNames, deptIds, link }),
        });
      });
      for (let index = 0; index < jobs.length; index += 5) {
        const chunk = jobs.slice(index, index + 5);
        const results = await Promise.allSettled(chunk.map((job) => job()));
        for (const result of results) {
          if (result.status === 'fulfilled') sent += 1;
          else {
            failed += 1;
            firstError = firstError || result.reason;
            console.error('[bounty-mail]', result.reason?.message || result.reason);
          }
        }
      }
    } finally {
      transport.close();
    }

    if (sent > 0 || failed === 0) {
      try {
        await portal(uid, email, { op: 'update', path: `tasks/${id}`, data: { mailedAt: Date.now(), mailSent: sent } });
      } catch (markError) {
        console.error('[bounty-mail] mark', markError?.message || markError);
      }
    }
    if (!sent && failed) return res.status(502).json({ error: publicMailError(firstError), sent: 0, failed });
    return res.status(200).json({ sent, failed, skipped });
  } catch (error) {
    const status = error.status || 500;
    const message = status === 401 || status === 403 ? error.message : 'Could not send bounty emails';
    if (status >= 500) console.error('[bounty-mail]', error?.message || error);
    return res.status(status).json({ error: message || 'Could not send bounty emails' });
  }
}

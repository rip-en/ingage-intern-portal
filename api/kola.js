// Kola chat endpoint (Vercel serverless function; adapts easily to Netlify,
// Cloudflare or Express). It checks the caller is signed in with Clerk, then
// asks Claude through the Anthropic API.
//
// Environment variables:
//   CLERK_SECRET_KEY   from the Clerk dashboard > API keys
//   ANTHROPIC_API_KEY  from console.anthropic.com
//   KOLA_MODEL         optional, defaults to claude-haiku-5-5 (fast and cheap)
import { verifyToken } from '@clerk/backend';

const MAX_BYTES = 120_000;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY });
  } catch {
    return res.status(401).json({ error: 'Not signed in' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const input = Array.isArray(body.messages) ? body.messages : [];
  if (!input.length || JSON.stringify(input).length > MAX_BYTES) return res.status(400).json({ error: 'Bad request' });

  // Keep valid turns and merge consecutive turns from the same role. The page's
  // first turn holds Kola's rules and live data, so it becomes the system prompt.
  const turns = [];
  for (const m of input) {
    if (!['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || !m.content.trim()) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === m.role) last.content += '\n\n' + m.content;
    else turns.push({ role: m.role, content: m.content });
  }
  const system = turns[0]?.role === 'user' && turns.length > 1 ? turns.shift().content : undefined;
  if (turns[0]?.role === 'assistant') turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== 'user') return res.status(400).json({ error: 'Last turn must be from the user' });

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.KOLA_MODEL || 'claude-haiku-5-5',
      max_tokens: 800,
      ...(system ? { system } : {}),
      messages: turns,
    }),
  });
  if (r.status === 429) return res.status(429).json({ error: 'Rate limited' });
  if (!r.ok) return res.status(502).json({ error: 'Kola is unavailable' });
  const data = await r.json();
  const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
  return res.status(200).json({ text });
}


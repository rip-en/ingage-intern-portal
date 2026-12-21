import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const CLERK_ISSUER = Deno.env.get("CLERK_ISSUER") || "https://deciding-minnow-5191.clerk.accounts.dev";
const OWNER_EMAILS = (Deno.env.get("OWNER_EMAILS") || "ingagewithzenith@gmail.com,ebnazmul06@gmail.com")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const INTERNAL_SECRET = Deno.env.get("PORTAL_INTERNAL_SECRET") || "bqYiE8PnThWCLpGvZdtjQMXN7SFowHD0eRu16rIAf4lJgy93";

const jwks = createRemoteJWKSet(new URL(`${CLERK_ISSUER}/.well-known/jwks.json`));

type JwtUser = { uid: string; email: string };
type Authz = { isOwner: boolean; isAdmin: boolean; isApproved: boolean };
type DocRow = { path: string; data?: Record<string, unknown> | null; updated_at?: string | null };

async function resolveUser(req: Request): Promise<JwtUser> {
  const internal = req.headers.get("x-portal-secret") || "";
  if (INTERNAL_SECRET && internal && internal === INTERNAL_SECRET) {
    const uid = String(req.headers.get("x-portal-uid") || "");
    const email = String(req.headers.get("x-portal-email") || "").toLowerCase();
    if (!uid) throw new Response(JSON.stringify({ error: "Missing uid" }), { status: 401 });
    return { uid, email };
  }

  const token =
    (req.headers.get("x-clerk-token") || "").trim() ||
    (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || token.startsWith("sb_")) {
    throw new Response(JSON.stringify({ error: "Not signed in" }), { status: 401 });
  }
  const { payload } = await jwtVerify(token, jwks, { issuer: CLERK_ISSUER });
  const uid = String(payload.sub || "");
  const email = String((payload as Record<string, unknown>).email || "").toLowerCase();
  if (!uid) throw new Response(JSON.stringify({ error: "Invalid token" }), { status: 401 });
  return { uid, email };
}

function segs(p: string) {
  return String(p).split("/").filter(Boolean);
}

function hashText(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + ":" + value.length;
}

function avatarOf(data: Record<string, unknown> | null | undefined) {
  return typeof data?.avatar === "string" ? data.avatar : "";
}

function stripProfile(path: string, data: Record<string, unknown> | null | undefined) {
  if (!path.startsWith("profiles/") || !data || typeof data !== "object") return data || {};
  const avatar = avatarOf(data);
  const { avatar: _avatar, ...rest } = data;
  return { ...rest, hasAvatar: Boolean(avatar), avatarRev: avatar ? hashText(avatar) : "" };
}

async function authz(admin: ReturnType<typeof createClient>, user: JwtUser): Promise<Authz> {
  const { data } = await admin.from("portal_docs").select("path,data").in("path", [
    "config/owners",
    "config/admins",
    "config/approved",
  ]);
  const uidsAt = (path: string) => {
    const row = (data || []).find((entry) => entry.path === path);
    const uids = (row as { data?: { uids?: unknown } } | undefined)?.data?.uids;
    return Array.isArray(uids) ? uids.map(String) : [];
  };
  const owners = uidsAt("config/owners");
  const admins = uidsAt("config/admins");
  const approved = uidsAt("config/approved");
  const isOwner = OWNER_EMAILS.includes(user.email) || owners.includes(user.uid);
  const isAdmin = isOwner || admins.includes(user.uid);
  const isApproved = isAdmin || approved.includes(user.uid);
  if (isOwner && user.uid && !owners.includes(user.uid)) {
    const uids = [...new Set([...owners, user.uid])];
    await admin.from("portal_docs").upsert({ path: "config/owners", data: { uids } }, { onConflict: "path" });
  }
  return { isOwner, isAdmin, isApproved };
}

function canRead(path: string, user: JwtUser, a: Authz) {
  if (path.startsWith("public/")) return true;
  if (["config/owners", "config/admins", "config/approved"].includes(path)) return true;
  if (path.startsWith("settings/")) return true;
  if (path.startsWith("requests/")) return a.isAdmin || path === `requests/${user.uid}`;
  if (path.startsWith("help/")) return a.isAdmin || path === `help/${user.uid}`;
  if (path.startsWith("sanctions/")) return a.isAdmin || path === `sanctions/${user.uid}`;
  if (path.startsWith("data/users/")) return path.startsWith(`data/users/${user.uid}/`);
  return a.isApproved;
}

function canWrite(path: string, data: Record<string, unknown> | null, user: JwtUser, a: Authz, op: string) {
  if (path.startsWith("public/")) return a.isAdmin;
  if (path === "config/owners" || path === "config/admins") return a.isOwner;
  if (path === "config/approved") return a.isAdmin;
  if (path.startsWith("requests/")) {
    if (a.isAdmin) return true;
    if (path === `requests/${user.uid}` && op !== "delete") return !data || data.status === "pending";
    return false;
  }
  if (path.startsWith("profiles/")) return (path === `profiles/${user.uid}` && a.isApproved) || a.isOwner;
  if (path.startsWith("members/")) return a.isAdmin;
  if (path.startsWith("shifts/")) return (path === `shifts/${user.uid}` && a.isApproved) || a.isAdmin;
  if (path.startsWith("help/")) return (path === `help/${user.uid}` && a.isApproved) || a.isAdmin;
  if (path.startsWith("sanctions/")) return a.isAdmin;
  if (path.startsWith("settings/")) return a.isAdmin;
  if (path.startsWith("data/users/")) return path.startsWith(`data/users/${user.uid}/`);
  if (path.startsWith("tasks/") || path.startsWith("claims/") || path.startsWith("comments/")) return a.isApproved;
  return false;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function asPaths(value: unknown, max: number) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item || "")).filter((path) => segs(path).length >= 1))].slice(0, max);
}

function revisionOf(rows: { path: string; updated_at?: string | null }[]) {
  return hashText(rows.map((row) => row.path + "@" + (row.updated_at || "")).sort().join("|"));
}

const corsHeaders = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, x-clerk-token, x-portal-secret, x-portal-uid, x-portal-email",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);

    const user = await resolveUser(req);
    const body = await req.json();
    const op = String(body.op || "");
    const path = String(body.path || "");

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const a = await authz(admin, user);

    if (op === "sync") {
      const gets = asPaths(body.gets, 40);
      const lists = asPaths(body.lists, 40);
      const avatarHave = body.avatarHave && typeof body.avatarHave === "object" ? body.avatarHave as Record<string, string> : {};
      const { data: stamps, error: stampError } = await admin.from("portal_docs").select("path,updated_at");
      if (stampError) throw stampError;
      const readable = ((stamps || []) as DocRow[]).filter((row) => canRead(row.path, user, a));
      const rev = revisionOf(readable);
      if (body.rev && String(body.rev) === rev) return json({ unchanged: true, rev });

      const { data, error } = await admin.from("portal_docs").select("path,data,updated_at");
      if (error) throw error;
      const rows = ((data || []) as DocRow[]).filter((row) => canRead(row.path, user, a));
      const byPath = new Map(rows.map((row) => [row.path, row]));
      const docs: Record<string, Record<string, unknown> | null> = {};
      for (const getPath of gets) {
        if (!canRead(getPath, user, a)) return json({ error: "Forbidden", path: getPath }, 403);
        const row = byPath.get(getPath);
        docs[getPath] = row ? stripProfile(getPath, row.data || {}) as Record<string, unknown> : null;
      }
      const collections: Record<string, { path: string; data: Record<string, unknown> }[]> = {};
      for (const listPath of lists) {
        const depth = segs(listPath).length + 1;
        collections[listPath] = rows
          .filter((row) => row.path.startsWith(listPath + "/") && segs(row.path).length === depth)
          .sort((x, y) => x.path.localeCompare(y.path))
          .map((row) => ({ path: row.path, data: stripProfile(row.path, row.data || {}) as Record<string, unknown> }));
      }
      const avatars: Record<string, string> = {};
      if (lists.includes("profiles") || gets.some((getPath) => getPath.startsWith("profiles/"))) {
        for (const row of rows) {
          if (!row.path.startsWith("profiles/")) continue;
          const uid = segs(row.path).pop() || "";
          const avatar = avatarOf(row.data);
          if (!uid || !avatar) continue;
          if (avatarHave[uid] === hashText(avatar)) continue;
          avatars[uid] = avatar;
        }
      }
      return json({ rev, docs, collections, avatars });
    }

    if (!path || segs(path).length < 1) return json({ error: "Bad path" }, 400);

    if (op === "get") {
      if (!canRead(path, user, a)) {
        return json({ error: "Forbidden", path, isOwner: a.isOwner, isApproved: a.isApproved }, 403);
      }
      const { data, error } = await admin.from("portal_docs").select("path,data").eq("path", path).maybeSingle();
      if (error) throw error;
      return json({ row: data });
    }

    if (op === "list") {
      const { data, error } = await admin.from("portal_docs").select("path,data").like("path", path + "/%");
      if (error) throw error;
      const depth = segs(path).length + 1;
      const rows = (data || []).filter((r) => segs(r.path).length === depth && canRead(r.path, user, a));
      return json({ rows });
    }

    if (op === "set" || op === "update") {
      const incoming = (body.data ?? {}) as Record<string, unknown>;
      if (!canWrite(path, incoming, user, a, op)) {
        return json({ error: "Forbidden", path, isOwner: a.isOwner, isApproved: a.isApproved }, 403);
      }
      let next: Record<string, unknown> = incoming;
      if (op === "update") {
        const { data: cur } = await admin.from("portal_docs").select("data").eq("path", path).maybeSingle();
        if (!cur) return json({ error: "Missing" }, 404);
        next = { ...((cur as { data?: Record<string, unknown> }).data || {}), ...incoming };
      }
      const { error } = await admin.from("portal_docs").upsert({ path, data: next }, { onConflict: "path" });
      if (error) throw error;
      return json({ ok: true });
    }

    if (op === "delete") {
      if (!canWrite(path, null, user, a, "delete")) return json({ error: "Forbidden" }, 403);
      const { error } = await admin.from("portal_docs").delete().eq("path", path);
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ error: "Unknown op" }, 400);
  } catch (e) {
    if (e instanceof Response) {
      const headers = new Headers(e.headers);
      headers.set("Access-Control-Allow-Origin", "*");
      return new Response(e.body, { status: e.status, headers });
    }
    console.error(e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});

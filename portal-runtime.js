/*
 * INGAGE Intern Portal: self-hosted runtime.
 *
 * index.html was written for Claude's artifact runtime and calls
 * claude.use("db" | "user" | "sample"). This file provides those same three
 * services outside Claude:
 *   user   -> Clerk (Google, email, Discord sign-in)
 *   db     -> a data adapter: "local", "firestore", or "supabase"
 *   sample -> the Kola chat, through your own /api/kola endpoint
 *
 * Settings live in config.js. To use another database, write an adapter with
 * the same shape as localAdapter() below and add it to ADAPTERS.
 */
(function () {
  'use strict';
  const CFG = window.PORTAL_CONFIG || {};
  const RT = (window.PORTAL_RUNTIME = { me: null, signOut: () => {} });

  /* ---------------- Clerk ---------------- */
  function frontendApi(pk) {
    try { return atob(String(pk).split('_')[2]).replace(/\$$/, ''); } catch { return ''; }
  }
  function loadScript(src, attrs) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.crossOrigin = 'anonymous';
      Object.entries(attrs || {}).forEach(([k, v]) => s.setAttribute(k, v));
      s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
      document.head.appendChild(s);
    });
  }
  async function loadClerkBundles(pk) {
    // Prefer public CDN — custom FAPI hosts (e.g. clerk.*.vercel.app) often don't proxy /npm.
    // UI 1.33+ is required for openSignIn({ withSignUp: true }) OAuth transfers; 1.9 left new
    // Google users stuck on external_account_not_found.
    const cdnUi = 'https://cdn.jsdelivr.net/npm/@clerk/ui@1.46.0/dist/ui.browser.js';
    const cdnJs = 'https://cdn.jsdelivr.net/npm/@clerk/clerk-js@6.48.1/dist/clerk.browser.js';
    try {
      await loadScript(cdnUi);
      await loadScript(cdnJs, { 'data-clerk-publishable-key': pk });
      return;
    } catch (cdnErr) {
      console.warn('[portal] CDN Clerk load failed, trying Frontend API host', cdnErr);
      const host = frontendApi(pk);
      if (!host) throw cdnErr;
      await loadScript(`https://${host}/npm/@clerk/ui@1/dist/ui.browser.js`);
      await loadScript(`https://${host}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`, { 'data-clerk-publishable-key': pk });
    }
  }
  let resolveSignedIn;
  const signedIn = new Promise((r) => (resolveSignedIn = r));
  const clerkReady = (async () => {
    const pk = CFG.clerkPublishableKey;
    if (!pk) throw new Error('Set clerkPublishableKey in config.js');
    // Clerk Protect requires ClerkJS 6.42.3+; UI bundle is required for prebuilt modals.
    await loadClerkBundles(pk);
    // CDN build may expose a constructor; FAPI build may already be an instance.
    if (typeof window.Clerk === 'function' && typeof window.Clerk.load !== 'function') {
      window.Clerk = new window.Clerk(pk);
    }
    await window.Clerk.load({
      // *.vercel.app auto-uses /__clerk; middleware.js proxies that to Clerk FAPI.
      proxyUrl: `${location.origin}/__clerk`,
      ui: { ClerkUI: window.__internal_ClerkUICtor },
      appearance: { variables: { colorPrimary: '#a100d6' } },
    });
    const onUser = () => {
      const u = window.Clerk.user;
      if (!u) return;
      const discord = (u.externalAccounts || []).find((a) => /discord/i.test(a.provider || ''));
      RT.me = {
        id: u.id,
        name: u.fullName || u.username || discord?.username || '',
        email: u.primaryEmailAddress?.emailAddress || '',
        discord: discord?.username || '',
        imageUrl: u.imageUrl || '',
      };
      RT.signOut = () => window.Clerk.signOut().then(() => location.reload());
      resolveSignedIn(u);
    };
    window.Clerk.addListener(onUser);
    onUser();
    return window.Clerk;
  })();
  clerkReady.catch((e) => console.error('[portal] Clerk failed to load:', e));

  const authModalOpts = () => ({
    withSignUp: true,
    transferable: true,
    fallbackRedirectUrl: location.origin + '/',
    signUpFallbackRedirectUrl: location.origin + '/',
  });

  const AUTH_ERRORS = {
    external_account_not_found: {
      title: 'No account for that login yet',
      body: 'That Google or Discord account isn’t linked to an INGAGE profile. Create an account with Sign up, or sign in with the email you already used.',
    },
    authorization_invalid: {
      title: 'Google sign-in didn’t complete',
      body: 'The Google connection rejected this request. Try Sign up, use email instead, or ask an admin to check Clerk → Google SSO credentials.',
    },
    identification_not_found: {
      title: 'Account not found',
      body: 'We couldn’t find a matching account. Use Sign up to create one, then come back through Sign in.',
    },
    sign_in_unavailable: {
      title: 'Sign-in isn’t available',
      body: 'Clerk didn’t load. Check your connection, reload the page, and try again.',
    },
    sign_up_unavailable: {
      title: 'Sign-up isn’t available',
      body: 'Clerk didn’t load. Check your connection, reload the page, and try again.',
    },
  };

  function hideAuthError() {
    const el = document.getElementById('autherr');
    if (el) el.hidden = true;
  }

  function showAuthError(code) {
    const panel = document.getElementById('autherr');
    const home = document.getElementById('home');
    if (!panel) return;
    const info = AUTH_ERRORS[code] || {
      title: 'Couldn’t finish sign-in',
      body: 'Something went wrong while signing you in. Try Sign up if you’re new, or sign in with email.',
    };
    const title = document.getElementById('autherr-title');
    const body = document.getElementById('autherr-body');
    const codeEl = document.getElementById('autherr-code');
    if (title) title.textContent = info.title;
    if (body) body.textContent = info.body;
    if (codeEl) {
      codeEl.hidden = !code;
      codeEl.textContent = code ? 'Error: ' + code : '';
    }
    if (home) home.hidden = true;
    panel.hidden = false;
  }

  // Surface OAuth failures on a proper page (not a browser alert).
  document.addEventListener('DOMContentLoaded', () => {
    const err = new URLSearchParams(location.search).get('auth_error');
    if (!err) return;
    history.replaceState({}, '', location.pathname + location.hash);
    showAuthError(err);
  });

  // Home / error CTAs: Sign in (enter) and Sign up open Clerk when nobody is signed in.
  document.addEventListener('click', async (e) => {
    const el = e.target.closest && e.target.closest('[data-act="enter"], [data-act="signup"]');
    if (!el) return;
    const act = el.getAttribute('data-act');
    if (act === 'signup') {
      e.stopImmediatePropagation();
      e.preventDefault();
      hideAuthError();
      try {
        (await clerkReady).openSignUp(authModalOpts());
      } catch {
        showAuthError('sign_up_unavailable');
      }
      return;
    }
    if (window.Clerk && window.Clerk.user) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    hideAuthError();
    try {
      // withSignUp: new Google/Discord users must transfer into sign-up.
      (await clerkReady).openSignIn(authModalOpts());
    } catch {
      showAuthError('sign_in_unavailable');
    }
  }, true);
  // Stay on the home screen after sign-in so the activity feed stays visible.
  // Enter opens the portal. The button label switches once a session exists.
  signedIn.then(() => setTimeout(() => {
    hideAuthError();
    const enter = document.querySelector('#enterbtn');
    if (enter) enter.textContent = 'Enter';
    const hint = document.getElementById('homehint');
    if (hint) hint.textContent = 'Press Enter to open the portal.';
    const signup = document.querySelector('#home [data-act="signup"]');
    if (signup) signup.hidden = true;
  }, 300));

  /* ---------------- data adapters ---------------- */
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const segs = (p) => String(p).split('/').filter(Boolean);
  function deepMerge(a, b) {
    const out = { ...(a || {}) };
    for (const [k, v] of Object.entries(b || {})) {
      out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? deepMerge(out[k], v) : v;
    }
    return out;
  }
  const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  // Browser-only store (localStorage). Each person sees only their own browser's
  // data, so this is for trying the portal out, not for a real team.
  function localAdapter() {
    const KEY = 'ingage_portal_db';
    let store = {};
    try { store = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
    const subs = new Set();
    const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} };
    const notify = () => subs.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    addEventListener('storage', (e) => { if (e.key === KEY) { try { store = JSON.parse(e.newValue || '{}'); } catch {} notify(); } });
    const meta = { fromCache: false, hasPendingWrites: false };
    const snap = (path) => ({ id: segs(path).pop(), exists: path in store, data: () => clone(store[path]), metadata: meta });
    const OPS = {
      '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b,
      '>': (a, b) => a > b, '>=': (a, b) => a >= b, in: (a, b) => b.includes(a), 'not-in': (a, b) => !b.includes(a),
      'array-contains': (a, b) => Array.isArray(a) && a.includes(b),
    };
    function query(path, filters = [], order = null, lim = 0) {
      const run = () => {
        const n = segs(path).length + 1;
        let docs = Object.keys(store).filter((k) => k.startsWith(path + '/') && segs(k).length === n).sort().map(snap);
        for (const [f, op, v] of filters) docs = docs.filter((d) => OPS[op] && OPS[op](d.data()[f], v));
        if (order) docs.sort((x, y) => { const a = x.data()[order[0]], b = y.data()[order[0]]; return (a > b ? 1 : a < b ? -1 : 0) * (order[1] === 'desc' ? -1 : 1); });
        if (lim) docs = docs.slice(0, lim);
        return { docs, size: docs.length, empty: !docs.length, metadata: meta, docChanges: () => [] };
      };
      return {
        where: (f, op, v) => query(path, [...filters, [f, op, v]], order, lim),
        orderBy: (f, dir) => query(path, filters, [f, dir || 'asc'], lim),
        limit: (n) => query(path, filters, order, n),
        get: async () => run(),
        onSnapshot(next) { const f = () => next(run()); subs.add(f); setTimeout(f, 0); return () => subs.delete(f); },
      };
    }
    function doc(path) {
      return {
        id: segs(path).pop(), path,
        get: async () => snap(path),
        set: async (d) => { store[path] = clone(d); persist(); notify(); },
        update: async (d) => { if (!(path in store)) throw { code: 'invalid_argument', message: 'No document at ' + path }; store[path] = deepMerge(store[path], clone(d)); persist(); notify(); },
        delete: async () => { delete store[path]; persist(); notify(); },
        onSnapshot(next) { const f = () => next(snap(path)); subs.add(f); setTimeout(f, 0); return () => subs.delete(f); },
        collection: (p) => collection(path + '/' + p),
      };
    }
    function collection(path) {
      return Object.assign(query(path), {
        path,
        doc: (id) => doc(path + '/' + (id || rid())),
        add: async (d) => { const r = doc(path + '/' + rid()); await r.set(d); return r; },
      });
    }
    return { doc, collection };
  }

  // Firebase Firestore. Its compat API already matches what index.html expects
  // (doc, collection, onSnapshot, set, update, add, where, orderBy, limit).
  // Sign-in uses Clerk's Firebase integration: turn it on in the Clerk dashboard.
  async function firestoreAdapter() {
    const v = '10.12.2';
    await loadScript(`https://www.gstatic.com/firebasejs/${v}/firebase-app-compat.js`);
    await loadScript(`https://www.gstatic.com/firebasejs/${v}/firebase-auth-compat.js`);
    await loadScript(`https://www.gstatic.com/firebasejs/${v}/firebase-firestore-compat.js`);
    const fb = window.firebase;
    if (!fb.apps.length) fb.initializeApp(CFG.firebase);
    const token = await window.Clerk.session.getToken({ template: 'integration_firebase' });
    await fb.auth().signInWithCustomToken(token);
    const fs = fb.firestore();
    const wrap = (fn) => (...a) => fn(...a).catch((e) => { throw { code: e.code === 'permission-denied' ? 'invalid_argument' : 'unavailable', message: e.message }; });
    const doc = (p) => { const r = fs.doc(p); return Object.assign(Object.create(r), { id: r.id, path: r.path, get: () => r.get(), set: wrap((d) => r.set(d)), update: wrap((d) => r.update(d)), delete: wrap(() => r.delete()), onSnapshot: (n, e) => r.onSnapshot(n, e), collection: (c) => collection(p + '/' + c) }); };
    const collection = (p) => { const c = fs.collection(p); return Object.assign(Object.create(c), { path: p, doc: (id) => doc(p + '/' + (id || c.doc().id)), add: wrap(async (d) => doc(p + '/' + (await c.add(d)).id)), where: (...a) => c.where(...a), orderBy: (...a) => c.orderBy(...a), limit: (n) => c.limit(n), get: () => c.get(), onSnapshot: (n, e) => c.onSnapshot(n, e) }); };
    return { doc, collection };
  }

  // Supabase Postgres document store via Edge Function (portal-db) that verifies
  // Clerk JWTs and writes portal_docs with service role + path authz.
  // Live views share one batched sync instead of polling every path every few seconds.
  async function supabaseAdapter() {
    const url = (CFG.supabase && CFG.supabase.url) || '';
    const key = (CFG.supabase && (CFG.supabase.publishableKey || CFG.supabase.anonKey)) || '';
    // Prefer same-origin Vercel proxy (resolves Clerk email + auth). Edge URL is fallback.
    const fn = (CFG.supabase && CFG.supabase.functionUrl) || '/api/portal-db';
    if (!url || !key) throw new Error('Set supabase.url and supabase.publishableKey in config.js');
    const meta = { fromCache: false, hasPendingWrites: false };
    const wrapErr = (status, msg) => {
      throw { code: status === 403 || status === 401 ? 'invalid_argument' : 'unavailable', message: msg || 'Supabase error' };
    };
    const rowSnap = (row) => ({
      id: segs(row.path).pop(),
      exists: true,
      data: () => clone(row.data),
      metadata: meta,
    });
    const missing = (path) => ({ id: segs(path).pop(), exists: false, data: () => undefined, metadata: meta });
    const OPS = {
      '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b,
      '>': (a, b) => a > b, '>=': (a, b) => a >= b, in: (a, b) => b.includes(a), 'not-in': (a, b) => !b.includes(a),
      'array-contains': (a, b) => Array.isArray(a) && a.includes(b),
    };
    const POLL_MS = 15000;
    const AVATAR_KEY = 'ingage_portal_avatars';
    const watches = new Map();
    const docsCache = new Map();
    const listsCache = new Map();
    const fetchedDocs = new Set();
    let avatarCache = {};
    try { avatarCache = JSON.parse(localStorage.getItem(AVATAR_KEY) || '{}') || {}; } catch { avatarCache = {}; }
    let watchSeq = 0, pollTimer = 0, bootTimer = 0, syncRev = '', syncing = null, syncQueued = false, failStreak = 0, syncSupported = true;

    const watchesNeedData = () => {
      for (const watch of watches.values()) {
        if (watch.kind === 'list' && !listsCache.has(watch.path)) return true;
        if (watch.kind === 'doc' && !fetchedDocs.has(watch.path)) return true;
      }
      return false;
    };
    const rememberDoc = (path, data) => {
      fetchedDocs.add(path);
      if (data == null) docsCache.delete(path);
      else docsCache.set(path, data);
    };

    const persistAvatars = () => { try { localStorage.setItem(AVATAR_KEY, JSON.stringify(avatarCache)); } catch {} };
    const rememberAvatar = (uid, avatar, rev) => {
      if (!uid || !avatar) return;
      avatarCache[uid] = { avatar, rev: rev || '' };
    };
    const withAvatar = (path, data) => {
      if (!path.startsWith('profiles/') || !data) return data;
      const uid = segs(path).pop();
      const cached = avatarCache[uid];
      if (data.avatar) {
        rememberAvatar(uid, data.avatar, data.avatarRev);
        return data;
      }
      if (cached?.avatar && (!data.avatarRev || !cached.rev || cached.rev === data.avatarRev)) {
        if (data.avatarRev) cached.rev = data.avatarRev;
        return { ...data, avatar: cached.avatar };
      }
      return data;
    };

    async function call(body) {
      const token = await window.Clerk.session?.getToken();
      if (!token) wrapErr(401, 'Not signed in');
      const r = await fetch(fn, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + token,
          apikey: key,
        },
        body: JSON.stringify(body),
      });
      const text = await r.text();
      let json = {};
      try { json = text ? JSON.parse(text) : {}; } catch { json = { error: text }; }
      if (!r.ok) wrapErr(r.status, json.error || ('HTTP ' + r.status));
      return json;
    }

    function applyQuery(docs, filters, order, lim) {
      let next = docs.slice();
      for (const [f, op, v] of filters) next = next.filter((d) => OPS[op] && OPS[op](d.data()[f], v));
      if (order) next.sort((x, y) => { const a = x.data()[order[0]], b = y.data()[order[0]]; return (a > b ? 1 : a < b ? -1 : 0) * (order[1] === 'desc' ? -1 : 1); });
      if (lim) next = next.slice(0, lim);
      return { docs: next, size: next.length, empty: !next.length, metadata: meta, docChanges: () => [] };
    }

    async function fetchDoc(path) {
      const { row } = await call({ op: 'get', path });
      if (!row) { rememberDoc(path, null); return missing(path); }
      const data = withAvatar(path, row.data);
      rememberDoc(path, data);
      return rowSnap({ path, data });
    }
    async function fetchChildren(path) {
      const { rows } = await call({ op: 'list', path });
      const docs = (rows || []).sort((a, b) => a.path.localeCompare(b.path)).map((row) => {
        const data = withAvatar(row.path, row.data);
        rememberDoc(row.path, data);
        return rowSnap({ path: row.path, data });
      });
      listsCache.set(path, docs);
      return docs;
    }

    function snapshotDoc(path) {
      return docsCache.has(path) ? rowSnap({ path, data: docsCache.get(path) }) : missing(path);
    }
    function snapshotList(path, filters, order, lim) {
      return applyQuery(listsCache.get(path) || [], filters, order, lim);
    }

    function notifyWatches() {
      for (const watch of watches.values()) {
        try {
          if (watch.kind === 'doc') watch.next(snapshotDoc(watch.path));
          else watch.next(snapshotList(watch.path, watch.filters, watch.order, watch.lim));
        } catch (e) {
          if (watch.onErr) watch.onErr(e);
        }
      }
    }

    async function syncLegacy() {
      const jobs = [];
      const seenDocs = new Set();
      const seenLists = new Set();
      for (const watch of watches.values()) {
        if (watch.kind === 'doc' && !seenDocs.has(watch.path)) {
          seenDocs.add(watch.path);
          jobs.push(fetchDoc(watch.path));
        }
        if (watch.kind === 'list' && !seenLists.has(watch.path)) {
          seenLists.add(watch.path);
          jobs.push(fetchChildren(watch.path));
        }
      }
      await Promise.all(jobs);
    }

    async function syncNow() {
      if (!watches.size) return;
      if (document.hidden && syncRev) return;
      if (syncing) { syncQueued = true; return syncing; }
      syncing = (async () => {
        try {
          if (!syncSupported) {
            await syncLegacy();
          } else {
            const gets = [...new Set([...watches.values()].filter((w) => w.kind === 'doc').map((w) => w.path))];
            const lists = [...new Set([...watches.values()].filter((w) => w.kind === 'list').map((w) => w.path))];
            const avatarHave = Object.fromEntries(Object.entries(avatarCache).map(([uid, row]) => [uid, row.rev || '']));
            let json;
            try {
              json = await call({ op: 'sync', path: 'config/approved', gets, lists, rev: watchesNeedData() ? '' : syncRev, avatarHave });
            } catch (e) {
              if (/unknown op|bad path/i.test(e?.message || '')) {
                syncSupported = false;
                await syncLegacy();
                json = null;
              } else throw e;
            }
            if (json && !json.unchanged) {
              for (const [uid, avatar] of Object.entries(json.avatars || {})) rememberAvatar(uid, avatar, '');
              for (const [path, data] of Object.entries(json.docs || {})) {
                rememberDoc(path, data == null ? null : withAvatar(path, data));
              }
              for (const [path, rows] of Object.entries(json.collections || {})) {
                listsCache.set(path, (rows || []).map((row) => {
                  const data = withAvatar(row.path, row.data);
                  rememberDoc(row.path, data);
                  return rowSnap({ path: row.path, data });
                }));
              }
              persistAvatars();
              syncRev = json.rev || '';
            } else if (json?.unchanged) {
              syncRev = json.rev || syncRev;
              if (watchesNeedData()) { syncRev = ''; syncQueued = true; }
            }
          }
          failStreak = 0;
          notifyWatches();
        } catch (e) {
          failStreak += 1;
          for (const watch of watches.values()) if (watch.onErr) watch.onErr(e);
          if (failStreak >= 2 && (e?.code === 'invalid_argument' || /401|sign in|jwt|token/i.test(e?.message || ''))) {
            clearInterval(pollTimer);
            pollTimer = 0;
          }
        } finally {
          syncing = null;
          if (syncQueued) { syncQueued = false; syncNow(); }
        }
      })();
      return syncing;
    }

    function startPolling() {
      if (pollTimer) return;
      pollTimer = setInterval(() => { if (!document.hidden) syncNow(); }, POLL_MS);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });

    function scheduleSync() {
      if (bootTimer) return;
      bootTimer = setTimeout(() => { bootTimer = 0; syncNow(); }, 0);
    }

    function watch(spec, next, onErr) {
      const id = ++watchSeq;
      watches.set(id, { ...spec, next, onErr });
      startPolling();
      scheduleSync();
      return () => { watches.delete(id); };
    }

    async function afterWrite(path, data) {
      syncRev = '';
      if (path.startsWith('profiles/') && data?.avatar) {
        rememberAvatar(segs(path).pop(), data.avatar, '');
        persistAvatars();
      }
      await syncNow();
    }

    function query(path, filters = [], order = null, lim = 0) {
      const run = async () => applyQuery(await fetchChildren(path), filters, order, lim);
      return {
        where: (f, op, v) => query(path, [...filters, [f, op, v]], order, lim),
        orderBy: (f, dir) => query(path, filters, [f, dir || 'asc'], lim),
        limit: (n) => query(path, filters, order, n),
        get: () => run(),
        onSnapshot(next, onErr) { return watch({ kind: 'list', path, filters, order, lim }, next, onErr); },
      };
    }

    function doc(path) {
      return {
        id: segs(path).pop(), path,
        get: () => fetchDoc(path),
        set: async (d) => { const data = clone(d); await call({ op: 'set', path, data }); await afterWrite(path, data); },
        update: async (d) => {
          const cur = docsCache.has(path) ? snapshotDoc(path) : await fetchDoc(path);
          if (!cur.exists) throw { code: 'invalid_argument', message: 'No document at ' + path };
          const data = clone(d);
          await call({ op: 'update', path, data });
          await afterWrite(path, data);
        },
        delete: async () => { await call({ op: 'delete', path }); rememberDoc(path, null); await afterWrite(path); },
        onSnapshot(next, onErr) { return watch({ kind: 'doc', path }, next, onErr); },
        collection: (p) => collection(path + '/' + p),
      };
    }

    function collection(path) {
      return Object.assign(query(path), {
        path,
        doc: (id) => doc(path + '/' + (id || rid())),
        add: async (d) => { const r = doc(path + '/' + rid()); await r.set(d); return r; },
      });
    }

    return { doc, collection };
  }

  const ADAPTERS = {
    local: async () => localAdapter(),
    firestore: firestoreAdapter,
    supabase: supabaseAdapter,
  };
  const dbReady = (async () => {
    await signedIn;
    const make = ADAPTERS[CFG.dataBackend || 'local'];
    if (!make) throw new Error('Unknown dataBackend in config.js: ' + CFG.dataBackend);
    return make();
  })();
  dbReady.catch((e) => console.error('[portal] Database failed to start:', e));

  /* ---------------- user ---------------- */
  const ownerEmails = (CFG.ownerEmails || []).map((e) => String(e).toLowerCase());
  const isOwner = async () => { await signedIn; return ownerEmails.includes((RT.me?.email || '').toLowerCase()); };
  const userApi = {
    id: async () => (await signedIn).id,
    me: async () => ({ ...(RT.me || {}) }),
    isOwner,
    canEdit: async () => isOwner(),
    async can(name) {
      if (name !== 'data.write') return null;
      if (await isOwner()) return true;
      const db = await dbReady;
      const uid = (await signedIn).id;
      const [approved, admins] = await Promise.all([db.doc('config/approved').get(), db.doc('config/admins').get()]);
      const list = (d) => (d.exists ? d.data().uids || [] : []);
      return list(approved).includes(uid) || list(admins).includes(uid);
    },
    profiles: async (ids) => Object.fromEntries((ids || []).map((i) => [i, { name: '' }])),
  };

  /* ---------------- Kola (sample) ---------------- */
  async function sample(input, opts = {}) {
    const messages = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
    let r;
    try {
      const token = await window.Clerk.session.getToken();
      r = await fetch(CFG.kolaEndpoint || '/api/kola', {
        method: 'POST', signal: opts.signal,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ messages }),
      });
    } catch (e) {
      throw { code: e?.name === 'AbortError' ? 'cancelled' : 'upstream_error', message: String(e?.message || e) };
    }
    if (!r.ok) throw { code: r.status === 429 ? 'rate_limited' : r.status === 401 ? 'session_expired' : 'upstream_error', message: 'Kola endpoint returned ' + r.status };
    const { text } = await r.json();
    if (!text) throw { code: 'empty_completion', message: 'No reply' };
    opts.onText && opts.onText({ text, delta: text });
    return { text, truncated: false };
  }
  sample.json = async (input, opts) => JSON.parse((await sample(input, opts)).text);
  sample.limits = async () => ({ maxPromptBytes: 262144 });

  /* ---------------- claude.use shim ---------------- */
  const services = {
    db: () => dbReady.catch(() => null),
    user: () => signedIn.then(() => userApi),
    sample: () => (CFG.kolaEndpoint === false ? Promise.resolve(null) : Promise.resolve(sample)),
  };
  window.claude = { use: (name) => (services[name] ? services[name]() : Promise.resolve(null)) };
})();


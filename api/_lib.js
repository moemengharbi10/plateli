// Shared server code for the PLATELI API (Vercel Functions, Node.js runtime).
// Files whose name starts with "_" are not exposed as endpoints by Vercel.
import crypto from "node:crypto";
import * as core from "./_core.js";
export { core };

const P = "plateli:"; // key prefix in the database

// ---------------------------------------------------------------- database
// Upstash Redis (Vercel Marketplace) when its variables are present, otherwise an
// in-memory store so the API can be tried locally (data is lost on restart).
let dbPromise;
export function db() {
  if (!dbPromise) dbPromise = makeDb();
  return dbPromise;
}
async function makeDb() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    const { Redis } = await import("@upstash/redis");
    return new Redis({ url, token });
  }
  if (process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview") throw new Error("NO_DATABASE");
  return memoryDb();
}
function memoryDb() {
  const g = globalThis.__plateliMem || (globalThis.__plateliMem = { kv: new Map(), z: new Map(), exp: new Map() });
  const alive = (k) => { const e = g.exp.get(k); if (e && e < Date.now()) { g.kv.delete(k); g.exp.delete(k); return false; } return g.kv.has(k); };
  const clone = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  return {
    async get(k) { return alive(k) ? clone(g.kv.get(k)) : null; },
    async set(k, v, o) { if (o?.nx && alive(k)) return null; g.kv.set(k, clone(v)); if (o?.ex) g.exp.set(k, Date.now() + o.ex * 1000); else g.exp.delete(k); return "OK"; },
    async del(k) { g.kv.delete(k); g.z.delete(k); return 1; },
    async incr(k) { const v = (alive(k) ? Number(g.kv.get(k)) : 0) + 1; g.kv.set(k, v); return v; },
    async expire(k, s) { g.exp.set(k, Date.now() + s * 1000); return 1; },
    async mget(...ks) { return ks.map((k) => (alive(k) ? clone(g.kv.get(k)) : null)); },
    async zadd(k, { score, member }) { const z = g.z.get(k) || new Map(); z.set(member, score); g.z.set(k, z); return 1; },
    async zrange(k, a, b, o) { const z = [...(g.z.get(k) || new Map()).entries()].sort((x, y) => x[1] - y[1]).map((e) => e[0]); if (o?.rev) z.reverse(); return b < 0 ? z.slice(a) : z.slice(a, b + 1); },
    async zrem(k, ...ms) { const z = g.z.get(k); let n = 0; if (z) for (const m of ms) n += z.delete(m) ? 1 : 0; return n; },
    async zcard(k) { return (g.z.get(k) || new Map()).size; },
  };
}
export const K = {
  state: P + "state",
  seq: P + "order-seq",
  order: (id) => P + "order:" + id,
  orders: P + "orders",
  img: (id) => P + "img:" + id,
  rl: (k) => P + "rl:" + k,
  menuRev: P + "rev:menu",
  ordersRev: P + "rev:orders",
  stateV1: P + "state:v1-backup",
  stateV2: P + "state:v2-backup",
  adminPass: P + "admin-pass",
  authRev: P + "rev:auth", // changes when the admin password changes: open admin pages check their session
  statePre: (id) => P + "state:pre-" + id, // the menu as it was before a one-time update (prices, photos)
  patchesDone: P + "patches-done", // the one-time updates already applied, also kept outside the menu record
  patchesUndone: P + "patches-undone", // one-time updates cancelled with tools/rollback-v4.mjs
  notif: (id) => P + "notif:" + id, // one NEW_ORDER_CREATED event (or a test) and its deliveries
  notifD: (id, d) => P + "notif:" + id + ":" + d,
  notifLock: (id, d) => P + "notif-lock:" + id + ":" + d,
  notifs: P + "notifs", // sorted set: latest events, for the history in the admin
  notifCfg: P + "notify-settings",
  pushSubs: P + "push-subs",
  vapid: P + "vapid",
  providerRef: (ref) => P + "notif-ref:" + ref, // provider message id -> delivery, for delivery receipts
  notifSecret: P + "notif-secret", // signs the receipts sent back by the admin devices (push)
  notifGroupMember: (g, u) => P + "notif-gm:" + g + ":" + u, // is this admin in the Telegram group of the alerts (10 min)
  // V6 · forfaits
  forfait: (id) => P + "forfait:" + id,
  forfaits: P + "forfaits", // sorted set: every forfait, by creation time
  forfaitsLive: P + "forfaits-live", // sorted set: forfaits waiting for payment or in progress (the daily tick reads it)
  fseq: P + "forfait-seq",
  forfaitTick: P + "forfait-tick", // at most one tick a minute from /api/pulse
  forfaitDone: P + "forfait-done", // the last « phase » of the day (date + before / after 08:00) fully processed
};

// ---------------------------------------------------------------- http helpers
// Every response carries Cache-Control: no-store unless the route sets its own caching.
export function send(res, code, body, headers = {}) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}
export async function body(req) {
  if (req.body !== undefined && req.body !== null && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return null; } }
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 4_000_000) return null; chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"); } catch { return null; }
}
export function ip(req) {
  return String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "local").split(",")[0].trim();
}
export function query(req) {
  return new URL(req.url, "http://x").searchParams;
}
// Wraps a handler: method routing, JSON errors, never leaks internals.
export function handler(routes) {
  return async (req, res) => {
    const fn = routes[req.method];
    if (!fn) return send(res, 405, { ok: false, error: "Méthode non autorisée." }, { Allow: Object.keys(routes).join(", ") });
    try { await fn(req, res); }
    catch (e) {
      if (e && e.status) return send(res, e.status, { ok: false, error: e.message });
      if (e && e.message === "NO_DATABASE") return send(res, 503, { ok: false, error: "Base de données non connectée (ajoutez Upstash Redis au projet Vercel)." });
      console.error(e);
      send(res, 500, { ok: false, error: "Erreur du serveur, réessayez dans un instant." });
    }
  };
}
export function fail(status, message) { const e = new Error(message); e.status = status; throw e; }

// ---------------------------------------------------------------- rate limit
export async function limit(key, max, seconds) {
  const r = await db();
  const n = await r.incr(K.rl(key));
  if (n === 1) await r.expire(K.rl(key), seconds);
  if (n > max) fail(429, "Trop de tentatives, réessayez dans quelques minutes.");
}

// ---------------------------------------------------------------- admin auth
// The admin password: ADMIN_PASSWORD (Vercel environment variable) until it is changed from the admin
// (Paramètres). A changed password is kept in the database as a salted scrypt hash, never in clear.
// Recovery when it is forgotten: put a new ADMIN_PASSWORD in Vercel and redeploy: a different
// ADMIN_PASSWORD always takes over again from the password changed in the admin.
// A login returns a signed token valid 12 hours: "<expiry>.<hmac>". Changing the password signs
// out every session (both admins log in again with the new password).
const sha = (v) => crypto.createHash("sha256").update(String(v)).digest();
function envPassword() {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) fail(500, "ADMIN_PASSWORD n'est pas configuré sur le serveur.");
  return pw;
}
const envMark = (pw) => sha("plateli-env:" + pw).toString("base64url");
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(String(pw), Buffer.from(salt, "base64url"), 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
async function storedPassword() {
  const pw = envPassword();
  const rec = await (await db()).get(K.adminPass);
  return rec && rec.hash && rec.salt && rec.env === envMark(pw) ? rec : null;
}
async function secret() {
  const rec = await storedPassword();
  return sha("plateli-admin:" + (rec ? "db:" + rec.hash : envPassword()));
}
export async function checkPassword(given) {
  const rec = await storedPassword();
  if (rec) return crypto.timingSafeEqual(await scrypt(String(given ?? ""), rec.salt), Buffer.from(rec.hash, "base64url"));
  return crypto.timingSafeEqual(sha(String(given ?? "")), sha(envPassword()));
}
export async function setPassword(next) {
  const salt = crypto.randomBytes(16).toString("base64url");
  const hash = (await scrypt(next, salt)).toString("base64url");
  const r = await db();
  await r.set(K.adminPass, { salt, hash, env: envMark(envPassword()), at: Date.now() });
  await r.incr(K.authRev);
}
export async function makeToken() {
  const exp = Date.now() + 12 * 3600 * 1000;
  const sig = crypto.createHmac("sha256", await secret()).update(String(exp)).digest("base64url");
  return `${exp}.${sig}`;
}
export async function requireAdmin(req) {
  const h = String(req.headers.authorization || "");
  const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  const [exp, sig] = tok.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) fail(401, "Session admin expirée, reconnectez-vous.");
  const want = crypto.createHmac("sha256", await secret()).update(String(exp)).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) fail(401, "Session admin invalide, reconnectez-vous.");
}

// ---------------------------------------------------------------- menu (V3 format, V4 updates)
// The menu lives in one record (plateli:state). An older saved menu is migrated the first time it
// is read; the old record is kept untouched under plateli:state:v1-backup or plateli:state:v2-backup.
// A one-time update (V4: +1 DT on three sections, two new photos) runs once on the saved menu; the menu as it
// was before is kept under plateli:state:pre-<update id> (rollback: npm run restore, see README).
// A copy of the applied update ids is kept apart (plateli:patches-done): if an older version of the site
// (which does not know menu.patches) saves the menu in between, the +1 DT is still never applied twice.
async function withDone(r, st) {
  if (!st || st.v !== core.CORE_VERSION) return st;
  const done = (await r.get(K.patchesDone)) || [];
  const have = Array.isArray(st.patches) ? st.patches : [];
  const add = done.filter((x) => !have.includes(x));
  return add.length ? { ...st, patches: [...have, ...add] } : st;
}
export async function loadMenu() {
  const r = await db();
  let st = await withDone(r, await r.get(K.state));
  let { menu, migrated } = core.migrateMenu(st);
  if (migrated && st) {
    // written once, under the menu lock: two first visits at the same moment cannot apply an update twice,
    // and a slow one cannot overwrite an admin change made in between
    return withLock("state", async () => {
      st = await withDone(r, await r.get(K.state));
      const m = core.migrateMenu(st);
      const theme = st && typeof st.theme === "object" ? st.theme : null;
      let rev = Number(st && st.rev) || 0;
      if (m.migrated && st) {
        await r.set(m.from === 3 ? K.statePre(m.patches.join("+")) : m.from === 2 ? K.stateV2 : K.stateV1, st, { nx: true });
        rev = await r.incr(K.menuRev);
        await r.set(K.state, { ...m.menu, theme, rev, updatedAt: Date.now() });
        await r.set(K.patchesDone, m.menu.patches);
      }
      return { menu: m.menu, theme, rev };
    });
  }
  const theme = st && typeof st.theme === "object" ? st.theme : null;
  return { menu, theme, rev: Number(st && st.rev) || 0 };
}
// A short lock around read-change-write of one record (the menu): concurrent saves wait their turn (max ~4 s).
// It expires by itself after 8 s, so a crashed function never blocks the site.
export async function withLock(name, fn) {
  const r = await db(), key = P + "lock:" + name, me = "L" + crypto.randomBytes(6).toString("hex");
  for (let i = 0; i < 80; i++) {
    if (await r.set(key, me, { nx: true, ex: 8 })) {
      try { return await fn(); } finally { if ((await r.get(key)) === me) await r.del(key); }
    }
    await new Promise((ok) => setTimeout(ok, 50));
  }
  fail(503, "Le serveur est occupé, réessayez dans un instant.");
}
export async function bump(kind) { return (await db()).incr(kind === "menu" ? K.menuRev : K.ordersRev); }
export const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

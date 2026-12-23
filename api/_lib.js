// Shared server code for the PLATELI API (Vercel Functions, Node.js runtime).
// Files whose name starts with "_" are not exposed as endpoints by Vercel.
import crypto from "node:crypto";
import DEFAULT_MENU from "./_defaults.js";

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
    async set(k, v, o) { g.kv.set(k, clone(v)); if (o?.ex) g.exp.set(k, Date.now() + o.ex * 1000); return "OK"; },
    async del(k) { g.kv.delete(k); g.z.delete(k); return 1; },
    async incr(k) { const v = (alive(k) ? Number(g.kv.get(k)) : 0) + 1; g.kv.set(k, v); return v; },
    async expire(k, s) { g.exp.set(k, Date.now() + s * 1000); return 1; },
    async mget(...ks) { return ks.map((k) => (alive(k) ? clone(g.kv.get(k)) : null)); },
    async zadd(k, { score, member }) { const z = g.z.get(k) || new Map(); z.set(member, score); g.z.set(k, z); return 1; },
    async zrange(k, a, b, o) { const z = [...(g.z.get(k) || new Map()).entries()].sort((x, y) => x[1] - y[1]).map((e) => e[0]); if (o?.rev) z.reverse(); return z.slice(a, b + 1); },
  };
}
export const K = {
  state: P + "state",
  seq: P + "order-seq",
  order: (id) => P + "order:" + id,
  orders: P + "orders",
  img: (id) => P + "img:" + id,
  rl: (k) => P + "rl:" + k,
};

// ---------------------------------------------------------------- http helpers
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
// The admin password lives only in the ADMIN_PASSWORD environment variable.
// A login returns a signed token valid 12 hours: "<expiry>.<hmac>".
function secret() {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) fail(500, "ADMIN_PASSWORD n'est pas configuré sur le serveur.");
  return crypto.createHash("sha256").update("plateli-admin:" + pw).digest();
}
export function checkPassword(given) {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) fail(500, "ADMIN_PASSWORD n'est pas configuré sur le serveur.");
  const a = crypto.createHash("sha256").update(String(given || "")).digest();
  const b = crypto.createHash("sha256").update(pw).digest();
  return crypto.timingSafeEqual(a, b);
}
export function makeToken() {
  const exp = Date.now() + 12 * 3600 * 1000;
  const sig = crypto.createHmac("sha256", secret()).update(String(exp)).digest("base64url");
  return `${exp}.${sig}`;
}
export function requireAdmin(req) {
  const h = String(req.headers.authorization || "");
  const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  const [exp, sig] = tok.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) fail(401, "Session admin expirée, reconnectez-vous.");
  const want = crypto.createHmac("sha256", secret()).update(String(exp)).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) fail(401, "Session admin invalide, reconnectez-vous.");
}

// ---------------------------------------------------------------- menu + pricing
// _defaults.js is generated from the defaults in index.html (same menu the site shows
// before the admin saves anything).
export function defaults() { return DEFAULT_MENU; }
export async function loadState() {
  const r = await db();
  return (await r.get(K.state)) || null;
}
export async function menu() {
  const st = await loadState();
  const d = defaults();
  return {
    ings: st?.ings || d.ings, dishes: st?.dishes || d.dishes, drinks: st?.drinks || d.drinks, packs: st?.packs || d.packs,
    settings: { fee: 2000, ...(d.settings || {}), ...(st?.settings || {}) },
  };
}
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
// Recomputes the price of one cart line from the menu on the server: what the browser
// sends as a price is ignored.
export function priceLine(m, it) {
  if (!it || typeof it !== "object") fail(400, "Article invalide.");
  const q = Number(it.q);
  if (!int(q, 1, 20)) fail(400, "Quantité invalide.");
  const ING = (id) => m.ings.find((x) => x.id === id);
  const usable = (x) => x && x.on !== false;
  if (it.k === "d") {
    const d = m.dishes.find((x) => x.id === it.ref);
    if (!d || d.on === false || [d.base, ...Object.keys(d.ing || {})].some((id) => ING(id) && ING(id).on === false)) fail(409, `« ${d ? d.n : "Ce plat"} » n'est plus disponible.`);
    return { k: "d", ref: d.id, n: d.n, q, p: d.p };
  }
  if (it.k === "k") {
    const k = m.drinks.find((x) => x.id === it.ref);
    if (!k || k.on === false) fail(409, `« ${k ? k.n : "Ce drink"} » n'est plus disponible.`);
    return { k: "k", ref: k.id, n: k.n, q, p: k.p };
  }
  if (it.k === "p") {
    const k = m.packs.find((x) => x.id === it.ref);
    if (!k || k.on === false) fail(409, `« ${k ? k.n : "Ce pack"} » n'est plus disponible.`);
    return { k: "p", ref: k.id, n: k.n, q, p: k.p };
  }
  if (it.k === "c") {
    const sel = it.sel || {};
    const base = ING(sel.base);
    if (!usable(base) || base.g !== "base") fail(409, "La base choisie n'est plus disponible.");
    const ing = {};
    for (const [id, n] of Object.entries(sel.ing || {})) {
      const x = ING(id);
      if (!n) continue;
      if (!usable(x) || x.g === "base") fail(409, `« ${x ? x.n : id} » n'est plus disponible.`);
      if (!int(n, 1, x.max ?? 2)) fail(400, `Trop de portions de « ${x.n} ».`);
      ing[id] = n;
    }
    const fd = sel.from && m.dishes.find((d) => d.id === sel.from && d.base === sel.base && d.on !== false);
    let p, n;
    if (fd) {
      p = fd.p + Object.entries(ing).reduce((s, [id, k]) => s + ING(id).p * k, 0);
      n = fd.n + (Object.keys(ing).length ? " + options" : "");
    } else {
      p = base.p + Object.entries(ing).reduce((s, [id, k]) => s + ING(id).p * k, 0);
      const firstSauce = Object.keys(ing).find((id) => ING(id).g === "sauce");
      if (firstSauce) p -= ING(firstSauce).p; // first sauce free
      n = "Ma création · " + base.n.split(" ")[0];
    }
    return { k: "c", n, q, p, sel: { base: base.id, ing, from: fd ? fd.id : null } };
  }
  fail(400, "Article invalide.");
}
export const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

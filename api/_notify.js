// PLATELI V6 · notifications of new orders (and, from V6, new forfaits) to the admins (three since V5: ADMIN_COUNT).
//
// One central event, NEW_ORDER_CREATED, is emitted by POST /api/orders only after the order is saved in the
// database. Each channel then works on its own: one failing never stops another, and never the order.
//
//   in the admin page (client side, see index.html): live dashboard, sound, browser notification
//   server side (this file):  push   Web Push to every admin device that turned it on (free)
//                              telegram  Telegram bot message to each admin (free)
//                              sms       SMS through a paid provider: twilio | http (any HTTP API) | mock
//                              whatsapp  WhatsApp Cloud API (Meta) with an approved template | mock
//
// Each event is written once (SET NX on plateli:notif:<order id>): the same order never notifies twice.
// Each delivery (channel × admin) has its own record and lock, is tried up to 4 times with growing delays,
// and keeps its status: pending, sending, retry, accepted (handed to the provider), sent (confirmed by the
// service), delivered / read (receipt from the provider), failed, mock (test mode: nothing sent), skipped.
// A delivery is never shown as delivered without a receipt from the provider.
// Secrets (tokens, keys) come from environment variables only and never leave the server.
import crypto from "node:crypto";
import webpush from "web-push";
import { db, K, core } from "./_lib.js";

const E = (k) => String(process.env[k] ?? "").trim();
const TZ = "Africa/Tunis";
export const SERVER_CHANNELS = ["push", "telegram", "sms", "whatsapp"];
const PER_ADMIN = new Set(["telegram", "sms", "whatsapp"]);
const MAX_TRIES = 4;
const BACKOFF = [15e3, 60e3, 5 * 60e3]; // after try 1, 2, 3 (then failed; the admin can retry by hand)
const DONE = new Set(["accepted", "sent", "delivered", "read", "mock", "skipped"]);
const RANK = { accepted: 1, sent: 1, delivered: 2, read: 3 };
const HISTORY_MAX = 300;
export const ADMIN_COUNT = 3; // V5: a third admin (Nada). Recipients are numbered 1..3 (ADMIN_PHONE_3, TELEGRAM_CHAT_ID_ADMIN_3).
const SLOTS = Array.from({ length: ADMIN_COUNT }, (_, i) => i);

// ---------------------------------------------------------------- settings (kept in the database, never secrets)
const DEFAULT_CFG = { enabled: { push: true, telegram: true, sms: true, whatsapp: true }, admins: [{ name: "Admin 1" }, { name: "Admin 2" }, { name: "Nada" }] };
export async function loadCfg() {
  const c = (await (await db()).get(K.notifCfg)) || {};
  const admins = SLOTS.map((i) => ({ name: "Admin " + (i + 1), phone: "", tg: "", tgName: "", ...(DEFAULT_CFG.admins[i] || {}), ...((c.admins || [])[i] || {}) }));
  return { enabled: { ...DEFAULT_CFG.enabled, ...(c.enabled || {}) }, admins, group: c.group && c.group.id ? { id: String(c.group.id), name: String(c.group.name || "Groupe") } : null };
}
export async function saveCfg(patch) {
  const cur = await loadCfg();
  const next = { enabled: { ...cur.enabled }, admins: cur.admins.map((a) => ({ ...a })), group: cur.group };
  // V5: a Telegram group where the bot posts each order once ({ id: "-100…", name } ; { id: "" } unlinks it)
  if (patch.group && typeof patch.group === "object") {
    const id = String(patch.group.id ?? "").trim();
    if (id && !/^-\d{3,20}$/.test(id)) throw Object.assign(new Error("Identifiant de groupe Telegram invalide."), { status: 400 });
    next.group = id ? { id, name: String(patch.group.name || "Groupe").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60) || "Groupe" } : null;
  }
  if (patch.enabled && typeof patch.enabled === "object") for (const ch of SERVER_CHANNELS) if (typeof patch.enabled[ch] === "boolean") next.enabled[ch] = patch.enabled[ch];
  if (Array.isArray(patch.admins)) patch.admins.slice(0, ADMIN_COUNT).forEach((a, i) => {
    if (!a || typeof a !== "object") return;
    const t = next.admins[i];
    if (typeof a.name === "string") t.name = a.name.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 30) || "Admin " + (i + 1);
    if (typeof a.phone === "string") { const p = a.phone.trim() ? normPhone(a.phone) : ""; if (a.phone.trim() && !p) throw Object.assign(new Error(`Numéro invalide pour ${t.name} : format +216 XX XXX XXX.`), { status: 400 }); t.phone = p; }
    if (typeof a.tg === "string") { if (a.tg && !/^-?\d{3,20}$/.test(a.tg)) throw Object.assign(new Error("Identifiant Telegram invalide."), { status: 400 }); t.tg = a.tg; t.tgName = a.tg ? String(a.tgName || "").replace(/[\u0000-\u001f<>]/g, "").slice(0, 40) : ""; }
  });
  await (await db()).set(K.notifCfg, next);
  return next;
}

// ---------------------------------------------------------------- phones and recipients
export function normPhone(v) {
  let p = String(v || "").replace(/[\s.()-]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (/^\d{8}$/.test(p)) p = "+216" + p; // a Tunisian number written without its code
  return /^\+\d{8,15}$/.test(p) ? p : "";
}
export const maskPhone = (p) => (p ? `${p.slice(0, 4)} •• ••• ${p.slice(-3)}` : "");
const maskDigits = (s) => String(s).replace(/\+?\d[\d ]{6,}\d/g, (m) => maskPhone("+" + m.replace(/\D/g, "")));
// an error text shown in the admin never carries a credential, even if a provider echoes it back
const SECRET_VARS = ["TELEGRAM_BOT_TOKEN", "SMS_API_KEY", "SMS_API_SECRET", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_APP_SECRET", "VAPID_PRIVATE_KEY", "NOTIFY_SECRET"];
const scrub = (s) => SECRET_VARS.reduce((t, k) => { const v = E(k); return v.length >= 6 ? t.split(v).join("•••") : t; }, String(s));
function recipients(cfg) {
  return SLOTS.map((i) => {
    const a = cfg.admins[i] || {};
    const envPhone = normPhone(E(`ADMIN_PHONE_${i + 1}`)), envTg = E(`TELEGRAM_CHAT_ID_ADMIN_${i + 1}`);
    return { i, name: a.name || "Admin " + (i + 1), phone: a.phone || envPhone, phoneSrc: a.phone ? "admin" : envPhone ? "env" : "", tg: a.tg || envTg, tgSrc: a.tg ? "admin" : envTg ? "env" : "", tgName: a.tg ? a.tgName : "" };
  });
}

// The Telegram group of the alerts (V5): linked from the admin, or TELEGRAM_GROUP_CHAT_ID in Vercel.
export function groupOf(cfg) {
  if (cfg.group && cfg.group.id) return { ...cfg.group, src: "admin" };
  const env = E("TELEGRAM_GROUP_CHAT_ID");
  return /^-\d{3,20}$/.test(env) ? { id: env, name: "Groupe des alertes", src: "env" } : null;
}
// Which linked admins are members of the group (Bot API getChatMember). Kept 10 minutes. On any doubt (Telegram
// not answering, not a member), the admin is treated as absent and gets the private message: a duplicate is
// better than a missed order.
async function groupMembers(group, ids) {
  const token = E("TELEGRAM_BOT_TOKEN"), r = await db(), base = E("TELEGRAM_API_BASE") || "https://api.telegram.org";
  const out = new Set();
  await Promise.all(ids.filter((x) => /^\d+$/.test(x)).map(async (uid) => {
    const key = P_GM(group.id, uid);
    const cached = await r.get(key); // Upstash may give back the number 1 for "1"
    if (cached !== null && cached !== undefined) { if (String(cached) === "1") out.add(uid); return; }
    try {
      const res = await http(`${base}/bot${token}/getChatMember?chat_id=${encodeURIComponent(group.id)}&user_id=${uid}`, { timeout: 4000 });
      const st = res.data?.ok ? res.data.result?.status : null;
      if (!st) return;
      const member = ["creator", "administrator", "member"].includes(st) || (st === "restricted" && res.data.result.is_member);
      await r.set(key, member ? "1" : "0", { ex: 600 });
      if (member) out.add(uid);
    } catch {}
  }));
  return out;
}
const P_GM = (g, u) => K.notifGroupMember(g, u);

// ---------------------------------------------------------------- what each channel needs (no secret is ever returned)
export const publicUrl = () => (E("PUBLIC_URL") || (E("VERCEL_PROJECT_PRODUCTION_URL") ? "https://" + E("VERCEL_PROJECT_PRODUCTION_URL") : "http://localhost:3000")).replace(/\/+$/, "");
const smsProvider = () => (E("SMS_PROVIDER") || "none").toLowerCase();
const waProvider = () => (E("WHATSAPP_PROVIDER") || "none").toLowerCase();
export function channelInfo() {
  const sp = smsProvider(), wp = waProvider();
  const sms = sp === "mock" ? { ok: true, mock: true }
    : sp === "twilio" ? (E("SMS_API_KEY") && E("SMS_API_SECRET") && (E("SMS_FROM") || E("SMS_MESSAGING_SERVICE_SID")) ? { ok: true } : { ok: false, missing: "SMS_API_KEY, SMS_API_SECRET et SMS_FROM (ou SMS_MESSAGING_SERVICE_SID)" })
    : sp === "http" ? (E("SMS_HTTP_URL") ? { ok: true } : { ok: false, missing: "SMS_HTTP_URL" })
    : { ok: false, missing: "SMS_PROVIDER (twilio, http ou mock)" };
  const whatsapp = wp === "mock" ? { ok: true, mock: true }
    : wp === "meta" ? (E("WHATSAPP_ACCESS_TOKEN") && E("WHATSAPP_PHONE_NUMBER_ID") ? { ok: true } : { ok: false, missing: "WHATSAPP_ACCESS_TOKEN et WHATSAPP_PHONE_NUMBER_ID" })
    : { ok: false, missing: "WHATSAPP_PROVIDER (meta ou mock)" };
  return {
    push: { ok: true, provider: "webpush", vapid: E("VAPID_PUBLIC_KEY") && E("VAPID_PRIVATE_KEY") ? "env" : "auto" },
    telegram: E("TELEGRAM_BOT_TOKEN") ? { ok: true, provider: "telegram" } : { ok: false, provider: "telegram", missing: "TELEGRAM_BOT_TOKEN" },
    sms: { provider: sp, ...sms, receipts: sp === "twilio" ? !!E("PUBLIC_URL") || !!E("VERCEL_PROJECT_PRODUCTION_URL") : false },
    whatsapp: { provider: wp, ...whatsapp, template: E("WHATSAPP_TEMPLATE") || "nouvelle_commande", lang: E("WHATSAPP_TEMPLATE_LANG") || "fr", receipts: wp === "meta" ? !!(E("WHATSAPP_APP_SECRET") && E("WHATSAPP_VERIFY_TOKEN")) : false },
  };
}

// ---------------------------------------------------------------- the message
const hhmm = (t) => new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(t);
const short = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
function facts(ev) {
  const o = ev.order || {}, fz = o.forfait || null;
  return { no: o.id || ev.id, name: short(o.name, 30) || "client", total: core.fmtDT(o.total || 0), time: hhmm(o.at || ev.at), n: o.n || 0, zone: short(o.zone, 28), fz,
    // V6: a day of a forfait is already paid (only a difference after a change of dish is collected)
    paid: fz ? (o.total > 0 ? `payé (forfait) + ${core.fmtDT(o.total)} à encaisser` : "payé (forfait)") : "" };
}
// SMS: plain characters only (no long dash, no middle dot) so it stays one 160-character SMS
export function message(ev) {
  const f = facts(ev);
  const zone = f.zone ? " " + f.zone.split("/")[0].replace("…", "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").slice(0, 20).trim() : "";
  const admin = `Admin: ${publicUrl().replace(/^https?:\/\//, "")}/#admin`;
  const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (ev.kind === "forfait") { const x = ev.forfait || {}; return `PLATELI: nouveau forfait ${f.no} (${plain(x.plan || "")}). Client: ${f.name}. A encaisser avant le debut: ${f.total}. Debut ${x.start || ""}${zone}. ${admin}`; }
  if (f.fz) return `PLATELI: livraison forfait ${f.no} (${f.fz.id} jour ${f.fz.n}/${f.fz.of}, ${f.fz.slot}). Client: ${f.name}. ${plain(f.paid)}. Livraison${zone}. ${admin}`;
  const head = ev.kind === "test" ? "PLATELI: TEST des alertes, aucune commande." : `PLATELI: nouvelle commande ${f.no}.`;
  return `${head} Client: ${f.name}. Total: ${f.total}. Livraison${zone}. ${f.time}. ${admin}`;
}

// ---------------------------------------------------------------- the central event
const HANDLERS = { NEW_ORDER_CREATED: [(order) => dispatch(orderEvent(order))], NEW_FORFAIT_CREATED: [(f) => dispatch(forfaitEvent(f))] };
const inflight = new Set();
// Emit an event: the handlers run in the background (waitUntil on Vercel). Returns a promise for tests.
export function emit(type, payload) {
  const p = Promise.allSettled((HANDLERS[type] || []).map((h) => h(payload))).then(() => undefined);
  inflight.add(p); p.finally(() => inflight.delete(p));
  return p;
}
export const settle = () => Promise.allSettled([...inflight]); // tests: wait for background work
function orderEvent(o) {
  const fz = o.forfait ? { id: o.forfait.id, n: o.forfait.n, of: o.forfait.of, slot: o.forfait.slotText || o.forfait.slot } : undefined;
  return { id: o.id, kind: "order", at: Date.now(), order: { id: o.id, name: o.name, total: o.total, at: o.at, zone: o.zone ? o.zone.name : "", n: (o.items || []).reduce((s, i) => s + (i.q || 0), 0), ...(fz ? { forfait: fz } : {}) } };
}
// V6: a new forfait sent from the site (to collect before it starts)
function forfaitEvent(f) {
  const slot = (core.FORFAIT_SLOTS.find((s) => s.id === f.slot) || {}).label || f.slot;
  return { id: f.id, kind: "forfait", at: Date.now(), forfait: { plan: f.planName, start: core.dateFR(f.start), slot, days: f.days.length }, order: { id: f.id, name: f.name, total: f.total, at: f.at, zone: f.zone ? f.zone.name : "", n: f.days.reduce((s, d) => s + d.items.length, 0) } };
}
export function testEvent(ch, who) {
  return { id: "T-" + Date.now().toString(36) + crypto.randomBytes(2).toString("hex"), kind: "test", at: Date.now(), only: { ch, who }, order: { id: "TEST", name: "Test PLATELI", total: 0, at: Date.now(), n: 0 } };
}

// Plans the deliveries of an event, writes it once, then tries them all in parallel.
export async function dispatch(ev, { wait = true } = {}) {
  const r = await db();
  const cfg = await loadCfg(), info = channelInfo(), rcp = recipients(cfg);
  const plan = [];
  const devices = ((await r.get(K.pushSubs)) || []).length;
  for (const ch of SERVER_CHANNELS) {
    if (ev.only && ev.only.ch !== ch) continue;
    if (!ev.only && (!cfg.enabled[ch] || !info[ch].ok)) continue; // off, or not set up: no record
    if (!ev.only && ch === "push" && !devices) continue; // no admin device has turned push on yet
    if (!PER_ADMIN.has(ch)) { plan.push({ k: ch + ":all", ch, who: "all" }); continue; }
    let inGroup = new Set(), group = null;
    if (ch === "telegram" && (group = groupOf(cfg)) && (!ev.only || ev.only.who === "group" || ev.only.who === "all")) {
      plan.push({ k: "telegram:group", ch, who: "group" });
      if (!ev.only) inGroup = await groupMembers(group, rcp.map((p) => p.tg).filter(Boolean));
    }
    if (ev.only && ev.only.who === "group") continue;
    const seenTo = new Map();
    for (const p of rcp) {
      const to = ch === "telegram" ? p.tg : p.phone;
      const twin = to && seenTo.get(to);
      if (to && !twin) seenTo.set(to, p.name);
      if (ev.only && ev.only.who !== "all" && Number(ev.only.who) !== p.i) continue;
      // the same chat or number linked to two admins: one message only (the first admin's), never a duplicate
      const skip = to && inGroup.has(to) ? `Reçoit l'alerte dans le groupe « ${group.name} » : message non doublé.`
        : !to ? (ch === "telegram" ? (group ? `Pas de chat privé lié pour ${p.name} : l'alerte va dans le groupe « ${group.name} ».` : `Aucun chat Telegram lié pour ${p.name}.`) : `Aucun numéro pour ${p.name} (ADMIN_PHONE_${p.i + 1}).`)
        : twin && !ev.only ? `Même ${ch === "telegram" ? "chat Telegram" : "numéro"} que ${twin} : message non doublé.` : "";
      plan.push({ k: `${ch}:${p.i}`, ch, who: p.i, skip });
    }
  }
  ev.keys = plan.map((d) => d.k);
  if (!(await r.set(K.notif(ev.id), ev, { nx: true }))) return { id: ev.id, duplicate: true };
  const now = Date.now();
  for (const d of plan) {
    // a missing address: skipped for an order (shown in the history), failed for a test (said clearly)
    const rec = { k: d.k, ch: d.ch, who: d.who, status: d.skip ? (ev.only ? "failed" : "skipped") : "pending", tries: 0, at: now, updatedAt: now, error: d.skip || null };
    await r.set(K.notifD(ev.id, d.k), rec);
  }
  await r.zadd(K.notifs, { score: ev.at, member: ev.id });
  trim().catch(() => {});
  const work = Promise.allSettled(plan.filter((d) => !d.skip).map((d) => run(ev.id, d.k)));
  if (wait) await work;
  return { id: ev.id };
}
// in the background call: try twice (the second after 1.5 s); later tries come from tick()
async function run(id, k) {
  for (let n = 0; n < 2; n++) {
    const s = await attempt(id, k);
    if (s !== "retry") return s;
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  return "retry";
}
async function trim() {
  const r = await db();
  const n = await r.zcard(K.notifs);
  if (n <= HISTORY_MAX) return;
  const old = await r.zrange(K.notifs, 0, n - HISTORY_MAX - 1);
  for (const id of old) {
    const ev = await r.get(K.notif(id));
    for (const k of (ev && ev.keys) || []) await r.del(K.notifD(id, k));
    await r.del(K.notif(id));
    await r.zrem(K.notifs, id);
  }
}

// One try of one delivery, under its own lock: two processes never send the same message twice.
export async function attempt(id, k, { manual = false } = {}) {
  const r = await db();
  if (!(await r.set(K.notifLock(id, k), "1", { nx: true, ex: 30 }))) return "busy";
  try {
    const ev = await r.get(K.notif(id));
    if (!ev) return "gone";
    const d = (await r.get(K.notifD(id, k))) || { k, ch: k.split(":")[0], who: k.split(":")[1], status: "pending", tries: 0, at: Date.now() };
    if (DONE.has(d.status) && !(manual && d.status === "skipped")) return d.status;
    if (d.status === "failed" && !manual) return "failed";
    if (manual) d.max = (d.tries || 0) + 2;
    d.status = "sending"; d.tries = (d.tries || 0) + 1; d.updatedAt = Date.now();
    await r.set(K.notifD(id, k), d);
    try {
      const out = await deliver(ev, d);
      Object.assign(d, { status: out.status, ref: out.ref || null, detail: out.detail || "", error: null, nextAt: null, doneAt: Date.now() });
      if (out.ref) await r.set(K.providerRef(d.ch + ":" + out.ref), { id, k }, { ex: 14 * 86400 });
    } catch (e) {
      d.error = maskDigits(scrub(e && e.message ? e.message : e)).slice(0, 300);
      const limitTries = d.max || MAX_TRIES;
      if ((e && e.permanent) || d.tries >= limitTries) { d.status = "failed"; d.nextAt = null; }
      else { d.status = "retry"; d.nextAt = Date.now() + BACKOFF[Math.min(d.tries - 1, BACKOFF.length - 1)]; }
    }
    d.updatedAt = Date.now();
    await r.set(K.notifD(id, k), d);
    return d.status;
  } finally {
    await r.del(K.notifLock(id, k));
  }
}
// Retries that are due, a delivery stuck in "sending" (function stopped), or never tried. Called by every
// open admin page about once a minute and after each new order.
export async function tick(max = 10) {
  const r = await db();
  const ids = await r.zrange(K.notifs, 0, 49, { rev: true });
  if (!ids.length) return { tried: 0 };
  const evs = (await r.mget(...ids.map(K.notif))).filter(Boolean);
  const now = Date.now(), due = [];
  for (const ev of evs) {
    if (now - ev.at > 24 * 3600e3) continue;
    const ds = (ev.keys || []).length ? await r.mget(...ev.keys.map((k) => K.notifD(ev.id, k))) : [];
    ds.forEach((d, i) => {
      if (!d) return;
      if ((d.status === "retry" && d.nextAt <= now) || (d.status === "sending" && now - d.updatedAt > 60e3) || (d.status === "pending" && now - d.at > 20e3)) due.push([ev.id, ev.keys[i]]);
    });
  }
  const list = due.slice(0, max);
  await Promise.allSettled(list.map(([id, k]) => attempt(id, k)));
  return { tried: list.length };
}
export async function retry(id, k) {
  const r = await db();
  const ev = await r.get(K.notif(id));
  if (!ev || !(ev.keys || []).includes(k)) return null;
  await attempt(id, k, { manual: true });
  return r.get(K.notifD(id, k));
}

// ---------------------------------------------------------------- history for the admin (no phone, no secret)
export async function history(limit = 30) {
  const r = await db();
  const ids = await r.zrange(K.notifs, 0, limit - 1, { rev: true });
  if (!ids.length) return [];
  const evs = (await r.mget(...ids.map(K.notif))).filter(Boolean);
  const cfg = await loadCfg();
  const out = [];
  for (const ev of evs) {
    const ds = (ev.keys || []).length ? await r.mget(...ev.keys.map((k) => K.notifD(ev.id, k))) : [];
    out.push({
      id: ev.id, kind: ev.kind, at: ev.at, order: ev.kind === "order" ? { id: ev.order.id, name: ev.order.name, total: ev.order.total, at: ev.order.at } : null,
      deliveries: ds.filter(Boolean).map((d) => ({ k: d.k, ch: d.ch, who: d.who, to: d.who === "all" ? "Tous les appareils" : d.who === "group" ? `Groupe « ${groupOf(cfg)?.name || "Telegram"} »` : cfg.admins[d.who]?.name || "Admin", status: d.status, tries: d.tries || 0, detail: d.detail || "", error: d.error || "", updatedAt: d.updatedAt, nextAt: d.nextAt || null })),
    });
  }
  return out;
}

// ---------------------------------------------------------------- providers
class SendError extends Error { constructor(m, permanent = false) { super(m); this.permanent = permanent; } }
async function http(url, { method = "GET", headers = {}, json, form, raw, timeout = 8000 } = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  let body;
  if (json !== undefined) { body = JSON.stringify(json); headers = { "Content-Type": "application/json", ...headers }; }
  else if (form) { body = new URLSearchParams(form).toString(); headers = { "Content-Type": "application/x-www-form-urlencoded", ...headers }; }
  else if (raw !== undefined) body = raw;
  try {
    const res = await fetch(url, { method, headers, body, signal: ctl.signal });
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch {}
    return { status: res.status, ok: res.ok, data, text };
  } catch (e) {
    throw new SendError(e.name === "AbortError" ? "Le fournisseur ne répond pas (délai dépassé)." : "Fournisseur injoignable (réseau).");
  } finally { clearTimeout(t); }
}
// 4xx (except 408/429) = the request itself is wrong (number, credentials, template): retrying will not help
const permanent = (status) => status >= 400 && status < 500 && status !== 408 && status !== 429;

async function deliver(ev, d) {
  if (d.ch === "push") return sendPush(ev, d);
  const cfg = await loadCfg();
  if (d.who === "group") {
    const g = groupOf(cfg);
    if (!g) throw new SendError("Aucun groupe Telegram lié.", true);
    return sendTelegram(ev, { i: "group", name: `le groupe « ${g.name} »`, tg: g.id, group: g });
  }
  const p = recipients(cfg)[Number(d.who)];
  if (!p) throw new SendError("Destinataire inconnu.", true);
  if (d.ch === "telegram") return sendTelegram(ev, p);
  if (d.ch === "sms") return sendSms(ev, p, d);
  if (d.ch === "whatsapp") return sendWhatsapp(ev, p);
  throw new SendError("Canal inconnu.", true);
}

async function sendTelegram(ev, p) {
  const token = E("TELEGRAM_BOT_TOKEN");
  if (!token) throw new SendError("Telegram non configuré (TELEGRAM_BOT_TOKEN).", true);
  if (!p.tg) throw new SendError(`Aucun chat Telegram lié pour ${p.name}.`, true);
  const f = facts(ev);
  const x = ev.forfait || {};
  const text = ev.kind === "test"
    ? `✅ PLATELI · test des alertes\nCe message confirme que ${p.name} reçoit bien les nouvelles commandes sur Telegram.`
    : ev.kind === "forfait"
      ? `🧾 Nouveau forfait ${f.no} · ${x.plan}\nClient : ${f.name}\nÀ encaisser avant le début : ${f.total} (espèces)\n${f.n} plats · ${x.days} jours · début ${x.start} · ${x.slot}\nLivraison${f.zone ? " · " + f.zone : ""}\n${publicUrl()}/#admin`
      : f.fz
        ? `🍱 Livraison forfait ${f.no}\n${f.fz.id} · jour ${f.fz.n}/${f.fz.of} · ${f.fz.slot}\nClient : ${f.name}${f.n ? ` · ${f.n} plat(s)` : ""} · ${f.paid}\nLivraison${f.zone ? " · " + f.zone : ""} · ${f.time}\n${publicUrl()}/#admin`
        : `🛎️ Nouvelle commande ${f.no}\nClient : ${f.name}\nTotal : ${f.total}${f.n ? ` · ${f.n} article(s)` : ""} · espèces\nLivraison${f.zone ? " · " + f.zone : ""} · ${f.time}\n${publicUrl()}/#admin`;
  const url = `${E("TELEGRAM_API_BASE") || "https://api.telegram.org"}/bot${token}/sendMessage`;
  let res = await http(url, { method: "POST", json: { chat_id: p.tg, text, disable_web_page_preview: true } });
  // a group turned into a supergroup gets a new id: Telegram gives it, the link is updated and the message sent there
  const moved = res.data?.parameters?.migrate_to_chat_id;
  if (p.group && moved && p.group.src === "admin") {
    await saveCfg({ group: { id: String(moved), name: p.group.name } });
    res = await http(url, { method: "POST", json: { chat_id: String(moved), text, disable_web_page_preview: true } });
  }
  if (!res.data || res.data.ok !== true) throw new SendError("Telegram : " + String(res.data?.description || "réponse " + res.status).slice(0, 160), permanent(res.status));
  return { status: "sent", ref: String(res.data.result?.message_id ?? ""), detail: "Confirmé par Telegram (message dans le chat)" };
}

async function sendSms(ev, p, d) {
  const prov = smsProvider();
  if (!p.phone) throw new SendError(`Aucun numéro pour ${p.name}.`, true);
  const text = message(ev);
  if (prov === "mock") return { status: "mock", detail: "Mode test (SMS_PROVIDER=mock) : aucun SMS réel envoyé" };
  if (prov === "twilio") {
    const sid = E("SMS_API_KEY"), tok = E("SMS_API_SECRET");
    if (!sid || !tok) throw new SendError("SMS non configuré (SMS_API_KEY / SMS_API_SECRET).", true);
    const form = { To: p.phone, Body: text };
    if (E("SMS_MESSAGING_SERVICE_SID")) form.MessagingServiceSid = E("SMS_MESSAGING_SERVICE_SID"); else form.From = E("SMS_FROM");
    if (channelInfo().sms.receipts) form.StatusCallback = `${publicUrl()}/api/notify-hook?p=twilio`;
    const res = await http(`${E("TWILIO_API_BASE") || "https://api.twilio.com"}/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, { method: "POST", form, headers: { Authorization: "Basic " + Buffer.from(sid + ":" + tok).toString("base64") } });
    if (!res.ok || !res.data?.sid) throw new SendError("Twilio : " + String(res.data?.message || "réponse " + res.status).slice(0, 160), permanent(res.status));
    return { status: "accepted", ref: res.data.sid, detail: `Accepté par Twilio (${res.data.status || "queued"}) · accusé de réception ${form.StatusCallback ? "attendu" : "non configuré (PUBLIC_URL)"}` };
  }
  if (prov === "http") {
    // any provider with an HTTP API. Placeholders: {to} (+216…), {to_digits} (216…), {text}, {from}, {key}, {secret}, {ref}
    const vals = { to: p.phone, to_digits: p.phone.slice(1), text, from: E("SMS_FROM"), key: E("SMS_API_KEY"), secret: E("SMS_API_SECRET"), ref: (ev.id + "-" + d.k).replace(/[^\w-]/g, "") };
    const fill = (tpl, enc) => String(tpl).replace(/\{(\w+)\}/g, (m, n) => (n in vals ? enc(vals[n]) : m));
    const url = fill(E("SMS_HTTP_URL"), encodeURIComponent);
    const method = (E("SMS_HTTP_METHOD") || (E("SMS_HTTP_BODY") ? "POST" : "GET")).toUpperCase();
    let headers = {};
    try { headers = JSON.parse(fill(E("SMS_HTTP_HEADERS") || "{}", (v) => JSON.stringify(String(v)).slice(1, -1))); } catch { throw new SendError("SMS_HTTP_HEADERS n'est pas du JSON valide.", true); }
    const tpl = E("SMS_HTTP_BODY");
    const isJson = tpl.trim().startsWith("{");
    const raw = tpl ? fill(tpl, isJson ? (v) => JSON.stringify(String(v)).slice(1, -1) : encodeURIComponent) : undefined;
    if (raw && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) headers["Content-Type"] = isJson ? "application/json" : "application/x-www-form-urlencoded";
    const res = await http(url, { method, headers, raw });
    const okRe = E("SMS_HTTP_OK") ? new RegExp(E("SMS_HTTP_OK"), "i") : null;
    if (!res.ok || (okRe && !okRe.test(res.text))) throw new SendError(`Fournisseur SMS : réponse ${res.status} ${maskDigits(res.text).replace(/\s+/g, " ").slice(0, 120)}`, permanent(res.status));
    return { status: "accepted", ref: null, detail: "Accepté par le fournisseur SMS (sans accusé de réception)" };
  }
  throw new SendError("SMS non configuré (SMS_PROVIDER).", true);
}

async function sendWhatsapp(ev, p) {
  const prov = waProvider();
  if (!p.phone) throw new SendError(`Aucun numéro pour ${p.name}.`, true);
  if (prov === "mock") return { status: "mock", detail: "Mode test (WHATSAPP_PROVIDER=mock) : aucun message WhatsApp envoyé" };
  if (prov !== "meta") throw new SendError("WhatsApp non configuré (WHATSAPP_PROVIDER).", true);
  const token = E("WHATSAPP_ACCESS_TOKEN"), phoneId = E("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) throw new SendError("WhatsApp non configuré (jeton ou identifiant du numéro).", true);
  const f = facts(ev);
  // the approved template keeps its 4 values; V6: for a forfait, the « total » value says what is collected
  const total = ev.kind === "forfait" ? `${f.total} (forfait, à encaisser avant le début)` : f.fz ? `${f.paid} · ${f.fz.id} jour ${f.fz.n}/${f.fz.of}` : f.total;
  const params = ev.kind === "test" ? ["TEST", "Test PLATELI", core.fmtDT(0), f.time] : [f.no, f.name, total, f.time];
  const res = await http(`${E("WHATSAPP_API_BASE") || "https://graph.facebook.com"}/${E("WHATSAPP_API_VERSION") || "v22.0"}/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST", headers: { Authorization: "Bearer " + token },
    json: { messaging_product: "whatsapp", to: p.phone.slice(1), type: "template", template: { name: E("WHATSAPP_TEMPLATE") || "nouvelle_commande", language: { code: E("WHATSAPP_TEMPLATE_LANG") || "fr" }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text: String(text) })) }] } },
  });
  const wamid = res.data?.messages?.[0]?.id;
  if (!res.ok || !wamid) throw new SendError("WhatsApp : " + String(res.data?.error?.message || "réponse " + res.status).slice(0, 160), permanent(res.status));
  return { status: "accepted", ref: wamid, detail: `Accepté par WhatsApp · ${channelInfo().whatsapp.receipts ? "accusé de réception attendu" : "accusés non configurés (webhook)"}` };
}

// ---------------------------------------------------------------- Web Push
export async function vapidKeys() {
  if (E("VAPID_PUBLIC_KEY") && E("VAPID_PRIVATE_KEY")) return { publicKey: E("VAPID_PUBLIC_KEY"), privateKey: E("VAPID_PRIVATE_KEY") };
  const r = await db();
  let v = await r.get(K.vapid);
  if (!v || !v.publicKey) { await r.set(K.vapid, webpush.generateVAPIDKeys(), { nx: true }); v = await r.get(K.vapid); }
  return v;
}
async function notifSecret() {
  if (E("NOTIFY_SECRET")) return E("NOTIFY_SECRET");
  const r = await db();
  let s = await r.get(K.notifSecret);
  if (!s) { await r.set(K.notifSecret, "s" + crypto.randomBytes(32).toString("base64url"), { nx: true }); s = await r.get(K.notifSecret); }
  return String(s);
}
export async function ackToken(id, k) { return crypto.createHmac("sha256", await notifSecret()).update(id + "|" + k).digest("base64url").slice(0, 32); }
export async function pushDevices() { return ((await (await db()).get(K.pushSubs)) || []).map((s) => ({ id: s.id, label: s.label, at: s.at })); }
// the push services of the browsers (Chrome/Edge/Android, Firefox, Safari/iPhone, Windows): the server only ever posts there
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
function pushHostOk(endpoint) {
  let h = ""; try { h = new URL(endpoint).hostname; } catch { return false; }
  const extra = E("PUSH_ALLOWED_HOSTS").split(",").map((x) => x.trim()).filter(Boolean);
  return [...PUSH_HOSTS, ...extra].some((d) => h === d || h.endsWith("." + d));
}
export async function addPushSub(sub, label) {
  if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000 || !pushHostOk(sub.endpoint) || !sub.keys || typeof sub.keys.p256dh !== "string" || typeof sub.keys.auth !== "string") throw Object.assign(new Error("Abonnement push invalide."), { status: 400 });
  const r = await db();
  const id = crypto.createHash("sha256").update(sub.endpoint).digest("hex").slice(0, 16);
  const list = ((await r.get(K.pushSubs)) || []).filter((s) => s.id !== id);
  list.push({ id, label: String(label || "Appareil").replace(/[\u0000-\u001f<>]/g, "").slice(0, 40), at: Date.now(), sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh.slice(0, 200), auth: sub.keys.auth.slice(0, 100) } } });
  await r.set(K.pushSubs, list.slice(-20));
  return id;
}
export async function removePushSub({ id, endpoint }) {
  const r = await db();
  const want = id || (endpoint ? crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 16) : "");
  const list = (await r.get(K.pushSubs)) || [];
  await r.set(K.pushSubs, list.filter((s) => s.id !== want));
}
async function sendPush(ev, d) {
  const r = await db();
  const subs = (await r.get(K.pushSubs)) || [];
  if (!subs.length) throw new SendError("Aucun appareil abonné : activez « Notifications push » sur chaque téléphone admin.", true);
  const v = await vapidKeys(), f = facts(ev);
  const payload = JSON.stringify(ev.kind === "test"
    ? { title: "PLATELI · test des alertes", body: "Les notifications push arrivent bien sur cet appareil.", tag: "test-" + ev.id, url: "/#admin", ev: ev.id, dk: d.k, ack: await ackToken(ev.id, d.k) }
    : ev.kind === "forfait"
      ? { title: `Nouveau forfait ${f.no}`, body: `${f.name} · ${(ev.forfait || {}).plan || ""} · à encaisser ${f.total}`, tag: "forfait-" + f.no, url: "/#admin", ev: ev.id, dk: d.k, ack: await ackToken(ev.id, d.k) }
      : { title: f.fz ? `Livraison forfait ${f.no}` : `Nouvelle commande ${f.no}`, body: f.fz ? `${f.name} · ${f.fz.id} jour ${f.fz.n}/${f.fz.of} · ${f.paid}` : `${f.name} · ${f.total} · ${f.time}`, tag: "order-" + f.no, order: f.no, url: "/#admin", ev: ev.id, dk: d.k, ack: await ackToken(ev.id, d.k) });
  const opts = { TTL: 3600, urgency: "high", timeout: 8000, vapidDetails: { subject: E("VAPID_SUBJECT") || publicUrl().replace(/^http:\/\/localhost.*/, "https://plateli.vercel.app"), publicKey: v.publicKey, privateKey: v.privateKey } };
  const res = await Promise.allSettled(subs.map((s) => webpush.sendNotification(s.sub, payload, opts)));
  const gone = subs.filter((s, i) => res[i].status === "rejected" && [404, 410].includes(res[i].reason?.statusCode));
  if (gone.length) { const ids = new Set(gone.map((s) => s.id)); const cur = (await r.get(K.pushSubs)) || []; await r.set(K.pushSubs, cur.filter((s) => !ids.has(s.id))); }
  const ok = res.filter((x) => x.status === "fulfilled").length;
  if (!ok) {
    const why = res.find((x) => x.status === "rejected")?.reason;
    throw new SendError(gone.length === subs.length ? "Abonnements expirés : réactivez les notifications push sur les appareils." : "Service push : " + String(why?.statusCode || why?.message || "erreur").slice(0, 120), gone.length === subs.length);
  }
  return { status: "accepted", detail: `Remis au service push de ${ok}/${subs.length} appareil(s)${gone.length ? ` · ${gone.length} abonnement(s) expiré(s) retiré(s)` : ""}` };
}

// ---------------------------------------------------------------- receipts (webhooks): never a downgrade, never a success without proof
export async function receipt(ch, ref, status, error) {
  const r = await db();
  const link = await r.get(K.providerRef(ch + ":" + ref));
  if (!link) return false;
  return markDelivery(link.id, link.k, status, error);
}
export async function markDelivery(id, k, status, error) {
  const r = await db();
  const d = await r.get(K.notifD(id, k));
  if (!d) return false;
  if (status === "failed") {
    if ((RANK[d.status] || 0) >= 2) return true; // delivered or read already: a late failure for another copy is ignored
    Object.assign(d, { status: "failed", error: maskDigits(error || "Refusé par le fournisseur.").slice(0, 300), nextAt: null });
  } else if ((RANK[status] || 0) > (RANK[d.status] || 0) || (d.status === "accepted" && status === "accepted")) {
    d.status = status === "accepted" ? d.status : status;
    d.detail = status === "delivered" ? (d.ch === "push" ? "Reçue par l'appareil (confirmé)" : "Délivré (accusé de réception du fournisseur)") : status === "read" ? "Lu (confirmé par WhatsApp)" : d.detail;
  } else return true;
  d.updatedAt = Date.now();
  await r.set(K.notifD(id, k), d);
  return true;
}

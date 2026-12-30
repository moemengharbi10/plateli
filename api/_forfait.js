// PLATELI V6 · forfaits (subscriptions), server side. Not an endpoint (the name starts with "_").
//
// Life of a forfait:
//   attente  the customer sent it from the site (dishes chosen day by day, priced on the server). The admins are
//            alerted (NEW_FORFAIT_CREATED, same channels as the orders). Nothing is delivered before payment.
//   actif    an admin confirmed the cash payment («  Paiement reçu »). If the first day has passed meanwhile, the
//            planning starts again from tomorrow (same dishes, same order of the days).
//   termine  every day has its order.          annule  cancelled by an admin.
//
// Every day of an active forfait becomes an ordinary order (PL-…) on its day, from 08:00 in Tunis: it goes through the
// usual workflow (Reçue → En préparation → Prête → En route → Livrée), with the usual alerts (NEW_ORDER_CREATED).
// That « materialisation » (tick) is idempotent and runs under a lock per forfait. It is started by the daily Vercel
// cron (vercel.json), by the admin pages and, at most every minute, by the pages that ask /api/pulse: a day never
// waits for an admin to open the board.
import crypto from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { db, K, core, withLock, bump } from "./_lib.js";
import { emit, tick as notifyTick } from "./_notify.js";

export const ORDER_HOUR = 8; // the order of the day is created from 08:00 (Tunis), before the kitchen opens
const TICK_EVERY = 60e3;

export const publicDay = (d) => ({ date: d.date, items: d.items, full: d.full, price: d.price, paidPrice: d.paidPrice ?? null, diff: d.diff || 0, order: d.order ? { id: d.order.id, t: d.order.t } : null, moved: !!d.moved });
// what the customer sees of the forfait (link with its token): never another customer's data
export function publicForfait(f, now = Date.now()) {
  return {
    id: f.id, t: f.t, at: f.at, plan: f.plan, planName: f.planName, perDay: f.perDay, pct: f.pct, slot: f.slot, rest: f.rest, start: f.start,
    zone: f.zone ? f.zone.name : null, addr: f.addr, status: f.status, statusText: core.FORFAIT_STATUS[f.status] || f.status,
    paidAt: f.paidAt || null, cancelledAt: f.cancelledAt || null, postponed: f.postponed || 0, postponeMax: (core.forfaitPlan(f.plan) || {}).postpone || 0,
    full: f.full, price: f.price, discount: f.discount, delivery: f.delivery, fee: f.fee, total: f.total, saved: f.saved,
    days: f.days.map(publicDay), now, editable: f.days.map((d) => !d.order && ["attente", "actif"].includes(f.status) && core.forfaitEditable(d.date, now)),
  };
}
function totals(f) {
  f.full = f.days.reduce((s, d) => s + d.full, 0);
  f.price = f.days.reduce((s, d) => s + d.price, 0);
  f.discount = f.full - f.price;
  f.delivery = f.fee * f.days.length;
  f.total = f.price + f.delivery;
  f.saved = f.discount + f.fee * Math.max(0, f.days.reduce((s, d) => s + d.items.length, 0) - f.days.length);
}
const background = (p) => { const job = p.then(() => notifyTick(5)).catch((e) => console.error("notifications:", e && e.message)); try { waitUntil(job); } catch {} return job; };

// ---------------------------------------------------------------- creation (POST /api/forfaits, already validated)
export async function createForfait({ menu, plan, start, rest, slot, days, name, phone, addr, zone, geo, note, now = Date.now() }) {
  const dates = core.forfaitDates(start, plan.days, rest);
  const priced = days.map((list) => list.map((it) => core.priceForfaitItem(menu, plan, it)));
  const r = await db();
  const n = await r.incr(K.fseq);
  const f = {
    v: 1, id: "F-" + (1000 + n), t: crypto.randomBytes(12).toString("base64url"), at: now,
    plan: plan.id, planName: plan.name, perDay: plan.perDay, pct: plan.pct, slot, rest, start: dates[0],
    name, phone, addr, zone: { id: zone.id, name: zone.name }, ...(geo ? { geo } : {}), note,
    fee: menu.settings.fee,
    days: dates.map((date, i) => ({ date, items: priced[i], full: priced[i].reduce((s, it) => s + it.full, 0), price: priced[i].reduce((s, it) => s + it.p, 0), order: null })),
    status: "attente", history: [{ s: "attente", at: now }], postponed: 0,
  };
  totals(f);
  await r.set(K.forfait(f.id), f);
  await r.zadd(K.forfaits, { score: now, member: f.id });
  await r.zadd(K.forfaitsLive, { score: now, member: f.id });
  await bump("orders");
  background(emit("NEW_FORFAIT_CREATED", f));
  return f;
}

// ---------------------------------------------------------------- changes by the customer (token) or the admin
export async function changeDay(id, i, items, menu, now = Date.now()) {
  return withLock("forfait:" + id, async () => {
    const r = await db(), f = await r.get(K.forfait(id));
    if (!f) throw err(404, "Forfait introuvable.");
    const d = f.days[i];
    if (!d) throw err(400, "Jour inconnu.");
    if (!["attente", "actif"].includes(f.status)) throw err(409, "Ce forfait n'est plus modifiable.");
    if (d.order || !core.forfaitEditable(d.date, now)) throw err(409, `Le ${core.dateFR(d.date)} n'est plus modifiable (jusqu'à ${core.FORFAIT_CHANGE_HOUR}h la veille).`);
    const plan = core.forfaitPlan(f.plan);
    if (!Array.isArray(items) || items.length !== plan.perDay) throw err(400, `Choisis ${plan.perDay} plat${plan.perDay > 1 ? "s" : ""} pour ce jour.`);
    const priced = items.map((it) => core.priceForfaitItem(menu, plan, it && typeof it === "object" ? { pid: it.pid, opts: it.opts } : null));
    d.items = priced; d.full = priced.reduce((s, it) => s + it.full, 0); d.price = priced.reduce((s, it) => s + it.p, 0);
    if (f.status === "attente") totals(f); // nothing paid yet: the amount to pay follows
    else d.diff = d.price - (d.paidPrice ?? d.price); // paid: the difference is settled in cash at that day's delivery
    f.history = [...(f.history || []), { s: "change", day: d.date, at: now }].slice(-60);
    f.updatedAt = now;
    await r.set(K.forfait(id), f); await bump("orders");
    return f;
  });
}
export async function postponeDay(id, i, now = Date.now()) {
  return withLock("forfait:" + id, async () => {
    const r = await db(), f = await r.get(K.forfait(id));
    if (!f) throw err(404, "Forfait introuvable.");
    const d = f.days[i], plan = core.forfaitPlan(f.plan);
    if (!d) throw err(400, "Jour inconnu.");
    if (!["attente", "actif"].includes(f.status)) throw err(409, "Ce forfait n'est plus modifiable.");
    if (d.order || !core.forfaitEditable(d.date, now)) throw err(409, `Le ${core.dateFR(d.date)} ne peut plus être reporté (jusqu'à ${core.FORFAIT_CHANGE_HOUR}h la veille).`);
    if ((f.postponed || 0) >= plan.postpone) throw err(409, `Tu as déjà reporté ${plan.postpone} jours : c'est le maximum pour ce forfait.`);
    const last = f.days.reduce((mx, x) => (x.date > mx ? x.date : mx), f.days[0].date);
    const was = d.date;
    d.date = core.nextDate(last, f.rest); d.moved = true;
    f.days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    f.postponed = (f.postponed || 0) + 1;
    f.history = [...(f.history || []), { s: "report", day: was, to: d.date, at: now }].slice(-60);
    f.updatedAt = now;
    await r.set(K.forfait(id), f); await bump("orders");
    return { f, from: was, to: d.date };
  });
}
// admin: the cash was received -> the forfait starts (its days become orders on their day)
export async function payForfait(id, now = Date.now()) {
  const f = await withLock("forfait:" + id, async () => {
    const r = await db(), f = await r.get(K.forfait(id));
    if (!f) throw err(404, "Forfait introuvable.");
    if (f.status === "actif") return { ...f, already: true };
    if (f.status !== "attente") throw err(409, `Ce forfait est ${core.FORFAIT_STATUS[f.status].toLowerCase()}.`);
    const today = core.tunisToday(now);
    if (f.days[0].date < today) { // the first day has passed: the same days, from tomorrow
      const dates = core.forfaitDates(core.addDays(today, 1), f.days.length, f.rest);
      f.days.forEach((d, n) => { d.date = dates[n]; });
      f.start = dates[0]; f.rebased = true;
    }
    for (const d of f.days) { d.paidPrice = d.price; d.diff = 0; }
    f.status = "actif"; f.paidAt = now; f.paid = f.total;
    f.history = [...(f.history || []), { s: "actif", at: now }].slice(-60);
    f.updatedAt = now;
    await r.set(K.forfait(id), f); await bump("orders");
    return f;
  });
  if (!f.already) await materialize({ now, only: id, force: true });
  return (await (await db()).get(K.forfait(id))) || f;
}
export async function cancelForfait(id, now = Date.now()) {
  return withLock("forfait:" + id, async () => {
    const r = await db(), f = await r.get(K.forfait(id));
    if (!f) throw err(404, "Forfait introuvable.");
    if (f.status === "annule") return f;
    if (f.status === "termine") throw err(409, "Ce forfait est terminé.");
    const left = f.days.filter((d) => !d.order);
    // paid and cancelled: what the customer gets back in cash (days not delivered, at the price paid, delivery included)
    f.refund = f.status === "actif" ? left.reduce((s, d) => s + (d.paidPrice ?? d.price), 0) + f.fee * left.length : 0;
    f.status = "annule"; f.cancelledAt = now;
    f.history = [...(f.history || []), { s: "annule", at: now }].slice(-60);
    f.updatedAt = now;
    await r.set(K.forfait(id), f);
    await r.zrem(K.forfaitsLive, id);
    await bump("orders");
    return f;
  });
}

// ---------------------------------------------------------------- the days become orders (idempotent)
// only: one forfait. force: skip the « at most once a minute » throttle (admin pages, payment, cron).
// Days only become due at two moments: after midnight (a day left from yesterday) and at 08:00. So a full pass is needed
// once per « phase » of the day (date + before / after 08:00); after one succeeds, the pulse costs no database read until
// the next phase. Payment, the admin pages and the customer's page force a pass (they never wait for the phase).
const phaseOf = (t) => t.date + (t.hour >= ORDER_HOUR ? "b" : "a");
export async function materialize({ now = Date.now(), only = null, force = false } = {}) {
  const r = await db();
  const t = core.tunisParts(now), phase = phaseOf(t);
  if (!force) {
    const g = globalThis.__plateliFTick || 0;
    if (now - g < TICK_EVERY || globalThis.__plateliFDone === phase) return { created: [], skipped: true };
    globalThis.__plateliFTick = now;
    if ((await r.get(K.forfaitDone)) === phase) { globalThis.__plateliFDone = phase; return { created: [], skipped: true }; }
    if (!(await r.set(K.forfaitTick, now, { nx: true, ex: 60 }))) return { created: [], skipped: true };
  }
  const ids = only ? [only] : await r.zrange(K.forfaitsLive, 0, -1);
  const created = [];
  for (const id of ids) {
    const f0 = await r.get(K.forfait(id));
    if (!f0 || !["attente", "actif"].includes(f0.status)) { if (!only) await r.zrem(K.forfaitsLive, id); continue; }
    if (f0.status !== "actif" || !f0.days.some((d) => due(d, t))) continue;
    const made = await withLock("forfait:" + id, async () => {
      const f = await r.get(K.forfait(id)), out = [];
      if (!f || f.status !== "actif") return out;
      for (let i = 0; i < f.days.length; i++) {
        const d = f.days[i];
        if (!due(d, t)) continue;
        const o = await dayOrder(r, f, i, now, t.date);
        d.order = { id: o.id, t: o.t, at: now };
        out.push(o);
      }
      if (f.days.every((d) => d.order)) { f.status = "termine"; f.endedAt = now; f.history = [...(f.history || []), { s: "termine", at: now }].slice(-60); }
      f.updatedAt = now;
      await r.set(K.forfait(id), f);
      if (f.status === "termine") await r.zrem(K.forfaitsLive, id);
      return out;
    });
    created.push(...made);
  }
  if (created.length) {
    await bump("orders");
    for (const o of created) background(emit("NEW_ORDER_CREATED", o));
  }
  if (!only) { await r.set(K.forfaitDone, phase, { ex: 3 * 86400 }); globalThis.__plateliFDone = phase; } // a full pass succeeded
  return { created: created.map((o) => o.id) };
}
const due = (d, t) => !d.order && (d.date < t.date || (d.date === t.date && t.hour >= ORDER_HOUR));
async function dayOrder(r, f, i, now, today) {
  const d = f.days[i];
  const n = await r.incr(K.seq);
  const id = "PL-" + (1040 + n);
  const diff = d.diff || 0;
  const slot = core.FORFAIT_SLOTS.find((s) => s.id === f.slot) || core.FORFAIT_SLOTS[0];
  const order = {
    v: 2, id, t: crypto.randomBytes(9).toString("base64url"), at: now, name: f.name, phone: f.phone, addr: f.addr, zone: f.zone, ...(f.geo ? { geo: f.geo } : {}),
    note: f.note || "", pay: "Forfait payé d'avance", items: d.items, fee: f.fee, sub: d.price,
    total: Math.max(0, diff), // cash to collect at the door: only a positive difference after a change of dish
    status: 0, history: [{ s: 0, at: now }], archived: false,
    forfait: { id: f.id, plan: f.planName, n: i + 1, of: f.days.length, date: d.date, slot: slot.id, slotText: `${slot.label} · ${slot.hours}`, diff, ...(d.date < today ? { late: true } : {}) },
  };
  await r.set(K.order(id), order);
  await r.zadd(K.orders, { score: now, member: id });
  return order;
}
// the admin list: latest forfaits first
export async function listForfaits(limit = 200) {
  const r = await db();
  const ids = await r.zrange(K.forfaits, 0, limit - 1, { rev: true });
  return ids.length ? (await r.mget(...ids.map(K.forfait))).filter(Boolean) : [];
}
function err(status, message) { const e = new Error(message); e.status = status; return e; }

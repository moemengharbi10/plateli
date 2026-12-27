// POST  /api/orders  (public) -> place an order. Every line is priced again on the server from the
//                                current menu (base price + extra grams + options): browser prices are ignored.
//                                A dish set ÉPUISÉ (or otherwise unavailable) is refused with 409 and the reason;
//                                `unavailable` lists the refused dishes so the cart can mark them.
//                                Once the order is saved: NEW_ORDER_CREATED -> notifications (never blocks the order).
// GET   /api/orders  (admin)  -> latest orders (?limit=, max 500), active and archived
// PATCH /api/orders  (admin)  -> {id, status?, archived?, seen?}: next step, cancel (4), archive, acknowledge
import crypto from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { handler, send, body, db, K, ip, limit, loadMenu, bump, clean, requireAdmin, fail, core, query } from "./_lib.js";
import { emit, tick } from "./_notify.js";

const PAYS = ["Espèces", "Carte à la livraison"];

export default handler({
  async POST(req, res) {
    // 30 orders per address per 10 minutes: mobile networks often share one address between many customers
    await limit("order:" + ip(req), 30, 600);
    const b = await body(req);
    if (!b || !Array.isArray(b.items) || !b.items.length) fail(400, "Votre panier est vide.");
    if (b.items.length > 30) fail(400, "Trop d'articles dans une seule commande.");
    const name = clean(b.name, 80), phone = clean(b.phone, 30), addr = clean(b.addr, 240), note = clean(b.note, 300);
    if (name.length < 2) fail(400, "Indiquez votre nom.");
    if (!/^[+\d][\d\s.-]{6,}$/.test(phone)) fail(400, "Numéro de téléphone invalide.");
    if (addr.length < 5) fail(400, "Indiquez votre adresse de livraison.");
    const pay = PAYS.includes(b.pay) ? b.pay : PAYS[0];
    const { menu } = await loadMenu();
    const items = [], refused = [];
    for (const it of b.items) {
      try { items.push(core.priceItem(menu, it && typeof it === "object" ? { pid: it.pid, pack: it.pack, q: it.q, opts: it.opts, mods: it.mods, items: it.items } : null)); }
      catch (e) { if (e.status !== 409) throw e; refused.push({ id: String((it && (it.pid || it.pack)) || "").slice(0, 60), error: e.message }); }
    }
    if (refused.length) {
      const error = refused.length === 1 ? `${refused[0].error} Retire-le du panier pour commander.` : `${refused.length} articles ne sont plus disponibles : ${refused.map((x) => x.error).join(" ")} Retire-les du panier pour commander.`;
      return send(res, 409, { ok: false, error, unavailable: refused.map((x) => x.id) });
    }
    const sub = items.reduce((s, it) => s + it.p * it.q, 0);
    const fee = menu.settings.fee;
    const r = await db();
    const n = await r.incr(K.seq);
    const id = "PL-" + (1040 + n);
    const at = Date.now();
    const order = { v: 2, id, t: crypto.randomBytes(9).toString("base64url"), at, name, phone, addr, note, pay, items, fee, sub, total: sub + fee, status: 0, history: [{ s: 0, at }], archived: false };
    await r.set(K.order(id), order);
    await r.zadd(K.orders, { score: at, member: id });
    await bump("orders");
    send(res, 201, { ok: true, id, t: order.t, total: order.total });
    // the order is saved: notify the admins in the background (Vercel keeps the function alive for it)
    const job = emit("NEW_ORDER_CREATED", order).then(() => tick(5)).catch((e) => console.error("notifications:", e && e.message));
    try { waitUntil(job); } catch {}
  },
  async GET(req, res) {
    await requireAdmin(req);
    const lim = Math.min(500, Math.max(1, Number(query(req).get("limit")) || 300));
    const r = await db();
    const ids = await r.zrange(K.orders, 0, lim - 1, { rev: true });
    const orders = ids.length ? (await r.mget(...ids.map(K.order))).filter(Boolean) : [];
    send(res, 200, { ok: true, orders });
  },
  async PATCH(req, res) {
    await requireAdmin(req);
    const b = await body(req);
    const r = await db();
    const o = b && typeof b.id === "string" ? await r.get(K.order(b.id)) : null;
    if (!o) fail(404, "Commande introuvable.");
    const now = Date.now();
    if (b.status !== undefined) {
      if (!Number.isInteger(b.status) || b.status < 0 || b.status > 4) fail(400, "Étape invalide.");
      if (b.status !== o.status) {
        o.status = b.status;
        o.history = [...(o.history || []), { s: b.status, at: now }].slice(-20);
        if (b.status === 4) o.cancelledAt = now;
        if (!o.seenAt) o.seenAt = now;
      }
    }
    if (b.archived !== undefined) o.archived = !!b.archived;
    if (b.seen) o.seenAt = o.seenAt || now;
    o.updatedAt = now;
    await r.set(K.order(o.id), o);
    await bump("orders");
    send(res, 200, { ok: true, order: o });
  },
});

// POST  /api/orders  (public) -> place an order; prices are recomputed on the server
// GET   /api/orders  (admin)  -> latest orders
// PATCH /api/orders  (admin)  -> {id, status} move an order to another step
import crypto from "node:crypto";
import { handler, send, body, db, K, ip, limit, menu, priceLine, clean, requireAdmin, fail } from "./_lib.js";

const PAYS = ["Espèces", "Carte à la livraison"];

export default handler({
  async POST(req, res) {
    await limit("order:" + ip(req), 8, 600);
    const b = await body(req);
    if (!b || !Array.isArray(b.items) || !b.items.length) fail(400, "Votre panier est vide.");
    if (b.items.length > 30) fail(400, "Trop d'articles dans une seule commande.");
    const name = clean(b.name, 80), phone = clean(b.phone, 30), addr = clean(b.addr, 240), note = clean(b.note, 300);
    if (name.length < 2) fail(400, "Indiquez votre nom.");
    if (!/^[+\d][\d\s.-]{6,}$/.test(phone)) fail(400, "Numéro de téléphone invalide.");
    if (addr.length < 5) fail(400, "Indiquez votre adresse de livraison.");
    const pay = PAYS.includes(b.pay) ? b.pay : PAYS[0];
    const m = await menu();
    const items = b.items.map((it) => priceLine(m, it));
    const sub = items.reduce((s, it) => s + it.p * it.q, 0);
    const fee = m.settings.fee;
    const r = await db();
    const n = await r.incr(K.seq);
    const id = "PL-" + (1040 + n);
    const order = { id, t: crypto.randomBytes(9).toString("base64url"), at: Date.now(), name, phone, addr, note, pay, items, fee, sub, total: sub + fee, status: 0 };
    await r.set(K.order(id), order);
    await r.zadd(K.orders, { score: order.at, member: id });
    send(res, 201, { ok: true, id, t: order.t, total: order.total });
  },
  async GET(req, res) {
    requireAdmin(req);
    const r = await db();
    const ids = await r.zrange(K.orders, 0, 299, { rev: true });
    const orders = ids.length ? (await r.mget(...ids.map(K.order))).filter(Boolean) : [];
    send(res, 200, { ok: true, orders });
  },
  async PATCH(req, res) {
    requireAdmin(req);
    const b = await body(req);
    const r = await db();
    const o = b && typeof b.id === "string" ? await r.get(K.order(b.id)) : null;
    if (!o) fail(404, "Commande introuvable.");
    if (!Number.isInteger(b.status) || b.status < 0 || b.status > 3) fail(400, "Étape invalide.");
    o.status = b.status;
    o.updatedAt = Date.now();
    await r.set(K.order(o.id), o);
    send(res, 200, { ok: true, order: o });
  },
});

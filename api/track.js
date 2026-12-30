// GET /api/track?id=PL-1044&t=<token>      (link kept by the customer's browser)
// GET /api/track?id=PL-1044&phone=55123456  (search form: number + phone)
// Returns only what the tracking page needs: never the name, the phone or the shared position.
// The delivery address is returned only with the token (the device that placed the order); the zone always.
// V5: the « Prête » step, the times of each step and, once the rider has left, the delivery estimate.
// V6: for a day of a forfait, which forfait and which day (already paid).
import crypto from "node:crypto";
import { handler, send, db, K, ip, limit, query, fail } from "./_lib.js";
import { origin, publicEta } from "./_eta.js";

const digits = (s) => String(s || "").replace(/\D/g, "");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export default handler({
  async GET(req, res) {
    const q = query(req);
    const id = String(q.get("id") || "").toUpperCase().trim();
    if (!/^PL-\d{4,7}$/.test(id)) fail(400, "Numéro de commande invalide.");
    const t = q.get("t"), phone = digits(q.get("phone"));
    if (!t) await limit("track:" + ip(req), 20, 600);
    const o = await (await db()).get(K.order(id));
    const byToken = !!(o && t && o.t && same(t, o.t));
    const ok = o && (byToken || (phone.length >= 6 && digits(o.phone).endsWith(phone.slice(-6))));
    if (!ok) fail(404, "Commande introuvable : vérifiez le numéro et le téléphone.");
    send(res, 200, { ok: true, now: Date.now(), order: {
      id: o.id, t: o.t, at: o.at, status: o.status, items: o.items, fee: o.fee, total: o.total, pay: o.pay, history: o.history || [], updatedAt: o.updatedAt || o.at,
      readyAt: o.readyAt || null, dispatchedAt: o.dispatchedAt || null, deliveredAt: o.deliveredAt || null,
      zone: o.zone ? o.zone.name : null, addr: byToken ? o.addr : null, from: origin().label,
      eta: o.status === 2 ? publicEta(o.eta, o.dispatchedAt) : null,
      // V6: a day of a forfait (already paid; total = what is left to collect after a change of dish)
      ...(o.forfait ? { forfait: { id: o.forfait.id, n: o.forfait.n, of: o.forfait.of, date: o.forfait.date, slot: o.forfait.slot, slotText: o.forfait.slotText || "", diff: o.forfait.diff || 0 } } : {}),
    } });
  },
});

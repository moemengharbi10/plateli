// GET /api/track?id=PL-1044&t=<token>      (link kept by the customer's browser)
// GET /api/track?id=PL-1044&phone=55123456  (search form: number + phone)
// Returns only what the tracking page needs: no name, phone or address.
import crypto from "node:crypto";
import { handler, send, db, K, ip, limit, query, fail } from "./_lib.js";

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
    const ok = o && ((t && o.t && same(t, o.t)) || (phone.length >= 6 && digits(o.phone).endsWith(phone.slice(-6))));
    if (!ok) fail(404, "Commande introuvable : vérifiez le numéro et le téléphone.");
    send(res, 200, { ok: true, order: { id: o.id, t: o.t, at: o.at, status: o.status, items: o.items, fee: o.fee, total: o.total, pay: o.pay, history: o.history || [], updatedAt: o.updatedAt || o.at } });
  },
});

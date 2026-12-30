// POST  /api/orders  (public) -> place an order. Every line is priced again on the server from the
//                                current menu (base price + extra grams + options): browser prices are ignored.
//                                A dish set ÉPUISÉ (or otherwise unavailable) is refused with 409 and the reason;
//                                `unavailable` lists the refused dishes so the cart can mark them.
//                                V5: payment in cash on delivery only; the delivery zone must be one of ours;
//                                an optional position shared by the customer (for the delivery estimate).
//                                Once the order is saved: NEW_ORDER_CREATED -> notifications (never blocks the order).
// GET   /api/orders  (admin)  -> latest orders (?limit=, max 500), active and archived (V6: the forfait days due are created first)
// PATCH /api/orders  (admin)  -> V5 delivery workflow, one step at a time, under a per-order lock:
//                                {id, action: "prepare" | "ready" | "dispatch" | "deliver" | "cancel", from: {s, r}, eta?}
//                                {id, action: "eta"}             -> delivery estimate before the rider leaves (Google Maps)
//                                {id, status}                    -> correction by hand (« Changer le statut »)
//                                {id, archived?, seen?}          -> archive, acknowledge
//                                `from` is the step the admin's screen showed: if another admin moved the order
//                                meanwhile, the answer is 409 with the order as it is (nothing applied twice).
import crypto from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { handler, send, body, db, K, ip, limit, loadMenu, bump, clean, requireAdmin, fail, core, query, withLock } from "./_lib.js";
import { emit, tick } from "./_notify.js";
import { estimate, origin, meters, MAX_KM } from "./_eta.js";
import { materialize } from "./_forfait.js";

function cleanGeo(g) {
  if (!g || typeof g !== "object") return null;
  const lat = Number(g.lat), lng = Number(g.lng), acc = Number(g.acc);
  if (![lat, lng, acc].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || acc < 0 || acc > 5000) return null;
  const p = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, acc: Math.round(acc) };
  return meters(origin(), p) <= MAX_KM * 1000 ? p : null; // a position far from our areas is not the delivery address
}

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
    // cash on delivery only (a page opened before V5 could still offer the card: it is refused, never changed silently)
    if (b.pay !== undefined && b.pay !== null && b.pay !== "" && !/esp[eè]ces/i.test(String(b.pay))) fail(400, "Le paiement par carte n'est plus proposé : tu paies en espèces à la livraison. Recharge la page pour continuer.");
    const { menu } = await loadMenu();
    const zones = core.activeZones(menu);
    if (!b.zone) fail(400, "Choisis ta zone de livraison (recharge la page si la liste n'apparaît pas).");
    const zone = core.findZone(menu, String(b.zone).slice(0, 48));
    if (!zone) fail(400, `Nous ne livrons pas encore cette zone. Zones desservies : ${zones.map((z) => z.name).join(", ")}.`);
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
    const geo = cleanGeo(b.geo);
    const order = { v: 2, id, t: crypto.randomBytes(9).toString("base64url"), at, name, phone, addr, zone: { id: zone.id, name: zone.name }, ...(geo ? { geo } : {}), note, pay: core.PAY_CASH, items, fee, sub, total: sub + fee, status: 0, history: [{ s: 0, at }], archived: false };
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
    await materialize().catch((e) => console.error("forfaits:", e && e.message)); // V6: the days due become orders
    const lim = Math.min(500, Math.max(1, Number(query(req).get("limit")) || 300));
    const r = await db();
    const ids = await r.zrange(K.orders, 0, lim - 1, { rev: true });
    const orders = ids.length ? (await r.mget(...ids.map(K.order))).filter(Boolean) : [];
    send(res, 200, { ok: true, orders });
  },
  async PATCH(req, res) {
    await requireAdmin(req);
    const b = await body(req);
    const id = b && typeof b.id === "string" ? b.id.slice(0, 20) : "";
    const r = await db();
    if (!id || !(await r.get(K.order(id)))) fail(404, "Commande introuvable.");

    // ---- the estimate before the rider leaves: Google is called outside the lock, the result is kept on the order
    if (b.action === "eta") {
      await limit("eta:" + ip(req), 40, 600);
      const o0 = await r.get(K.order(id));
      const fresh = o0.etaCalc && Date.now() - o0.etaCalc.at < 10 * 60e3 && !b.refresh;
      const est = fresh ? o0.etaCalc : await estimate(o0);
      if (est.ok && !fresh) await withLock("order:" + id, async () => { const o = await r.get(K.order(id)); o.etaCalc = est; await r.set(K.order(id), o); });
      const zone = core.findZone((await loadMenu()).menu, o0.zone?.id) || null;
      return send(res, 200, { ok: true, estimate: est.ok ? est : null, reason: est.ok ? "" : est.reason, zoneEta: zone?.eta || null, origin: origin().label });
    }

    await withLock("order:" + id, async () => {
      const o = await r.get(K.order(id));
      const now = Date.now(), from = { s: o.status, r: !!o.readyAt };
      const push = (h) => { o.history = [...(o.history || []), { ...h, at: now }].slice(-30); };
      const conflict = () => send(res, 409, { ok: false, conflict: true, order: o, error: `${o.id} a déjà été mise à jour sur un autre appareil : ${core.statusOf(o).n}.` });
      const stale = b.from && typeof b.from === "object" && (Number(b.from.s) !== from.s || !!b.from.r !== from.r);
      const done = (already) => { if (!o.seenAt) o.seenAt = now; o.updatedAt = now; return already; };

      if (b.action) {
        const A = b.action;
        // already there (double click, two admins at once): nothing is applied twice
        const reached = { prepare: o.status === 1, ready: o.status === 1 && !!o.readyAt, dispatch: o.status === 2, deliver: o.status === 3, cancel: o.status === 4 }[A];
        if (reached === undefined) fail(400, "Action inconnue.");
        if (reached) return send(res, 200, { ok: true, already: true, order: o });
        if (stale) return conflict();
        if (A === "prepare") { if (o.status !== 0) return conflict(); o.status = 1; push({ s: 1 }); }
        if (A === "ready") { if (o.status !== 1) return conflict(); o.readyAt = now; push({ s: 1, r: 1 }); }
        if (A === "dispatch") {
          if (o.status !== 1) return conflict();
          const e = b.eta && typeof b.eta === "object" ? b.eta : null;
          const min = Number(e?.min), max = Number(e?.max);
          if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 240) fail(400, "Choisissez le temps de livraison estimé avant d'envoyer le livreur.");
          const c = o.etaCalc;
          // the estimate stays « Google Maps » only if the admin kept it as it was computed
          o.eta = e.src === "google" && c?.ok && c.min === min && c.max === max && now - c.at < 30 * 60e3
            ? { src: "google", min, max, mode: c.mode, traffic: c.traffic, precision: c.precision, distanceM: c.distanceM }
            : { src: "team", min, max };
          if (!o.readyAt) { o.readyAt = now; push({ s: 1, r: 1 }); }
          o.status = 2; o.dispatchedAt = now; push({ s: 2 });
        }
        if (A === "deliver") { if (o.status !== 2) return conflict(); o.status = 3; o.deliveredAt = now; push({ s: 3 }); }
        if (A === "cancel") { if (o.status > 2) return conflict(); o.status = 4; o.cancelledAt = now; push({ s: 4 }); }
        done();
      } else {
        // correction by hand: any step, the times of the later steps are cleared
        if (b.status !== undefined) {
          if (!Number.isInteger(b.status) || b.status < 0 || b.status > 4) fail(400, "Étape invalide.");
          if (stale) return conflict();
          if (b.status !== o.status) {
            o.status = b.status; push({ s: b.status });
            if (b.status === 4) o.cancelledAt = now;
            if (b.status < 3) delete o.deliveredAt;
            if (b.status < 2) { delete o.dispatchedAt; delete o.eta; }
            if (b.status < 1) delete o.readyAt;
            if (b.status === 3 && !o.deliveredAt) o.deliveredAt = now;
            if (!o.seenAt) o.seenAt = now;
          }
        }
        if (b.archived !== undefined) o.archived = !!b.archived;
        if (b.seen) o.seenAt = o.seenAt || now;
        o.updatedAt = now;
      }
      await r.set(K.order(o.id), o);
      await bump("orders");
      send(res, 200, { ok: true, order: o });
    });
  },
});

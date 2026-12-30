// PLATELI V6 · forfaits (subscriptions)
// POST  /api/forfaits                     (public) -> the customer sends a forfait: plan, first day, rest day, time slot,
//                                                     the dishes of every day, contact. Every dish is priced again here.
// GET   /api/forfaits?id=F-1001&t=<token> (public) -> the customer's forfait (also ?id=…&phone=… from the search form)
// GET   /api/forfaits                      (admin)  -> the latest forfaits
// GET   /api/forfaits?op=tick              (cron)   -> the days due today become orders (Authorization: Bearer
//                                                     CRON_SECRET when that variable is set; idempotent either way)
// PATCH /api/forfaits {id, t, op: "change", day, items} (public) -> new dishes for a day (until 22:00 the day before)
// PATCH /api/forfaits {id, t, op: "postpone", day}       (public) -> the day moves after the last one (limited)
// PATCH /api/forfaits {id, op: "pay" | "cancel"}          (admin)  -> cash received (the forfait starts) / cancel
import crypto from "node:crypto";
import { handler, send, body, db, K, ip, limit, loadMenu, clean, requireAdmin, fail, core, query } from "./_lib.js";
import { createForfait, changeDay, postponeDay, payForfait, cancelForfait, materialize, listForfaits, publicForfait } from "./_forfait.js";
import { origin, meters, MAX_KM } from "./_eta.js";

const FID = /^F-\d{4,7}$/;
const digits = (s) => String(s || "").replace(/\D/g, "");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function cleanGeo(g) {
  if (!g || typeof g !== "object") return null;
  const lat = Number(g.lat), lng = Number(g.lng), acc = Number(g.acc);
  if (![lat, lng, acc].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || acc < 0 || acc > 5000) return null;
  const p = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, acc: Math.round(acc) };
  return meters(origin(), p) <= MAX_KM * 1000 ? p : null;
}
const isAdmin = async (req) => { try { await requireAdmin(req); return true; } catch { return false; } };
async function ownForfait(id, t) {
  if (!FID.test(id)) fail(400, "Numéro de forfait invalide.");
  const f = await (await db()).get(K.forfait(id));
  if (!f || !t || !f.t || !same(t, f.t)) fail(404, "Forfait introuvable.");
  return f;
}

export default handler({
  async POST(req, res) {
    await limit("forfait:" + ip(req), 12, 3600);
    const b = await body(req);
    if (!b || typeof b !== "object") fail(400, "Données invalides.");
    const { menu } = await loadMenu();
    if (menu.settings.forfaits === false) fail(409, "Les forfaits ne sont pas proposés en ce moment.");
    const plan = core.forfaitPlan(String(b.plan || ""));
    if (!plan) fail(400, "Choisis un forfait.");
    if (!core.forfaitOn(menu, plan.id)) fail(409, `Le forfait ${plan.name} n'est pas disponible pour le moment.`); // V6.1: set « indisponible » in the admin
    const name = clean(b.name, 80), phone = clean(b.phone, 30), addr = clean(b.addr, 240), note = clean(b.note, 300);
    if (name.length < 2) fail(400, "Indiquez votre nom.");
    if (!/^[+\d][\d\s.-]{6,}$/.test(phone)) fail(400, "Numéro de téléphone invalide.");
    if (addr.length < 5) fail(400, "Indiquez votre adresse de livraison.");
    const zones = core.activeZones(menu);
    const zone = b.zone ? core.findZone(menu, String(b.zone).slice(0, 48)) : null;
    if (!zone) fail(400, `Choisis ta zone de livraison parmi : ${zones.map((z) => z.name).join(", ")}.`);
    const now = Date.now(), start = String(b.start || "");
    if (!core.forfaitStartOk(start, now)) fail(400, `Choisis un premier jour entre demain et dans ${core.FORFAIT_START_MAX} jours.`);
    const rest = Number(b.rest ?? -1);
    if (!core.FORFAIT_REST.some((x) => x.id === rest)) fail(400, "Jour de repos invalide.");
    const slot = core.FORFAIT_SLOTS.some((s) => s.id === b.slot) ? b.slot : null;
    if (!slot) fail(400, "Choisis le créneau de livraison : midi ou soir.");
    if (!Array.isArray(b.days) || b.days.length !== plan.days) fail(400, `Ce forfait compte ${plan.days} jours : choisis les plats de chaque jour.`);
    const days = b.days.map((d) => (Array.isArray(d) ? d.slice(0, 4).map((it) => (it && typeof it === "object" ? { pid: String(it.pid || "").slice(0, 60), opts: it.opts && typeof it.opts === "object" ? it.opts : {} } : null)) : []));
    const q = core.forfaitQuote(menu, plan.id, days, menu.settings.fee);
    if (!q.ok) fail(q.errors.some((e) => /épuisé|plus disponible|indisponible|n'est plus proposé|seulement dans|ne fait pas partie/i.test(e)) ? 409 : 400, q.errors[0]);
    const f = await createForfait({ menu, plan, start, rest, slot, days, name, phone, addr, zone, geo: cleanGeo(b.geo), note, now });
    send(res, 201, { ok: true, id: f.id, t: f.t, total: f.total, forfait: publicForfait(f, now) });
  },
  async GET(req, res) {
    const q = query(req);
    // the daily Vercel cron (and anyone: the tick is idempotent, at most once a minute without the secret)
    // (the cron path carries ?op=tick; the user agent of Vercel Cron is accepted too, in case the query is dropped)
    if (q.get("op") === "tick" || (!q.get("id") && /^vercel-cron\//.test(String(req.headers["user-agent"] || "")))) {
      const secret = String(process.env.CRON_SECRET || "");
      const authed = secret && same(String(req.headers.authorization || ""), "Bearer " + secret);
      if (!authed) await limit("ftick:" + ip(req), 10, 600);
      const out = await materialize({ force: !!authed });
      return send(res, 200, { ok: true, ...out });
    }
    const id = String(q.get("id") || "").toUpperCase().trim();
    if (!id) {
      await requireAdmin(req);
      await materialize({ force: true });
      return send(res, 200, { ok: true, forfaits: await listForfaits(Math.min(500, Math.max(1, Number(q.get("limit")) || 200))), now: Date.now() });
    }
    if (!FID.test(id)) fail(400, "Numéro de forfait invalide.");
    const t = q.get("t"), phone = digits(q.get("phone"));
    if (!t) await limit("ftrack:" + ip(req), 20, 600);
    await materialize({ only: id, force: true });
    const f = await (await db()).get(K.forfait(id));
    const byToken = !!(f && t && f.t && same(t, f.t));
    const ok = f && (byToken || (phone.length >= 6 && digits(f.phone).endsWith(phone.slice(-6))));
    if (!ok) fail(404, "Forfait introuvable : vérifiez le numéro et le téléphone.");
    // the statuses of the days already delivered (orders of the day)
    const ids = f.days.filter((d) => d.order).map((d) => K.order(d.order.id));
    const orders = ids.length ? (await (await db()).mget(...ids)).filter(Boolean) : [];
    const st = Object.fromEntries(orders.map((o) => [o.id, { status: o.status, readyAt: o.readyAt || null }]));
    // Found with the number + phone: read only. The token (which allows changing or postponing a day), the tokens of the
    // day orders and the delivery address go only to the device that sent the forfait (its link holds the token).
    const pub = publicForfait(f);
    if (!byToken) { pub.t = null; pub.addr = null; pub.editable = pub.editable.map(() => false); pub.days = pub.days.map((d) => ({ ...d, order: d.order ? { id: d.order.id, t: null } : null })); pub.readOnly = true; }
    send(res, 200, { ok: true, forfait: { ...pub, orders: st } });
  },
  async PATCH(req, res) {
    const b = await body(req);
    const id = String(b?.id || "").toUpperCase().trim().slice(0, 12);
    if (!FID.test(id)) fail(400, "Numéro de forfait invalide.");
    const op = String(b.op || "");
    if (op === "pay" || op === "cancel") {
      await requireAdmin(req);
      const f = op === "pay" ? await payForfait(id) : await cancelForfait(id);
      return send(res, 200, { ok: true, forfait: f });
    }
    if (op !== "change" && op !== "postpone") fail(400, "Action inconnue.");
    await limit("fchange:" + ip(req), 60, 600);
    const admin = await isAdmin(req);
    if (!admin) await ownForfait(id, b.t);
    const day = Number(b.day);
    if (!Number.isInteger(day) || day < 0 || day > 60) fail(400, "Jour inconnu.");
    if (op === "change") {
      const { menu } = await loadMenu();
      const f = await changeDay(id, day, Array.isArray(b.items) ? b.items.slice(0, 4) : null, menu);
      return send(res, 200, { ok: true, forfait: admin ? f : publicForfait(f) });
    }
    const out = await postponeDay(id, day);
    send(res, 200, { ok: true, from: out.from, to: out.to, forfait: admin ? out.f : publicForfait(out.f) });
  },
});

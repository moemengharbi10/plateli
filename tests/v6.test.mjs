// V6 tests: the forfaits (subscriptions). Rules of the offer, prices computed by the server, Creamy Steak only in
// SOLO Semaine, one delivery a day, payment before the start, the day orders created at 08:00 (Tunis), changes and
// postponements until 22:00 the day before, cancellation and refund, access by token only, alerts to the admins,
// and the V5 order workflow on a day of a forfait.
// Everything runs in this process (in-memory database). Telegram is replaced by a local fake server:
// no real request ever leaves the machine.   Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "VERCEL_ENV", "PUBLIC_URL", "SMS_PROVIDER", "WHATSAPP_PROVIDER", "TELEGRAM_BOT_TOKEN", "TELEGRAM_GROUP_CHAT_ID", "GOOGLE_MAPS_API_KEY", "CRON_SECRET"]) delete process.env[k];
for (let i = 1; i <= 3; i++) { delete process.env["ADMIN_PHONE_" + i]; delete process.env["TELEGRAM_CHAT_ID_ADMIN_" + i]; }
process.env.ADMIN_PASSWORD = "test-pass";
const L = await import("../api/_lib.js");
const N = await import("../api/_notify.js");
const F = await import("../api/_forfait.js");
const { db, K, core: C } = L;
const routes = {};
for (const n of ["state", "orders", "login", "track", "pulse", "forfaits"]) routes[n] = (await import(`../api/${n}.js`)).default;

let BASE, FAKE, srv, fake, tok, ipSeq = 0;
async function call(p, { method = "GET", data, auth, headers = {} } = {}) {
  const h = { "X-Real-IP": "10.6." + Math.floor(++ipSeq / 250) + "." + (ipSeq % 250), ...headers };
  if (data !== undefined) h["Content-Type"] = "application/json";
  if (auth) h.Authorization = "Bearer " + auth;
  const r = await fetch(BASE + p, { method, headers: h, body: data === undefined ? undefined : JSON.stringify(data) });
  const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { body = text; }
  return { status: r.status, body };
}
const telegram = [];
function fakeHandler(req, res) {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const u = new URL(req.url, "http://x");
    res.writeHead(200, { "Content-Type": "application/json" });
    if (u.pathname.endsWith("/sendMessage")) { telegram.push(JSON.parse(b)); return res.end(JSON.stringify({ ok: true, result: { message_id: telegram.length } })); }
    if (u.pathname.endsWith("/getChatMember")) return res.end(JSON.stringify({ ok: true, result: { status: "left" } }));
    res.end(JSON.stringify({ ok: true, result: [] }));
  });
}
const menu = async () => (await L.loadMenu()).menu;
const opts = (m, pid) => { const o = {}; for (const g of C.groupsOf(m, C.findProduct(m, pid))) if (g.required) o[g.id] = g.choices.find((c) => c.ok).id; return o; };
const pick = (m, pid) => ({ pid, opts: opts(m, pid) });
const P = (m, pid) => C.findProduct(m, pid).price; // prices read from the menu (no number written twice)
const customer = { name: "Yasmine Forfait", phone: "55 321 987", addr: "Rue du Lac Biwa 3, Les Berges du Lac", zone: "aouina" };
const tomorrow = () => C.addDays(C.tunisToday(Date.now()), 1);
// 08:00 in Tunis on a "YYYY-MM-DD" day (Tunis is UTC+1 all year)
const tunisAt = (date, h, min = 0) => { const [y, mo, d] = date.split("-").map(Number); return Date.UTC(y, mo - 1, d, h - 1, min); };
async function send(plan, dayItems, extra = {}) {
  const p = C.forfaitPlan(plan);
  const days = Array.from({ length: p.days }, (_, i) => dayItems[i % dayItems.length]);
  return call("/api/forfaits", { method: "POST", data: { plan, start: tomorrow(), rest: -1, slot: "midi", days, ...customer, ...extra } });
}
const fpatch = (data, auth) => call("/api/forfaits", { method: "PATCH", data, auth });

test.before(async () => {
  fake = http.createServer(fakeHandler); await new Promise((ok) => fake.listen(0, ok));
  FAKE = `http://127.0.0.1:${fake.address().port}`;
  srv = http.createServer(async (req, res) => {
    const m = /^\/api\/([a-z][a-z-]*)\/?$/.exec(new URL(req.url, "http://x").pathname);
    if (!m || !routes[m[1]]) { res.statusCode = 404; return res.end("{}"); }
    await routes[m[1]](req, res);
  });
  await new Promise((ok) => srv.listen(0, ok));
  BASE = `http://127.0.0.1:${srv.address().port}`;
  tok = (await call("/api/login", { method: "POST", data: { password: "test-pass" } })).body.token;
  assert.ok(tok);
});
test.after(async () => { await N.settle(); srv?.close(); fake?.close(); });

// =============================================================== the offer itself (shared core: same code on the site and the server)
test("offer: 6 forfaits, discount by number of meals (6-11 → 8 %, 12-23 → 10 %, 24+ → 12 %, never more), one delivery a day", async () => {
  const tier = (meals) => (meals >= 24 ? 12 : meals >= 12 ? 10 : 8);
  assert.deepEqual(C.FORFAIT_PLANS.map((p) => p.id), ["solo-semaine", "duo-semaine", "athlete-semaine", "solo-mois", "duo-mois", "athlete-mois"]);
  for (const p of C.FORFAIT_PLANS) {
    assert.equal(p.pct, tier(p.perDay * p.days), p.id);
    assert.ok(p.pct <= 12, p.id);
    assert.equal(p.days, /mois/.test(p.id) ? 24 : 6, p.id);
    assert.equal(p.perDay, /solo/.test(p.id) ? 1 : /duo/.test(p.id) ? 2 : 3, p.id);
  }
  const m = await menu();
  // ATHLÈTE Semaine: 3 dishes a day, delivery counted 6 times (not 18)
  const day = [pick(m, "golden-chicken-bowl"), pick(m, "classic-caesar"), pick(m, "power-shake")];
  const q = C.forfaitQuote(m, "athlete-semaine", Array(6).fill(day), 2000);
  assert.ok(q.ok, q.errors.join());
  assert.equal(q.meals, 18); assert.equal(q.days.length, 6); assert.equal(q.delivery, 12000);
  // the discount applies to every dish from the first one
  const unit = (pid) => C.forfaitUnit(C.findProduct(m, pid).price, 10);
  assert.equal(q.price, 6 * (unit("golden-chicken-bowl") + unit("classic-caesar") + unit("power-shake")));
  assert.equal(q.total, q.price + q.delivery);
  assert.equal(q.saved, q.discount + 2000 * (18 - 6)); // the deliveries saved: 12 dishes that would each have paid 2 DT
});

test("offer: Creamy Steak Signature only in SOLO Semaine (−8 %); every other dish free to choose; no sodas or juices", async () => {
  const m = await menu();
  const ids = (plan) => C.forfaitChoices(m, C.forfaitPlan(plan)).flatMap((g) => g.items.map((p) => p.id));
  assert.ok(ids("solo-semaine").includes("creamy-steak-signature"));
  for (const plan of ["duo-semaine", "athlete-semaine", "solo-mois", "duo-mois", "athlete-mois"]) {
    const list = ids(plan);
    assert.ok(!list.includes("creamy-steak-signature"), plan);
    for (const pid of ["golden-chicken-bowl", "beef-melt-bowl", "classic-caesar", "smoky-chicken-toast", "creamy-carbonara", "pancake-paradise", "strawberry-vanilla", "power-shake"]) assert.ok(list.includes(pid), `${plan}: ${pid}`);
    for (const pid of ["coca-zero", "sugar-free-delight", "fresh-orange", "orange-ginger"]) assert.ok(!list.includes(pid), `${plan}: ${pid}`);
  }
  const creamy = C.forfaitQuote(m, "duo-mois", Array(24).fill([pick(m, "creamy-steak-signature"), pick(m, "classic-caesar")]), 2000);
  assert.equal(creamy.ok, false);
  assert.match(creamy.errors[0], /Creamy Steak Signature/);
  const solo = C.forfaitQuote(m, "solo-semaine", Array(6).fill([pick(m, "creamy-steak-signature")]), 2000);
  assert.ok(solo.ok);
  assert.equal(solo.price, 6 * C.forfaitUnit(23000, 8)); // 21,160 DT a day instead of 23,000
});

test("dates: the day without delivery is skipped; first day from tomorrow to +14; a day can change until 22:00 the day before", () => {
  // Saturday 02/01/2027 → with Sunday off, 6 days = Sat, Mon, Tue, Wed, Thu, Fri
  assert.deepEqual(C.forfaitDates("2027-01-02", 6, 0), ["2027-01-02", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
  assert.equal(C.forfaitDates("2027-01-02", 24, -1).length, 24);
  const now = tunisAt("2027-01-01", 21, 59);
  assert.equal(C.forfaitEditable("2027-01-02", now), true);
  assert.equal(C.forfaitEditable("2027-01-02", now + 60e3), false); // 22:00
  assert.equal(C.forfaitStartOk("2027-01-02", now), true);
  assert.equal(C.forfaitStartOk("2027-01-01", now), false);
  assert.equal(C.forfaitStartOk(C.addDays("2027-01-01", 15), now), false);
});

// =============================================================== sending a forfait (public)
test("send: the server computes the price itself (prices sent by the browser are ignored) and keeps it « En attente de paiement »", async () => {
  const m = await menu();
  const day = [{ ...pick(m, "golden-chicken-bowl"), p: 1, price: 1 }, { ...pick(m, "classic-caesar"), p: 1 }];
  const r = await send("duo-semaine", [day], { total: 1, price: 1 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const q = C.forfaitQuote(m, "duo-semaine", Array(6).fill(day.map(({ pid, opts }) => ({ pid, opts }))), m.settings.fee);
  assert.equal(r.body.total, q.total);
  assert.match(r.body.id, /^F-\d{4}$/);
  assert.ok(r.body.t && r.body.t.length >= 16);
  const f = await (await db()).get(K.forfait(r.body.id));
  assert.equal(f.status, "attente");
  assert.equal(f.days.length, 6);
  assert.ok(f.days.every((d) => d.order === null));
});

test("send: refusals with a clear message (Creamy outside SOLO Semaine, missing days, today as first day, zone, forfaits hidden)", async () => {
  const m = await menu();
  const ok = [pick(m, "golden-chicken-bowl"), pick(m, "classic-caesar")];
  let r = await send("duo-semaine", [[pick(m, "creamy-steak-signature"), pick(m, "classic-caesar")]]);
  assert.equal(r.status, 409); assert.match(r.body.error, /Creamy Steak Signature/);
  r = await call("/api/forfaits", { method: "POST", data: { plan: "duo-semaine", start: tomorrow(), rest: -1, slot: "midi", days: Array(5).fill(ok), ...customer } });
  assert.equal(r.status, 400); assert.match(r.body.error, /6 jours/);
  r = await send("duo-semaine", [ok], { start: C.tunisToday(Date.now()) });
  assert.equal(r.status, 400); assert.match(r.body.error, /premier jour/);
  r = await send("duo-semaine", [ok], { zone: "" });
  assert.equal(r.status, 400); assert.match(r.body.error, /zone/);
  r = await send("duo-semaine", [[pick(m, "golden-chicken-bowl"), pick(m, "coca-zero")]]);
  assert.ok([400, 409].includes(r.status)); assert.match(r.body.error, /Coca-Cola Zero/);
  // hidden from Paramètres: no new forfait (the setting survives the menu normalisation)
  const st = (await call("/api/state")).body;
  let put = await call("/api/state", { method: "PUT", auth: tok, data: { ...st.state, settings: { ...st.state.settings, forfaits: false }, base: st.rev } });
  assert.equal(put.status, 200); assert.equal(put.body.state.settings.forfaits, false);
  r = await send("duo-semaine", [ok]);
  assert.equal(r.status, 409); assert.match(r.body.error, /pas proposés/);
  put = await call("/api/state", { method: "PUT", auth: tok, data: { ...put.body.state, settings: { ...put.body.state.settings, forfaits: true }, base: put.body.rev } });
  assert.equal(put.body.state.settings.forfaits, true);
  assert.equal((await send("duo-semaine", [ok])).status, 201);
});

// =============================================================== access: the customer's own forfait only
test("access: with the token, the forfait and its address; with number + phone, read only (no token, no address, no change)", async () => {
  const m = await menu();
  const r = await send("solo-semaine", [[pick(m, "creamy-steak-signature")]]);
  const { id, t } = r.body;
  const own = await call(`/api/forfaits?id=${id}&t=${t}`);
  assert.equal(own.status, 200);
  assert.equal(own.body.forfait.addr, customer.addr);
  assert.equal(own.body.forfait.t, t);
  assert.ok(own.body.forfait.editable.every(Boolean));
  assert.equal(own.body.forfait.phone, undefined); assert.equal(own.body.forfait.name, undefined);
  const byPhone = await call(`/api/forfaits?id=${id}&phone=${encodeURIComponent("+216 55 321 987")}`);
  assert.equal(byPhone.status, 200);
  assert.equal(byPhone.body.forfait.t, null); assert.equal(byPhone.body.forfait.addr, null);
  assert.equal(byPhone.body.forfait.readOnly, true);
  assert.ok(byPhone.body.forfait.editable.every((x) => x === false));
  assert.equal((await call(`/api/forfaits?id=${id}&phone=55000000`)).status, 404);
  assert.equal((await call(`/api/forfaits?id=${id}&t=wrong-token`)).status, 404);
  // changing a day needs the token; paying, cancelling and the list need the admin
  assert.equal((await fpatch({ id, op: "change", day: 0, items: [pick(m, "golden-chicken-bowl")] })).status, 404);
  assert.equal((await fpatch({ id, t: "x".repeat(24), op: "postpone", day: 0 })).status, 404);
  assert.equal((await fpatch({ id, t, op: "pay" })).status, 401);
  assert.equal((await fpatch({ id, t, op: "cancel" })).status, 401);
  assert.equal((await call("/api/forfaits")).status, 401);
  const list = await call("/api/forfaits", { auth: tok });
  assert.equal(list.status, 200);
  assert.ok(list.body.forfaits.some((f) => f.id === id && f.phone === customer.phone));
});

// =============================================================== the life of a forfait
test("life: change and postpone before payment, payment by the admin, the day orders at 08:00 (Tunis), workflow, end", async () => {
  const m = await menu();
  const r = await send("solo-semaine", [[pick(m, "golden-chicken-bowl")]]);
  const { id, t } = r.body;
  // change day 2 before payment: the total follows
  let c = await fpatch({ id, t, op: "change", day: 1, items: [pick(m, "beef-melt-bowl")] });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const diff = C.forfaitUnit(P(m, "beef-melt-bowl"), 8) - C.forfaitUnit(P(m, "golden-chicken-bowl"), 8);
  assert.equal(c.body.forfait.total, r.body.total + diff);
  assert.equal(c.body.forfait.days[1].items[0].ref, "beef-melt-bowl");
  // Creamy is allowed here (SOLO Semaine); a soda is not
  assert.equal((await fpatch({ id, t, op: "change", day: 2, items: [pick(m, "creamy-steak-signature")] })).status, 200);
  assert.ok([400, 409].includes((await fpatch({ id, t, op: "change", day: 2, items: [pick(m, "fresh-orange")] })).status));
  // postpone: the day goes after the last one; 2 postponements in SOLO Semaine
  const before = (await call(`/api/forfaits?id=${id}&t=${t}`)).body.forfait;
  const p1 = await fpatch({ id, t, op: "postpone", day: 0 });
  assert.equal(p1.status, 200, JSON.stringify(p1.body));
  assert.equal(p1.body.to, C.addDays(before.days[5].date, 1));
  assert.equal(p1.body.forfait.days.at(-1).date, p1.body.to);
  assert.equal((await fpatch({ id, t, op: "postpone", day: 0 })).status, 200);
  const p3 = await fpatch({ id, t, op: "postpone", day: 0 });
  assert.equal(p3.status, 409); assert.match(p3.body.error, /reporté 2 jours/);
  // the admin confirms the cash payment
  const paid = await fpatch({ id, op: "pay" }, tok);
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal(paid.body.forfait.status, "actif");
  assert.ok(paid.body.forfait.paidAt);
  const again = await fpatch({ id, op: "pay" }, tok); // two admins at once: no error, nothing changes
  assert.equal(again.status, 200); assert.equal(again.body.forfait.paidAt, paid.body.forfait.paidAt);
  const f0 = await (await db()).get(K.forfait(id));
  const first = f0.days[0].date;
  // before 08:00 on the first day: nothing; at 08:00: the order of the day, once
  assert.deepEqual((await F.materialize({ now: tunisAt(first, 7, 59), force: true })).created, []);
  const t1 = await F.materialize({ now: tunisAt(first, 8, 0), force: true });
  assert.equal(t1.created.length, 1);
  assert.deepEqual((await F.materialize({ now: tunisAt(first, 8, 1), force: true })).created, []);
  const o = await (await db()).get(K.order(t1.created[0]));
  assert.equal(o.total, 0); // already paid
  assert.equal(o.fee, m.settings.fee);
  assert.equal(o.pay, "Forfait payé d'avance");
  assert.deepEqual([o.forfait.id, o.forfait.n, o.forfait.of, o.forfait.date, o.forfait.slot], [id, 1, 6, first, "midi"]);
  assert.equal(o.name, customer.name); assert.equal(o.zone.id, "aouina"); assert.equal(o.status, 0);
  assert.equal(o.items.length, 1); assert.equal(o.items[0].p, C.forfaitUnit(o.items[0].full, 8));
  // it is on the admin board and the customer can follow it with its token
  const board = await call("/api/orders?limit=50", { auth: tok });
  assert.ok(board.body.orders.some((x) => x.id === o.id && x.forfait?.id === id));
  const tr = await call(`/api/track?id=${o.id}&t=${o.t}`);
  assert.equal(tr.status, 200);
  assert.deepEqual([tr.body.order.forfait.id, tr.body.order.forfait.n, tr.body.order.forfait.of, tr.body.order.total], [id, 1, 6, 0]);
  assert.equal(tr.body.order.phone, undefined); assert.equal(tr.body.order.name, undefined);
  // the V5 workflow is unchanged on a day of a forfait
  for (const action of ["prepare", "ready"]) assert.equal((await call("/api/orders", { method: "PATCH", auth: tok, data: { id: o.id, action } })).status, 200, action);
  assert.equal((await call("/api/orders", { method: "PATCH", auth: tok, data: { id: o.id, action: "dispatch", eta: { min: 15, max: 20 } } })).status, 200);
  assert.equal((await call("/api/orders", { method: "PATCH", auth: tok, data: { id: o.id, action: "deliver" } })).status, 200);
  const seen = (await call(`/api/forfaits?id=${id}&t=${t}`)).body.forfait;
  assert.equal(seen.orders[o.id].status, 3);
  assert.equal(seen.editable[0], false); // a day already ordered cannot change
  assert.equal((await fpatch({ id, t, op: "change", day: 0, items: [pick(m, "classic-caesar")] })).status, 409);
  // after the last day: every day became an order, the forfait is « Terminé »
  const last = f0.days.at(-1).date;
  await F.materialize({ now: tunisAt(last, 9, 0), force: true });
  const end = await (await db()).get(K.forfait(id));
  assert.ok(end.days.every((d) => d.order));
  assert.equal(end.status, "termine");
  assert.equal(new Set(end.days.map((d) => d.order.id)).size, 6);
});

test("change after payment: a dearer dish is collected at the delivery of that day, a cheaper one is given back", async () => {
  const m = await menu();
  const r = await send("duo-semaine", [[pick(m, "golden-chicken-bowl"), pick(m, "classic-caesar")]]);
  const { id, t } = r.body;
  await fpatch({ id, op: "pay" }, tok);
  const up = await fpatch({ id, t, op: "change", day: 1, items: [pick(m, "beef-melt-bowl"), pick(m, "classic-caesar")] });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const plus = C.forfaitUnit(P(m, "beef-melt-bowl"), 10) - C.forfaitUnit(P(m, "golden-chicken-bowl"), 10);
  assert.equal(up.body.forfait.days[1].diff, plus);
  assert.equal(up.body.forfait.total, r.body.total); // what was paid does not change
  const down = await fpatch({ id, t, op: "change", day: 2, items: [pick(m, "golden-chicken-bowl"), pick(m, "creamy-carbonara")] });
  const minus = C.forfaitUnit(P(m, "creamy-carbonara"), 10) - C.forfaitUnit(P(m, "classic-caesar"), 10);
  assert.equal(down.body.forfait.days[2].diff, minus);
  const f = await (await db()).get(K.forfait(id));
  await F.materialize({ now: tunisAt(f.days[2].date, 8, 30), force: true });
  const g = await (await db()).get(K.forfait(id));
  const o2 = await (await db()).get(K.order(g.days[1].order.id)), o3 = await (await db()).get(K.order(g.days[2].order.id));
  assert.equal(o2.total, plus); assert.equal(o2.forfait.diff, plus);
  assert.equal(o3.total, 0); assert.equal(o3.forfait.diff, minus);
});

test("cut-off: after 22:00 the day before, the day can no longer change or be postponed", async () => {
  const m = await menu();
  const r = await send("solo-semaine", [[pick(m, "golden-chicken-bowl")]]);
  const f = await (await db()).get(K.forfait(r.body.id));
  const eve = C.addDays(f.days[0].date, -1);
  await assert.rejects(F.changeDay(r.body.id, 0, [pick(m, "classic-caesar")], m, tunisAt(eve, 22, 0)), (e) => e.status === 409 && /22h/.test(e.message));
  await assert.rejects(F.postponeDay(r.body.id, 0, tunisAt(eve, 22, 30)), (e) => e.status === 409);
  const ok = await F.changeDay(r.body.id, 0, [pick(m, "classic-caesar")], m, tunisAt(eve, 21, 59));
  assert.equal(ok.days[0].items[0].ref, "classic-caesar");
});

test("payment received after the first day: the planning starts again from tomorrow (no day lost)", async () => {
  const m = await menu();
  const r = await send("solo-semaine", [[pick(m, "golden-chicken-bowl")]]);
  const f = await (await db()).get(K.forfait(r.body.id));
  const late = tunisAt(C.addDays(f.days[0].date, 2), 15, 0); // paid two days after the planned first day
  const paid = await F.payForfait(r.body.id, late);
  assert.equal(paid.status, "actif");
  assert.equal(paid.days[0].date, C.addDays(f.days[0].date, 3));
  assert.equal(paid.days.length, 6);
  assert.ok(paid.days.every((d) => d.order === null));
});

test("cancel: before payment nothing to give back; in progress, the days not yet delivered are refunded with their delivery", async () => {
  const m = await menu();
  const a = await send("solo-semaine", [[pick(m, "golden-chicken-bowl")]]);
  const ca = await fpatch({ id: a.body.id, op: "cancel" }, tok);
  assert.equal(ca.status, 200); assert.equal(ca.body.forfait.status, "annule"); assert.equal(ca.body.forfait.refund || 0, 0);
  const b = await send("duo-semaine", [[pick(m, "golden-chicken-bowl"), pick(m, "classic-caesar")]]);
  await fpatch({ id: b.body.id, op: "pay" }, tok);
  const f = await (await db()).get(K.forfait(b.body.id));
  await F.materialize({ now: tunisAt(f.days[1].date, 8, 5), force: true }); // two days ordered
  const cb = await fpatch({ id: b.body.id, op: "cancel" }, tok);
  const day = C.forfaitUnit(P(m, "golden-chicken-bowl"), 10) + C.forfaitUnit(P(m, "classic-caesar"), 10);
  assert.equal(cb.body.forfait.refund, 4 * (day + m.settings.fee));
  await F.materialize({ now: tunisAt(f.days[5].date, 9, 0), force: true }); // later days: nothing more for a cancelled forfait
  const g = await (await db()).get(K.forfait(b.body.id));
  assert.equal(g.days.filter((d) => d.order).length, 2);
});

test("daily pass: once per phase of the day (after midnight, after 08:00); in between, the pulse reads nothing", async () => {
  const m = await menu();
  const r = await send("solo-semaine", [[pick(m, "golden-chicken-bowl")]]);
  await fpatch({ id: r.body.id, op: "pay" }, tok);
  const d = (await (await db()).get(K.forfait(r.body.id))).days[0].date;
  const fresh = async () => { globalThis.__plateliFTick = 0; await (await db()).del(K.forfaitTick); }; // as a minute later
  await fresh();
  let x = await F.materialize({ now: tunisAt(d, 7, 0) });
  assert.ok(!x.skipped); assert.deepEqual(x.created, []); // before 08:00: a pass, nothing due
  await fresh();
  x = await F.materialize({ now: tunisAt(d, 7, 40) });
  assert.equal(x.skipped, true); // same phase: no pass
  await fresh(); globalThis.__plateliFDone = undefined; // another server instance learns it from the database
  assert.equal((await F.materialize({ now: tunisAt(d, 7, 50) })).skipped, true);
  await fresh();
  x = await F.materialize({ now: tunisAt(d, 8, 1) });
  assert.ok(!x.skipped);
  const f = await (await db()).get(K.forfait(r.body.id));
  assert.ok(f.days[0].order && x.created.includes(f.days[0].order.id)); // 08:00: the order of the day
  await fresh();
  assert.equal((await F.materialize({ now: tunisAt(d, 13, 0) })).skipped, true);
});

// =============================================================== V6.1: availability of each forfait, from the admin
test("V6.1 availability: the admin sets a forfait INDISPONIBLE (saved at once): shown to customers, refused by the server", async () => {
  const m = await menu();
  const ok = [pick(m, "golden-chicken-bowl"), pick(m, "classic-caesar")];
  // admin only, a known forfait, a yes / no
  assert.equal((await call("/api/state", { method: "PATCH", data: { fplan: "duo-semaine", available: false } })).status, 401);
  assert.equal((await call("/api/state", { method: "PATCH", auth: tok, data: { fplan: "duo-annee", available: false } })).status, 400);
  assert.equal((await call("/api/state", { method: "PATCH", auth: tok, data: { fplan: "duo-semaine", available: "non" } })).status, 400);
  const rev0 = (await call("/api/pulse")).body.m;
  const off = await call("/api/state", { method: "PATCH", auth: tok, data: { fplan: "duo-semaine", available: false } });
  assert.equal(off.status, 200); assert.deepEqual(off.body.forfaitsOff, ["duo-semaine"]);
  assert.ok((await call("/api/pulse")).body.m > rev0, "the site is told at once (menu revision)");
  const st = (await call("/api/state")).body.state;
  assert.deepEqual(st.settings.forfaitsOff, ["duo-semaine"]);
  assert.equal(C.forfaitOn(st, "duo-semaine"), false); assert.equal(C.forfaitOn(st, "duo-mois"), true);
  const r = await send("duo-semaine", [ok]);
  assert.equal(r.status, 409); assert.match(r.body.error, /DUO Semaine n'est pas disponible pour le moment/);
  assert.equal((await send("duo-mois", [ok])).status, 201, "the other forfaits stay available");
  // a page opened before V6.1 saving the menu (no forfaitsOff) keeps the choice
  const cur = (await call("/api/state")).body;
  const { forfaitsOff, ...oldSettings } = cur.state.settings;
  const put = await call("/api/state", { method: "PUT", auth: tok, data: { settings: oldSettings, base: cur.rev } });
  assert.deepEqual(put.body.state.settings.forfaitsOff, ["duo-semaine"]);
  // cascade: the whole section hidden, then shown again with the same choices; unknown ids are dropped
  assert.equal((await call("/api/state", { method: "PATCH", auth: tok, data: { forfaits: false } })).body.forfaits, false);
  assert.equal((await send("duo-mois", [ok])).status, 409);
  const back = await call("/api/state", { method: "PATCH", auth: tok, data: { forfaits: true } });
  assert.equal(back.body.forfaits, true); assert.deepEqual(back.body.forfaitsOff, ["duo-semaine"]);
  assert.deepEqual(C.normalizeMenu({ ...st, settings: { ...st.settings, forfaitsOff: ["duo-semaine", "x", "duo-semaine", 3] } }).settings.forfaitsOff, ["duo-semaine"]);
  const on = await call("/api/state", { method: "PATCH", auth: tok, data: { fplan: "duo-semaine", available: true } });
  assert.deepEqual(on.body.forfaitsOff, []);
  assert.equal((await send("duo-semaine", [ok])).status, 201);
});

test("V6.1 prices: a new menu has the prices of https://plateli.vercel.app (30/12/2026); the saved menu is never changed by an update", () => {
  const m = C.defaultMenu();
  const want = { "triple-egg-power-bowl": 15000, "beef-melt-bowl": 17500, "earthy-balance-bowl": 14500, "classic-caesar": 13500, "mediterranean-pasta-bowl": 14700, "plateli-signature-salade": 15700, "creamy-carbonara": 11900, "golden-chicken-bowl": 15700, "creamy-steak-signature": 23000 };
  for (const [pid, price] of Object.entries(want)) assert.equal(P(m, pid), price, pid);
  assert.deepEqual(C.PATCH_IDS, ["2026-12-v4", "2026-12-v5"], "no new one-time update: the prices set in the admin stay as they are");
});

// =============================================================== alerts to the admins
test("alerts: a new forfait and each day of a forfait reach the admins (Telegram group); the texts say what to collect", async () => {
  process.env.TELEGRAM_BOT_TOKEN = "123:SECRET"; process.env.TELEGRAM_API_BASE = FAKE; process.env.TELEGRAM_GROUP_CHAT_ID = "-5000";
  try {
    const m = await menu();
    telegram.length = 0;
    const r = await send("duo-semaine", [[pick(m, "golden-chicken-bowl"), pick(m, "classic-caesar")]]);
    await N.settle();
    const ev = (await N.history(20)).find((e) => e.id === r.body.id);
    assert.ok(ev, "the forfait is in the alert history");
    assert.equal(ev.kind, "forfait");
    const msg = telegram.find((x) => x.text.includes(r.body.id));
    assert.ok(msg, "Telegram message sent");
    assert.match(msg.text, /Nouveau forfait F-\d+ · DUO Semaine/);
    assert.match(msg.text, /À encaisser avant le début : \d+,\d{3} DT \(espèces\)/);
    assert.match(msg.text, /12 plats · 6 jours/);
    assert.match(N.message(ev), /nouveau forfait/);
    await fpatch({ id: r.body.id, op: "pay" }, tok);
    const f = await (await db()).get(K.forfait(r.body.id));
    const t1 = await F.materialize({ now: tunisAt(f.days[0].date, 8, 0), force: true });
    await N.settle();
    const day = telegram.find((x) => x.text.includes(t1.created[0]));
    assert.ok(day, "Telegram message for the day order");
    assert.match(day.text, new RegExp(`Livraison forfait ${t1.created[0]}\\n${r.body.id} · jour 1/6 · Midi`));
    assert.match(day.text, /payé \(forfait\)/);
    // an ordinary order keeps its V5 text
    const o = await call("/api/orders", { method: "POST", data: { ...customer, items: [{ ...pick(m, "beef-melt-bowl"), q: 1 }] } });
    await N.settle();
    const plain = telegram.find((x) => x.text.includes(o.body.id));
    assert.ok(plain.text.startsWith(`🛎️ Nouvelle commande ${o.body.id}\nClient : Yasmine Forfait\nTotal : ${C.fmtDT(P(m, "beef-melt-bowl") + m.settings.fee)} · 1 article(s) · espèces`), plain.text);
    assert.ok(!telegram.some((x) => /SECRET/.test(JSON.stringify(x))));
  } finally { for (const k of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_API_BASE", "TELEGRAM_GROUP_CHAT_ID"]) delete process.env[k]; }
});

// =============================================================== the daily task, the pulse
test("daily task: /api/forfaits?op=tick is idempotent; without CRON_SECRET it is rate limited; the pulse answers as before", async () => {
  process.env.CRON_SECRET = "cron-secret-test";
  try {
    const ok = await call("/api/forfaits?op=tick", { headers: { Authorization: "Bearer cron-secret-test" } });
    assert.equal(ok.status, 200); assert.ok(Array.isArray(ok.body.created));
    assert.deepEqual((await call("/api/forfaits?op=tick", { headers: { Authorization: "Bearer cron-secret-test" } })).body.created, []);
    const ua = await call("/api/forfaits", { headers: { Authorization: "Bearer cron-secret-test", "User-Agent": "vercel-cron/1.0" } });
    assert.equal(ua.status, 200); assert.ok(Array.isArray(ua.body.created)); // the cron, even without its query string
    // without the secret: allowed (the same work as the pulse) but limited per address
    const h = { "X-Real-IP": "10.99.0.1" };
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await call("/api/forfaits?op=tick", { headers: h })).status);
    assert.ok(codes.slice(0, 10).every((c) => c === 200)); assert.equal(codes.at(-1), 429);
  } finally { delete process.env.CRON_SECRET; }
  const p = await call("/api/pulse");
  assert.equal(p.status, 200);
  for (const k of ["m", "o", "a"]) assert.ok(k in p.body, k);
});

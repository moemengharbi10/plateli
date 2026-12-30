// V5 tests: cash on delivery only, Beef Melt Bowl at 17,000 DT, opening hours, delivery zones, the delivery workflow
// (Reçue -> En préparation -> Prête -> En route -> Livrée) with its estimate, and the third admin in the alerts.
// Everything runs in this process (in-memory database). Google Maps and Telegram are replaced by a local fake server:
// no real request ever leaves the machine.   Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "VERCEL_ENV", "PUBLIC_URL", "SMS_PROVIDER", "WHATSAPP_PROVIDER", "TELEGRAM_BOT_TOKEN", "GOOGLE_MAPS_API_KEY", "ETA_TRAVEL_MODE", "ETA_TRAFFIC", "ETA_HANDOFF_MIN", "ETA_WINDOW_MIN", "DELIVERY_ORIGIN_LAT", "DELIVERY_ORIGIN_LNG"]) delete process.env[k];
for (let i = 1; i <= 3; i++) { delete process.env["ADMIN_PHONE_" + i]; delete process.env["TELEGRAM_CHAT_ID_ADMIN_" + i]; }
process.env.ADMIN_PASSWORD = "test-pass";
const L = await import("../api/_lib.js");
const N = await import("../api/_notify.js");
const ETA = await import("../api/_eta.js");
const { db, K, core: C } = L;
const routes = {};
for (const n of ["state", "orders", "login", "notify", "track"]) routes[n] = (await import(`../api/${n}.js`)).default;

let BASE, FAKE, srv, fake, tok, ipSeq = 0;
async function call(p, { method = "GET", data, auth } = {}) {
  const h = { "X-Real-IP": "10.5.0." + (++ipSeq % 250) };
  if (data !== undefined) h["Content-Type"] = "application/json";
  if (auth) h.Authorization = "Bearer " + auth;
  const r = await fetch(BASE + p, { method, headers: h, body: data === undefined ? undefined : JSON.stringify(data) });
  const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { body = text; }
  return { status: r.status, body };
}
// ---- fake Google Maps (Geocoding + Routes) and Telegram
const seen = [];
let google = {}, tg = {};
function fakeHandler(req, res) {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const u = new URL(req.url, "http://x");
    seen.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), body: b, headers: req.headers });
    const j = (s, o) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (u.pathname === "/maps/api/geocode/json") return j(200, google.geocode ? google.geocode(u.searchParams) : { status: "OK", results: [{ geometry: { location: { lat: 36.8781, lng: 10.3247 }, location_type: "ROOFTOP" } }] });
    if (u.pathname === "/directions/v2:computeRoutes") { const m = JSON.parse(b); const f = google.route?.(m); if (f) return j(f.status, f.body); return j(200, { routes: [{ duration: "840s", staticDuration: "780s", distanceMeters: 6200 }] }); }
    if (u.pathname.endsWith("/sendMessage")) { const f = tg.send?.(JSON.parse(b)); if (f) return j(f.status, f.body); return j(200, { ok: true, result: { message_id: seen.length } }); }
    if (u.pathname.endsWith("/getChatMember")) { const st = (tg.members || {})[u.searchParams.get("user_id")] || "left"; return j(200, { ok: true, result: { status: st, user: { id: Number(u.searchParams.get("user_id")) } } }); }
    if (u.pathname.endsWith("/getUpdates")) return j(200, { ok: true, result: tg.updates || [] });
    j(404, {});
  });
}
const setEnv = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
const opts = (m, pid) => { const o = {}; for (const g of C.groupsOf(m, C.findProduct(m, pid))) if (g.required) o[g.id] = g.choices.find((c) => c.ok).id; return o; };
const customer = { name: "Ines Test", phone: "55 777 888", addr: "Rue de Carthage 5, 2e étage", zone: "la-marsa" };
async function place(extra = {}, items) {
  const m = (await L.loadMenu()).menu;
  return call("/api/orders", { method: "POST", data: { ...customer, items: items || [{ pid: "beef-melt-bowl", q: 1, opts: opts(m, "beef-melt-bowl") }], ...extra } });
}
const patch = (data) => call("/api/orders", { method: "PATCH", auth: tok, data });
const track = (id, q) => call(`/api/track?id=${id}&${q}`);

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
test.after(() => { srv?.close(); fake?.close(); });

// =============================================================== menu: price, hours, zones
test("V5 update: Beef Melt Bowl set to 17,000 DT (not added), hours 09:00 – 00:00, 8 zones; once only; other prices untouched", async () => {
  const r = await db();
  const old = C.normalizeMenu(C.defaultMenu());
  old.patches = ["2026-12-v4"]; old.settings = { fee: 2000, hours: "Tous les jours, 11:00 – 23:00" };
  C.findProduct(old, "beef-melt-bowl").price = 16500;
  const before = Object.fromEntries(old.products.map((p) => [p.id, p.price]));
  await r.set(K.state, { ...old, theme: null, rev: 3 });
  const m = (await L.loadMenu()).menu;
  assert.equal(C.findProduct(m, "beef-melt-bowl").price, 17000);
  for (const p of m.products) if (p.id !== "beef-melt-bowl") assert.equal(p.price, before[p.id], p.id);
  assert.deepEqual([m.settings.open, m.settings.close, m.settings.days, m.settings.hours], ["09:00", "00:00", "Ouvert tous les jours", "Tous les jours, 09:00 – 00:00"]);
  assert.deepEqual(m.settings.zones.map((z) => z.name), ["Aouina", "Le Kram", "Hay El Wahat", "Ain Zaghouan", "Jardins de Carthage / Grand Jardin Carthage", "La Marsa", "Bhar Lazrag", "Gammarth"]);
  assert.equal(m.settings.fee, 2000, "the delivery fee is not changed");
  assert.deepEqual(m.patches, C.PATCH_IDS);
  assert.ok(await r.get(K.statePre("2026-12-v5")), "the menu before the update is kept for a rollback");
  // run again: nothing changes; a menu already at 17,000 DT stays at 17,000 DT
  assert.equal(C.migrateMenu(await r.get(K.state)).migrated, false);
  assert.equal(C.findProduct(C.defaultMenu(), "beef-melt-bowl").price, 17500); // a new menu: the price of 30/12/2026 (V6.1)
  const s = await call("/api/state");
  assert.equal(s.body.state.products.find((p) => p.id === "beef-melt-bowl").price, 17000);
  assert.equal(s.body.state.settings.zones.length, 8);
});

test("settings: a page opened before V5 (no zones, no times) saving the menu keeps them; times change the footer text", async () => {
  const cur = (await call("/api/state")).body;
  const put = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { fee: 2000, hours: "Tous les jours, 09:00 – 00:00" }, base: cur.rev } });
  assert.equal(put.status, 200);
  assert.equal(put.body.state.settings.zones.length, 8);
  assert.equal(put.body.state.settings.open, "09:00");
  const p2 = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { ...put.body.state.settings, open: "10:30", close: "23:45", days: "Du lundi au samedi" }, base: put.body.rev } });
  assert.equal(p2.body.state.settings.hours, "Du lundi au samedi, 10:30 – 23:45");
  const bad = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { ...p2.body.state.settings, open: "25:99", zones: [{ name: "  " }, { name: "La Soukra", eta: [20, 10] }] }, base: p2.body.rev } });
  assert.equal(bad.body.state.settings.open, "09:00", "an invalid time falls back to the default");
  assert.deepEqual(bad.body.state.settings.zones, [{ id: "la-soukra", name: "La Soukra", active: true, eta: null }], "empty names dropped, an inverted estimate ignored");
  // back to the 8 zones, 09:00 – 00:00
  const back = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { fee: 2000, open: "09:00", close: "00:00", days: "Ouvert tous les jours", zones: C.DEFAULT_ZONES }, base: bad.body.rev } });
  assert.equal(back.status, 200); assert.equal(back.body.state.settings.hours, "Tous les jours, 09:00 – 00:00");
});

// =============================================================== checkout: cash only, zones
test("payment: cash on delivery only; a card payment from an old page is refused, never silently changed", async () => {
  const card = await place({ pay: "Carte à la livraison" });
  assert.equal(card.status, 400); assert.match(card.body.error, /espèces à la livraison/);
  for (const pay of [undefined, "Espèces", "Espèces à la livraison"]) {
    const r = await place({ pay });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const o = await (await db()).get(K.order(r.body.id));
    assert.equal(o.pay, "Espèces à la livraison");
  }
});

test("prices: the Beef Melt Bowl is charged 17,000 DT; total = dishes + delivery fee", async () => {
  const m = (await L.loadMenu()).menu;
  const r = await place({}, [{ pid: "beef-melt-bowl", q: 2, opts: opts(m, "beef-melt-bowl") }, { pid: "coca-zero", q: 1 }]);
  assert.equal(r.status, 201);
  const o = await (await db()).get(K.order(r.body.id));
  assert.equal(o.items[0].p, 17000); assert.equal(o.items[0].base, 17000);
  assert.equal(o.sub, 2 * 17000 + 2000); assert.equal(o.total, o.sub + m.settings.fee);
  assert.equal(r.body.total, o.total);
});

test("zones: every configured area is accepted; no zone, an unknown area or a switched-off area is refused", async () => {
  for (const z of C.DEFAULT_ZONES) {
    const r = await place({ zone: z.id });
    assert.equal(r.status, 201, z.id);
    assert.deepEqual((await (await db()).get(K.order(r.body.id))).zone, { id: z.id, name: z.name });
  }
  const none = await place({ zone: "" });
  assert.equal(none.status, 400); assert.match(none.body.error, /zone de livraison/);
  const far = await place({ zone: "sousse" });
  assert.equal(far.status, 400); assert.match(far.body.error, /Nous ne livrons pas encore cette zone[\s\S]*La Marsa/);
  // the owner switches Gammarth off in the admin: refused until switched on again
  const cur = (await call("/api/state")).body;
  const zones = cur.state.settings.zones.map((z) => (z.id === "gammarth" ? { ...z, active: false } : z));
  const p = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { ...cur.state.settings, zones }, base: cur.rev } });
  assert.equal(p.status, 200);
  assert.equal((await place({ zone: "gammarth" })).status, 400);
  const p2 = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { ...p.body.state.settings, zones: C.DEFAULT_ZONES }, base: p.body.rev } });
  assert.equal(p2.status, 200);
  assert.equal((await place({ zone: "gammarth" })).status, 201);
});

test("position: a position near our areas is kept with the order; a far one (not the delivery address) is dropped", async () => {
  const near = await place({ geo: { lat: 36.8781234, lng: 10.3247789, acc: 18 } });
  assert.deepEqual((await (await db()).get(K.order(near.body.id))).geo, { lat: 36.87812, lng: 10.32478, acc: 18 });
  const sfax = await place({ geo: { lat: 34.74, lng: 10.76, acc: 10 } });
  assert.equal(sfax.status, 201);
  assert.equal((await (await db()).get(K.order(sfax.body.id))).geo, undefined);
  const junk = await place({ geo: { lat: "x", lng: 999 } });
  assert.equal(junk.status, 201);
});

// =============================================================== the delivery workflow
test("workflow: Reçue -> En préparation -> Prête -> En route (estimate) -> Livrée, each step seen by the customer", async () => {
  const r = await place();
  const id = r.body.id, t = r.body.t;
  const tr = async () => (await track(id, "t=" + t)).body.order;
  let c = await tr();
  assert.equal(c.status, 0); assert.equal(c.eta, null); assert.equal(c.zone, "La Marsa"); assert.equal(c.addr, customer.addr); assert.equal(c.from, "Jardins de Carthage");
  assert.equal(c.pay, "Espèces à la livraison");
  const step = async (data) => { const x = await patch({ id, from: { s: c.status, r: !!c.readyAt }, ...data }); assert.equal(x.status, 200, JSON.stringify(x.body)); c = await tr(); return x; };
  await step({ action: "prepare" });
  assert.equal(c.status, 1); assert.equal(c.readyAt, null); assert.equal(C.statusOf(c).d, "Ta commande est en cours de préparation.");
  await step({ action: "ready" });
  assert.equal(c.status, 1); assert.ok(c.readyAt); assert.equal(C.statusOf(c).n, "Prête");
  assert.equal(c.eta, null, "no estimate before the rider leaves");
  // the rider cannot leave without an estimate
  assert.equal((await patch({ id, action: "dispatch", from: { s: 1, r: true } })).status, 400);
  const before = Date.now();
  await step({ action: "dispatch", eta: { min: 15, max: 20, src: "google" } });
  assert.equal(c.status, 2); assert.ok(c.dispatchedAt >= before);
  // no Google estimate was computed for this order: the window is labelled as the team's, whatever the page said
  assert.equal(c.eta.src, "team");
  assert.equal(c.eta.from, c.dispatchedAt + 15 * 60e3); assert.equal(c.eta.to, c.dispatchedAt + 20 * 60e3);
  await step({ action: "deliver" });
  assert.equal(c.status, 3); assert.ok(c.deliveredAt); assert.equal(c.eta, null, "no estimate once delivered");
  assert.deepEqual(c.history.map((h) => [h.s, !!h.r]), [[0, false], [1, false], [1, true], [2, false], [3, false]]);
  // kept in the order history (admin list)
  const list = await call("/api/orders", { auth: tok });
  assert.equal(list.body.orders.find((o) => o.id === id).status, 3);
});

test("workflow: two admins at once, double clicks and stale screens never apply a step twice", async () => {
  const { body: { id } } = await place();
  // two « En préparation » at the same moment: one applied, the other says « already »
  const [a, b] = await Promise.all([patch({ id, action: "prepare", from: { s: 0, r: false } }), patch({ id, action: "prepare", from: { s: 0, r: false } })]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal([a, b].filter((x) => x.body.already).length, 1);
  let o = await (await db()).get(K.order(id));
  assert.equal(o.history.filter((h) => h.s === 1 && !h.r).length, 1);
  // a screen still showing « Reçue » asks to cancel: refused with the order as it is now
  const stale = await patch({ id, action: "cancel", from: { s: 0, r: false } });
  assert.equal(stale.status, 409); assert.equal(stale.body.order.status, 1); assert.match(stale.body.error, /déjà été mise à jour/);
  // two departures confirmed at once
  await patch({ id, action: "ready", from: { s: 1, r: false } });
  const [d1, d2] = await Promise.all([1, 2].map(() => patch({ id, action: "dispatch", from: { s: 1, r: true }, eta: { min: 10, max: 15 } })));
  assert.equal([d1, d2].filter((x) => x.body.already).length, 1);
  o = await (await db()).get(K.order(id));
  assert.equal(o.history.filter((h) => h.s === 2).length, 1);
  // not the next step: refused
  assert.equal((await patch({ id, action: "prepare", from: { s: 2, r: true } })).status, 409);
  // a delivered order cannot be cancelled by a late click
  await patch({ id, action: "deliver", from: { s: 2, r: true } });
  assert.equal((await patch({ id, action: "cancel", from: { s: 3, r: true } })).status, 409);
  assert.equal((await patch({ id, action: "fly" })).status, 400);
});

test("workflow: cancel keeps the order; a correction by hand clears the times of the later steps", async () => {
  const { body: { id } } = await place();
  await patch({ id, action: "prepare" }); await patch({ id, action: "ready" }); await patch({ id, action: "dispatch", eta: { min: 20, max: 30 } });
  const back = await patch({ id, status: 1, from: { s: 2, r: true } });
  assert.equal(back.status, 200);
  assert.equal(back.body.order.dispatchedAt, undefined); assert.equal(back.body.order.eta, undefined); assert.ok(back.body.order.readyAt);
  const x = await patch({ id, action: "cancel" });
  assert.equal(x.body.order.status, 4); assert.ok(x.body.order.cancelledAt);
  assert.ok((await (await db()).get(K.order(id))), "a cancelled order stays saved");
});

test("security: only an admin changes an order; the customer sees only their own order, never the phone or the position", async () => {
  const r = await place({ geo: { lat: 36.88, lng: 10.32, acc: 20 } });
  assert.equal((await call("/api/orders", { method: "PATCH", data: { id: r.body.id, action: "prepare" } })).status, 401);
  assert.equal((await track(r.body.id, "t=wrong-token")).status, 404);
  const byPhone = (await track(r.body.id, "phone=55777888")).body.order;
  assert.equal(byPhone.addr, null, "the address is shown only on the device that ordered");
  const mine = (await track(r.body.id, "t=" + r.body.t)).body;
  const txt = JSON.stringify(mine);
  for (const leak of ["55 777 888", "Ines Test", "36.88", "10.32", "etaCalc"]) assert.ok(!txt.includes(leak), leak);
});

// =============================================================== the estimate (Google Maps faked locally)
test("estimate: no Google key -> no estimate is made up; the zone's own estimate is offered to the admin", async () => {
  const { body: { id } } = await place({ zone: "aouina" });
  const cur = (await call("/api/state")).body;
  const zones = cur.state.settings.zones.map((z) => (z.id === "aouina" ? { ...z, eta: [20, 30] } : z));
  await call("/api/state", { method: "PUT", auth: tok, data: { settings: { ...cur.state.settings, zones }, base: cur.rev } });
  const e = await patch({ id, action: "eta" });
  assert.equal(e.status, 200);
  assert.equal(e.body.estimate, null); assert.match(e.body.reason, /GOOGLE_MAPS_API_KEY/);
  assert.deepEqual(e.body.zoneEta, [20, 30]); assert.equal(e.body.origin, "Jardins de Carthage");
  assert.equal(seen.filter((x) => x.path.includes("computeRoutes")).length, 0, "Google never called without a key");
});

test("estimate: Google Routes two-wheeler with traffic from Jardins de Carthage; key server side only; window = trip + handover", async () => {
  setEnv({ GOOGLE_MAPS_API_KEY: "SECRET-maps-key", GOOGLE_GEOCODE_API_BASE: FAKE, GOOGLE_ROUTES_API_BASE: FAKE });
  seen.length = 0; google = {};
  const { body: { id, t } } = await place();
  const e = await patch({ id, action: "eta" });
  assert.equal(e.status, 200, JSON.stringify(e.body));
  const est = e.body.estimate;
  assert.deepEqual([est.src, est.mode, est.traffic, est.precision, est.driveMin, est.min, est.max, est.distanceM], ["google", "TWO_WHEELER", true, "address", 14, 17, 22, 6200]);
  // what was asked of Google
  const geo = seen.find((x) => x.path === "/maps/api/geocode/json");
  assert.match(geo.query.address, /Rue de Carthage 5[\s\S]*La Marsa[\s\S]*Tunisie/); assert.equal(geo.query.components, "country:TN");
  const rq = seen.find((x) => x.path.includes("computeRoutes"));
  const body = JSON.parse(rq.body);
  assert.equal(body.travelMode, "TWO_WHEELER"); assert.equal(body.routingPreference, "TRAFFIC_AWARE");
  assert.deepEqual(body.origin.location.latLng, { latitude: 36.857937, longitude: 10.2996471 }, "Barista's • Les Jardins de Carthage");
  assert.equal(rq.headers["x-goog-api-key"], "SECRET-maps-key"); assert.match(rq.headers["x-goog-fieldmask"], /routes\.duration/);
  // the key never reaches a browser
  assert.ok(!JSON.stringify(e.body).includes("SECRET-maps-key"));
  // a second look within 10 minutes reuses the estimate (no new Google call)
  const n = seen.length; await patch({ id, action: "eta" }); assert.equal(seen.length, n);
  // the admin keeps Google's window -> labelled Google Maps for the customer, with the two-wheeler mode
  await patch({ id, action: "prepare" }); await patch({ id, action: "ready" });
  const d = await patch({ id, action: "dispatch", eta: { min: 17, max: 22, src: "google" } });
  assert.equal(d.body.order.eta.src, "google"); assert.equal(d.body.order.eta.mode, "TWO_WHEELER");
  const c = (await track(id, "t=" + t)).body.order;
  assert.equal(c.eta.src, "google"); assert.equal(c.eta.to - c.eta.from, 5 * 60e3);
  assert.ok(!JSON.stringify(c).includes("distanceM"), "the customer sees the window, not the internals");
  // the admin changed the window -> it is the team's estimate
  const { body: o2 } = await place();
  await patch({ id: o2.id, action: "eta" }); await patch({ id: o2.id, action: "prepare" });
  const d2 = await patch({ id: o2.id, action: "dispatch", eta: { min: 25, max: 35, src: "google" } });
  assert.equal(d2.body.order.eta.src, "team");
});

test("estimate: no two-wheeler route -> car route, said so; shared position used first; approximate address widens the window", async () => {
  seen.length = 0;
  google = { route: (m) => (m.travelMode === "TWO_WHEELER" ? { status: 200, body: {} } : null) };
  const { body: a } = await place({ geo: { lat: 36.8781, lng: 10.3247, acc: 15 } });
  const e = (await patch({ id: a.id, action: "eta" })).body.estimate;
  assert.equal(e.mode, "DRIVE"); assert.equal(e.precision, "gps");
  assert.equal(seen.filter((x) => x.path === "/maps/api/geocode/json").length, 0, "the shared position needs no geocoding");
  assert.deepEqual(seen.filter((x) => x.path.includes("computeRoutes")).map((x) => JSON.parse(x.body).travelMode), ["TWO_WHEELER", "DRIVE"]);
  google = { geocode: () => ({ status: "OK", results: [{ geometry: { location: { lat: 36.878, lng: 10.32 }, location_type: "APPROXIMATE" }, partial_match: true }] }) };
  const { body: b } = await place();
  const e2 = (await patch({ id: b.id, action: "eta" })).body.estimate;
  assert.equal(e2.precision, "approx"); assert.equal(e2.max - e2.min, 10);
});

test("estimate: Google errors or a far result -> no estimate, a clear reason without the key; the order is never blocked", async () => {
  google = { route: () => ({ status: 403, body: { error: { message: "API key SECRET-maps-key not authorized for Routes API" } } }) };
  const { body: a } = await place();
  const e = (await patch({ id: a.id, action: "eta" })).body;
  assert.equal(e.estimate, null); assert.match(e.reason, /Routes 403/); assert.ok(!e.reason.includes("SECRET-maps-key"));
  google = { geocode: () => ({ status: "OK", results: [{ geometry: { location: { lat: 34.74, lng: 10.76 }, location_type: "ROOFTOP" } }] }) };
  const { body: b } = await place();
  const e2 = (await patch({ id: b.id, action: "eta" })).body;
  assert.equal(e2.estimate, null); assert.match(e2.reason, /trop loin/);
  // the rider still leaves with the team's estimate
  await patch({ id: b.id, action: "prepare" });
  assert.equal((await patch({ id: b.id, action: "dispatch", eta: { min: 20, max: 25 } })).body.order.eta.src, "team");
  google = {};
  setEnv({ GOOGLE_MAPS_API_KEY: undefined });
});

test("estimate: helpers — origin can be moved by configuration, distances, public view", () => {
  assert.deepEqual(ETA.origin(), { lat: 36.857937, lng: 10.2996471, label: "Jardins de Carthage" });
  setEnv({ DELIVERY_ORIGIN_LAT: "36.85", DELIVERY_ORIGIN_LNG: "10.3" });
  assert.equal(ETA.origin().lat, 36.85); setEnv({ DELIVERY_ORIGIN_LAT: undefined, DELIVERY_ORIGIN_LNG: undefined });
  const d = ETA.meters({ lat: 36.857937, lng: 10.2996471 }, { lat: 36.8781, lng: 10.3247 });
  assert.ok(d > 2500 && d < 4000, String(d));
  assert.deepEqual(ETA.publicEta({ src: "team", min: 10, max: 15, distanceM: 1 }, 1000), { src: "team", mode: null, precision: null, from: 601000, to: 901000, min: 10, max: 15 });
});

// =============================================================== the third admin
test("alerts: three admins, Nada included; the same Telegram chat linked twice gets one message only", async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: "123:SECRET-tg", TELEGRAM_API_BASE: FAKE, TELEGRAM_CHAT_ID_ADMIN_1: "111", TELEGRAM_CHAT_ID_ADMIN_2: "222", TELEGRAM_CHAT_ID_ADMIN_3: "333" });
  const cfg = await call("/api/notify", { auth: tok });
  assert.deepEqual(cfg.body.admins.map((a) => a.name), ["Admin 1", "Admin 2", "Nada"]);
  seen.length = 0;
  const { body: o } = await place();
  await N.settle();
  const tg = seen.filter((x) => x.path.endsWith("/sendMessage")).map((x) => JSON.parse(x.body));
  assert.deepEqual(tg.map((m) => m.chat_id).sort(), ["111", "222", "333"]);
  assert.ok(tg.every((m) => m.text.includes(o.id) && /espèces/.test(m.text) && /La Marsa/.test(m.text)));
  // a test message to Nada only
  const t3 = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "telegram", who: 2 } });
  assert.equal(t3.body.test.deliveries.length, 1); assert.equal(t3.body.test.deliveries[0].to, "Nada"); assert.equal(t3.body.test.deliveries[0].status, "sent");
  // Nada's chat linked by mistake to the same chat as Admin 2: one message, the second delivery says why it was skipped
  setEnv({ TELEGRAM_CHAT_ID_ADMIN_3: "222" });
  seen.length = 0;
  const { body: o2 } = await place();
  await N.settle();
  assert.deepEqual(seen.filter((x) => x.path.endsWith("/sendMessage")).map((x) => JSON.parse(x.body).chat_id).sort(), ["111", "222"]);
  const ev = (await N.history(10)).find((e) => e.id === o2.id);
  const d3 = ev.deliveries.find((d) => d.k === "telegram:2");
  assert.equal(d3.status, "skipped"); assert.match(d3.error, /non doublé/);
  // no chat for Nada: skipped (shown in the history), never a fake success
  setEnv({ TELEGRAM_CHAT_ID_ADMIN_3: undefined });
  const { body: o3 } = await place(); await N.settle();
  const e3 = (await N.history(10)).find((e) => e.id === o3.id).deliveries.find((d) => d.k === "telegram:2");
  assert.equal(e3.status, "skipped"); assert.match(e3.error, /Aucun chat Telegram lié pour Nada/);
  setEnv({ TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_API_BASE: undefined, TELEGRAM_CHAT_ID_ADMIN_1: undefined, TELEGRAM_CHAT_ID_ADMIN_2: undefined });
});

test("alerts: Nada's chat is linked from the admin like the others; a name and a phone can be set for her", async () => {
  const l = await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{}, {}, { tg: "555", tgName: "Nada", name: "Nada" }] } });
  assert.equal(l.status, 200); assert.equal(l.body.admins[2].tg, true); assert.equal(l.body.admins[2].tgName, "Nada");
  const p = await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{}, {}, { phone: "20 000 474" }] } });
  assert.equal(p.body.admins[2].phone, "+216 •• ••• 474", "masked in the answer");
  await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{}, {}, { tg: "", phone: "" }] } });
});

// =============================================================== the Telegram group of the alerts
test("group: the bot posts each order once in the group; members get no private duplicate; a linked admin outside the group still gets it", async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: "123:SECRET-tg", TELEGRAM_API_BASE: FAKE, TELEGRAM_CHAT_ID_ADMIN_1: "111", TELEGRAM_CHAT_ID_ADMIN_2: "222", TELEGRAM_CHAT_ID_ADMIN_3: "333" });
  // the chats the bot knows: two private chats and the group it was added to (and a group it was removed from)
  tg.updates = [
    { message: { chat: { id: 111, type: "private", first_name: "Moemen" } } },
    { my_chat_member: { chat: { id: -1001234567890, type: "supergroup", title: "PLATELI Alertes" }, new_chat_member: { status: "member" } } },
    { my_chat_member: { chat: { id: -555, type: "group", title: "Ancien groupe" }, new_chat_member: { status: "left" } } },
  ];
  const f = await call("/api/notify", { method: "POST", auth: tok, data: { op: "tg-find" } });
  assert.deepEqual(f.body.chats.map((c) => [c.type, c.name]), [["private", "Moemen"], ["group", "PLATELI Alertes"]]);
  assert.equal((await call("/api/notify", { method: "PUT", auth: tok, data: { group: { id: "12345", name: "x" } } })).status, 400, "a group id is negative");
  const l = await call("/api/notify", { method: "PUT", auth: tok, data: { group: { id: "-1001234567890", name: "PLATELI Alertes" } } });
  assert.deepEqual(l.body.group, { name: "PLATELI Alertes", src: "admin" });
  assert.ok(!JSON.stringify(l.body).includes("-1001234567890"), "the overview does not need the id");
  // Moemen and Fk Nour are in the group, the third admin is not (yet)
  tg.members = { 111: "creator", 222: "member", 333: "left" };
  seen.length = 0;
  const { body: o } = await place();
  await N.settle();
  const msgs = seen.filter((x) => x.path.endsWith("/sendMessage")).map((x) => JSON.parse(x.body));
  assert.deepEqual(msgs.map((m) => m.chat_id).sort(), ["-1001234567890", "333"], "one post in the group + the admin outside the group");
  assert.ok(msgs.every((m) => m.text.includes(o.id)));
  const ev = (await N.history(10)).find((e) => e.id === o.id);
  const d = Object.fromEntries(ev.deliveries.map((x) => [x.k, x]));
  assert.equal(d["telegram:group"].status, "sent"); assert.equal(d["telegram:group"].to, "Groupe « PLATELI Alertes »");
  for (const k of ["telegram:0", "telegram:1"]) { assert.equal(d[k].status, "skipped"); assert.match(d[k].error, /dans le groupe « PLATELI Alertes »/); }
  assert.equal(d["telegram:2"].status, "sent");
  // the membership is kept 10 minutes: the next order asks Telegram nothing more
  const asked = seen.filter((x) => x.path.endsWith("/getChatMember")).length;
  await place(); await N.settle();
  assert.equal(seen.filter((x) => x.path.endsWith("/getChatMember")).length, asked);
  // test from the dashboard: the group alone
  const t = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "telegram", who: "group" } });
  assert.equal(t.body.test.deliveries.length, 1); assert.equal(t.body.test.deliveries[0].status, "sent");
  assert.match(JSON.parse(seen.filter((x) => x.path.endsWith("/sendMessage")).at(-1).body).text, /le groupe « PLATELI Alertes » reçoit bien/);
});

test("group: Telegram unsure about membership -> the private message is sent (never a missed order); group upgraded -> new id followed", async () => {
  await (await db()).del(K.notifGroupMember("-1001234567890", "111"));
  await (await db()).del(K.notifGroupMember("-1001234567890", "222"));
  await (await db()).del(K.notifGroupMember("-1001234567890", "333"));
  tg.members = {}; // getChatMember answers « left » for everyone
  seen.length = 0;
  await place(); await N.settle();
  assert.deepEqual(seen.filter((x) => x.path.endsWith("/sendMessage")).map((x) => JSON.parse(x.body).chat_id).sort(), ["-1001234567890", "111", "222", "333"]);
  // the group became a supergroup: Telegram answers with its new id, the link follows and the message goes there
  const cfg = await call("/api/notify", { method: "PUT", auth: tok, data: { group: { id: "-4242", name: "PLATELI Alertes" } } });
  assert.equal(cfg.status, 200);
  tg.send = (m) => (m.chat_id === "-4242" ? { status: 400, body: { ok: false, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: -100999 } } } : null);
  seen.length = 0;
  const t = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "telegram", who: "group" } });
  assert.equal(t.body.test.deliveries[0].status, "sent");
  assert.deepEqual(seen.filter((x) => x.path.endsWith("/sendMessage")).map((x) => JSON.parse(x.body).chat_id), ["-4242", "-100999"]);
  assert.equal((await N.loadCfg()).group.id, "-100999");
  tg.send = null;
  // unlinked: back to the private chats of the three admins
  await call("/api/notify", { method: "PUT", auth: tok, data: { group: { id: "" } } });
  seen.length = 0;
  await place(); await N.settle();
  assert.deepEqual(seen.filter((x) => x.path.endsWith("/sendMessage")).map((x) => JSON.parse(x.body).chat_id).sort(), ["111", "222", "333"]);
  setEnv({ TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_API_BASE: undefined, TELEGRAM_CHAT_ID_ADMIN_1: undefined, TELEGRAM_CHAT_ID_ADMIN_2: undefined, TELEGRAM_CHAT_ID_ADMIN_3: undefined });
});

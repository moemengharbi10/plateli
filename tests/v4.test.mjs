// V4 tests: one-time price/photo update, DISPONIBLE / ÉPUISÉ, and the notification service.
// Everything runs in this process (in-memory database) with a fake provider server standing in for
// Telegram, Twilio and WhatsApp, so no real message is ever sent.   Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { existsSync, statSync } from "node:fs";
import events from "node:events";
// a browser's subscription keys (P-256 public key + 16-byte auth secret), as a real PushSubscription has
const webpushKeys = () => { const e = crypto.createECDH("prime256v1"); e.generateKeys(); return { p256dh: e.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") }; };
import { fileURLToPath } from "node:url";
import path from "node:path";

for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "VERCEL_ENV", "PUBLIC_URL", "SMS_PROVIDER", "WHATSAPP_PROVIDER", "TELEGRAM_BOT_TOKEN"]) delete process.env[k];
process.env.ADMIN_PASSWORD = "test-pass";
process.env.PUSH_ALLOWED_HOSTS = "push.example"; // the push service simulated by the tests
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const L = await import("../api/_lib.js");
const N = await import("../api/_notify.js");
const { db, K, core: C } = L;
const routes = {};
for (const n of ["state", "orders", "login", "notify", "notify-hook"]) routes[n] = (await import(`../api/${n}.js`)).default;

// ---- the site's API in this process
let BASE, FAKE, srv, fake, tok;
let ipSeq = 0;
async function call(p, { method = "GET", data, auth, raw, headers = {} } = {}) {
  const h = { "X-Real-IP": "10.1.0." + (++ipSeq % 250), ...headers };
  if (data !== undefined) h["Content-Type"] = "application/json";
  if (auth) h.Authorization = "Bearer " + auth;
  const r = await fetch(BASE + p, { method, headers: h, body: raw !== undefined ? raw : data === undefined ? undefined : JSON.stringify(data) });
  const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { body = text; }
  return { status: r.status, body };
}

// ---- fake providers: records every request; behaviour per test
const seen = [];
let behave = {};
function fakeHandler(req, res) {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", async () => {
    const u = new URL(req.url, "http://x");
    const rec = { path: u.pathname, query: Object.fromEntries(u.searchParams), body: b, headers: req.headers, at: Date.now() };
    seen.push(rec);
    const j = (s, o) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (u.pathname.endsWith("/sendMessage")) {
      const m = JSON.parse(b);
      rec.orderSaved = !!(await (await db()).get(K.order((m.text.match(/PL-\d+/) || [""])[0]))); // the order was saved before the alert
      const f = behave.telegram?.(m);
      if (f) return j(f.status, f.body);
      return j(200, { ok: true, result: { message_id: 1000 + seen.length } });
    }
    if (u.pathname.endsWith("/getUpdates")) return j(200, { ok: true, result: [{ message: { chat: { id: 111, type: "private", first_name: "Moemen" } } }, { message: { chat: { id: 222, type: "private", first_name: "Associé" } } }] });
    if (u.pathname.includes("/Messages.json")) { const f = behave.twilio?.(new URLSearchParams(b)); if (f) return j(f.status, f.body); return j(201, { sid: "SM" + crypto.randomBytes(8).toString("hex"), status: "queued" }); }
    if (u.pathname.endsWith("/messages")) { const f = behave.whatsapp?.(JSON.parse(b)); if (f) return j(f.status, f.body); return j(200, { messages: [{ id: "wamid." + crypto.randomBytes(6).toString("hex") }] }); }
    if (u.pathname === "/sms") { return res.end(behave.http ? behave.http(u) : "OK 4242"); }
    j(404, {});
  });
}
const sent = (pred) => seen.filter(pred);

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
  assert.ok(tok, "admin login");
});
test.after(() => { srv?.close(); fake?.close(); });
const setEnv = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
const opts = (m, pid) => { const o = {}; for (const g of C.groupsOf(m, C.findProduct(m, pid))) if (g.required) o[g.id] = g.choices.find((c) => c.ok).id; return o; };
const customer = { name: "Sami Ben Ali", phone: "55 123 456", addr: "Rue du Test 12, Tunis", zone: "la-marsa", pay: "Espèces" };

// =============================================================== prices and photos
test("prices: +1 DT on Bowlita, Slayta and Toasty only, applied once to a saved V3 menu, backup kept", async () => {
  const r = await db();
  // a V3 menu as saved before V4: old prices, old photos, no record of updates, one deleted toast
  const old = C.normalizeMenu(C.defaultMenu());
  const V4 = Object.fromEntries(old.products.map((p) => [p.id, p.price]));
  for (const p of old.products) if (["bowlita", "slayta", "toasts"].includes(p.cat)) p.price -= 1000;
  for (const id of ["fresh-glow-bowl", "tiramisu-dream"]) { const p = C.findProduct(old, id); p.image = `img/p/${id}.webp`; p.blend = false; }
  C.findProduct(old, "beef-melt-bowl").price = 21500; // the owner's own price
  C.findProduct(old, "ocean-fresh-toast").deleted = true;
  delete old.patches;
  await r.set(K.state, { ...old, theme: null, rev: 7 });
  // two first visits at the same moment: the update is still applied once
  const [a, b] = await Promise.all([L.loadMenu(), L.loadMenu()]);
  assert.deepEqual(a.menu.products.map((p) => p.price), b.menu.products.map((p) => p.price));
  const m = (await L.loadMenu()).menu;
  for (const p of m.products) {
    const before = C.findProduct(old, p.id).price;
    if (p.id === "beef-melt-bowl") assert.equal(p.price, 17000, "V5 sets the Beef Melt Bowl at 17,000 DT, whatever it was");
    else if (p.id === "ocean-fresh-toast") assert.equal(p.price, before, "deleted dish untouched");
    else if (["bowlita", "slayta", "toasts"].includes(p.cat)) { assert.equal(p.price, before + 1000, p.id); assert.equal(p.price, V4[p.id], p.id); }
    else assert.equal(p.price, before, `${p.id} (${p.cat}) unchanged`);
  }
  assert.deepEqual(m.patches, C.PATCH_IDS);
  // a third load (and a migrate of the result) changes nothing
  assert.equal(C.migrateMenu(await r.get(K.state)).migrated, false);
  const again = (await L.loadMenu()).menu;
  assert.equal(C.findProduct(again, "oriental-green-bowl").price, 16000);
  // the menu as it was is kept for a rollback
  const backup = await r.get(K.statePre(C.PATCH_IDS.join("+")));
  assert.equal(C.findProduct(backup, "oriental-green-bowl").price, 15000);
  // the new photos, blended into the card
  for (const id of ["fresh-glow-bowl", "tiramisu-dream"]) { const p = C.findProduct(m, id); assert.equal(p.image, `img/p/${id}-v4.webp`); assert.equal(p.blend, true); }
  // the admin cannot erase the record of updates (it would apply +1 DT again)
  const put = await call("/api/state", { method: "PUT", auth: tok, data: { patches: [], products: m.products } });
  assert.equal(put.status, 200);
  assert.deepEqual((await r.get(K.state)).patches, C.PATCH_IDS);
  assert.equal(C.findProduct((await L.loadMenu()).menu, "oriental-green-bowl").price, 16000);
});

test("prices: an older version saving the menu (without the record) cannot make the +1 DT apply twice", async () => {
  const r = await db();
  const st = await r.get(K.state);
  const { patches, ...v3style } = st; // what V3 code would write back: same menu, no record of updates
  await r.set(K.state, v3style);
  const m = (await L.loadMenu()).menu;
  assert.equal(C.findProduct(m, "oriental-green-bowl").price, 16000);
  assert.deepEqual(m.patches, C.PATCH_IDS);
});

test("rollback tool: undoes exactly the V4 update (prices of the 3 sections, 2 photos), keeps the rest, once", async () => {
  const { planRollback, applyRollback } = await import("../tools/rollback-v4.mjs");
  const r = await db();
  const saved = await r.get(K.state);
  const cur = JSON.parse(JSON.stringify(saved));
  C.findProduct(cur, "pancake-paradise").soldOut = true; // a later change, kept
  await r.set(K.state, cur);
  const plan = await planRollback(r, K, C);
  assert.ok(plan.changes.some((c) => /Oriental Green Bowl : 16,000 DT -> 15,000 DT/.test(c)));
  assert.ok(plan.changes.some((c) => /Fresh Glow Bowl : photo/.test(c)));
  await applyRollback(r, K, plan);
  const m = (await L.loadMenu()).menu;
  assert.equal(C.findProduct(m, "oriental-green-bowl").price, 15000);
  assert.equal(C.findProduct(m, "creamy-carbonara").price, 11900); // pâtes: not part of the V4 update
  assert.equal(C.findProduct(m, "fresh-glow-bowl").image, "img/p/fresh-glow-bowl.webp");
  assert.equal(C.findProduct(m, "pancake-paradise").soldOut, true);
  assert.equal(C.findProduct((await L.loadMenu()).menu, "oriental-green-bowl").price, 15000, "the update does not come back by itself");
  await assert.rejects(planRollback(r, K, C), /déjà été annulée/);
  // back to the V4 menu for the next tests
  await r.set(K.state, { ...saved, rev: (await r.incr(K.menuRev)) });
  await r.del(K.patchesUndone);
});

test("prices: cart total and order total computed by the server with the new prices", async () => {
  const m = (await L.loadMenu()).menu;
  const items = [{ pid: "classic-caesar", q: 2, opts: opts(m, "classic-caesar") }, { pid: "avocado-sunrise", q: 1, opts: opts(m, "avocado-sunrise") }, { pid: "creamy-carbonara", q: 1, opts: opts(m, "creamy-carbonara") }];
  const r = await call("/api/orders", { method: "POST", data: { ...customer, items, total: 1 } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.total, 2 * 13500 + 13000 + 11900 + m.settings.fee); // prices of 30/12/2026
  await N.settle();
});

test("photos: the exact uploaded images, stored with the site's images, white margins trimmed only", () => {
  for (const f of ["fresh-glow-bowl-v4.webp", "tiramisu-dream-v4.webp"]) {
    const p = path.join(root, "img/p", f);
    assert.ok(existsSync(p), f); assert.ok(statSync(p).size > 40_000, f + " keeps its quality");
  }
  const m = C.normalizeMenu(C.defaultMenu());
  assert.equal(C.findProduct(m, "fresh-glow-bowl").image, "img/p/fresh-glow-bowl-v4.webp");
  assert.equal(C.findProduct(m, "tiramisu-dream").image, "img/p/tiramisu-dream-v4.webp");
});

test("photos: replacing a V4 photo from the admin turns the blending off for that dish", async () => {
  const st = (await call("/api/state")).body;
  const products = st.state.products.map((p) => (p.id === "fresh-glow-bowl" ? { ...p, image: "/api/image?id=abcd1234" } : p));
  const r = await call("/api/state", { method: "PUT", auth: tok, data: { products, base: st.rev } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = r.body.state.products.find((x) => x.id === "fresh-glow-bowl");
  assert.equal(p.image, "/api/image?id=abcd1234"); assert.equal(p.blend, false);
  assert.equal(r.body.state.products.find((x) => x.id === "tiramisu-dream").blend, true);
});

// =============================================================== availability
test("availability: ÉPUISÉ saved at once, shown to customers, refused by the server with the reason", async () => {
  const m0 = (await L.loadMenu()).menu;
  const item = { pid: "beef-melt-bowl", q: 1, opts: opts(m0, "beef-melt-bowl") };
  assert.equal((await call("/api/state", { method: "PATCH", data: { pid: "beef-melt-bowl", soldOut: true } })).status, 401);
  assert.equal((await call("/api/state", { method: "PATCH", auth: tok, data: { pid: "beef-melt-bowl", soldOut: "yes" } })).status, 400);
  assert.equal((await call("/api/state", { method: "PATCH", auth: tok, data: { pid: "nope", soldOut: true } })).status, 404);
  const rev0 = (await call("/api/state")).body.rev;
  const r = await call("/api/state", { method: "PATCH", auth: tok, data: { pid: "beef-melt-bowl", soldOut: true } });
  assert.equal(r.status, 200); assert.equal(r.body.soldOut, true); assert.equal(r.body.rev, rev0 + 1);
  // the customer site sees it at the next refresh (pulse revision changed)
  const st = (await call("/api/state")).body;
  const p = st.state.products.find((x) => x.id === "beef-melt-bowl");
  assert.equal(p.soldOut, true);
  const ps = C.productState(st.state, p);
  assert.deepEqual([ps.visible, ps.available, ps.soldOut], [true, false, true]);
  // an order with it is refused, with the reason and the dish to remove
  const before = await (await db()).zcard(K.orders);
  const bad = await call("/api/orders", { method: "POST", data: { ...customer, items: [item, { pid: "classic-caesar", q: 1, opts: opts(m0, "classic-caesar") }] } });
  assert.equal(bad.status, 409);
  assert.match(bad.body.error, /Beef Melt Bowl.*[ÉE]puis[ée]/i);
  assert.deepEqual(bad.body.unavailable, ["beef-melt-bowl"]);
  assert.equal(await (await db()).zcard(K.orders), before, "no order saved");
  // the other dishes of the section can still be ordered
  assert.equal((await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "golden-chicken-bowl", q: 1, opts: opts(m0, "golden-chicken-bowl") }] } })).status, 201);
  // a stale admin page cannot overwrite the change (revision check)
  const stale = await call("/api/state", { method: "PUT", auth: tok, data: { products: m0.products, base: rev0 } });
  assert.equal(stale.status, 409);
  // DISPONIBLE again: orders accepted
  assert.equal((await call("/api/state", { method: "PATCH", auth: tok, data: { pid: "beef-melt-bowl", soldOut: false } })).status, 200);
  assert.equal((await call("/api/orders", { method: "POST", data: { ...customer, items: [item] } })).status, 201);
  // it persists like the rest of the menu
  assert.equal(C.findProduct((await L.loadMenu()).menu, "beef-melt-bowl").soldOut, false);
  await N.settle();
});

test("availability: quick toggles from two admins at once are all kept (menu lock)", async () => {
  const ids = ["classic-caesar", "avocado-sunrise", "italian-classic", "power-shake", "pancake-paradise", "mushroom-velvet"];
  const res = await Promise.all(ids.map((pid) => call("/api/state", { method: "PATCH", auth: tok, data: { pid, soldOut: true } })));
  res.forEach((x) => assert.equal(x.status, 200));
  const m = (await L.loadMenu()).menu;
  for (const pid of ids) assert.equal(C.findProduct(m, pid).soldOut, true, pid);
  await Promise.all(ids.map((pid) => call("/api/state", { method: "PATCH", auth: tok, data: { pid, soldOut: false } })));
  const m2 = (await L.loadMenu()).menu;
  for (const pid of ids) assert.equal(C.findProduct(m2, pid).soldOut, false, pid);
});

// =============================================================== notifications
const PROVIDERS = {
  TELEGRAM_BOT_TOKEN: "123456:SECRET-telegram-token", TELEGRAM_API_BASE: undefined, TELEGRAM_CHAT_ID_ADMIN_1: "111", TELEGRAM_CHAT_ID_ADMIN_2: "222", TELEGRAM_CHAT_ID_ADMIN_3: "444",
  ADMIN_PHONE_1: "+216 20 111 609", ADMIN_PHONE_2: "20222129", ADMIN_PHONE_3: "+216 20 333 474", // test numbers, not the real ones
  SMS_PROVIDER: "twilio", SMS_API_KEY: "AC_test_sid", SMS_API_SECRET: "SECRET-twilio-token", SMS_FROM: "+15550001111", TWILIO_API_BASE: undefined,
  WHATSAPP_PROVIDER: "meta", WHATSAPP_ACCESS_TOKEN: "SECRET-wa-token", WHATSAPP_PHONE_NUMBER_ID: "998877", WHATSAPP_API_BASE: undefined,
  WHATSAPP_APP_SECRET: "SECRET-wa-app", WHATSAPP_VERIFY_TOKEN: "verify-me", PUBLIC_URL: "https://plateli.example",
};
async function order(name = customer.name) {
  const m = (await L.loadMenu()).menu;
  const r = await call("/api/orders", { method: "POST", data: { ...customer, name, items: [{ pid: "earthy-balance-bowl", q: 2, opts: opts(m, "earthy-balance-bowl") }] } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await N.settle();
  return r.body;
}
const event = async (id) => (await N.history(50)).find((e) => e.id === id);
const byK = (ev) => Object.fromEntries(ev.deliveries.map((d) => [d.k, d]));

test("notifications: NEW_ORDER_CREATED after saving -> Telegram, SMS and WhatsApp to the three admins, honest statuses", async () => {
  setEnv({ ...PROVIDERS, TELEGRAM_API_BASE: FAKE, TWILIO_API_BASE: FAKE, WHATSAPP_API_BASE: FAKE });
  seen.length = 0;
  const o = await order();
  const ev = await event(o.id);
  assert.ok(ev, "event recorded");
  const d = byK(ev);
  assert.deepEqual(Object.keys(d).sort(), ["sms:0", "sms:1", "sms:2", "telegram:0", "telegram:1", "telegram:2", "whatsapp:0", "whatsapp:1", "whatsapp:2"]); // no push device: no push record
  for (const k of ["telegram:0", "telegram:1", "telegram:2"]) assert.equal(d[k].status, "sent", k);
  // SMS and WhatsApp: handed to the provider, NOT delivered until a receipt comes
  for (const k of ["sms:0", "sms:1", "sms:2", "whatsapp:0", "whatsapp:1", "whatsapp:2"]) assert.equal(d[k].status, "accepted", k);
  // what each provider received
  const tg = sent((x) => x.path.endsWith("/sendMessage"));
  assert.equal(tg.length, 3);
  assert.ok(tg.every((x) => x.orderSaved), "the alert left after the order was saved");
  assert.deepEqual(tg.map((x) => JSON.parse(x.body).chat_id).sort(), ["111", "222", "444"]);
  assert.match(JSON.parse(tg[0].body).text, new RegExp(`${o.id}[\\s\\S]*Sami Ben Ali[\\s\\S]*Total : \\d+,\\d{3} DT[\\s\\S]*espèces[\\s\\S]*La Marsa · \\d\\d:\\d\\d`));
  const sms = sent((x) => x.path.includes("/Messages.json")).map((x) => new URLSearchParams(x.body));
  assert.deepEqual(sms.map((x) => x.get("To")).sort(), ["+21620111609", "+21620222129", "+21620333474"]);
  assert.match(sms[0].get("Body"), new RegExp(`^PLATELI: nouvelle commande ${o.id}\\. Client: Sami Ben Ali\\. Total: \\d+,\\d{3} DT\\. Livraison La Marsa\\. \\d\\d:\\d\\d\\.`));
  assert.ok(sms[0].get("Body").length <= 160, "one SMS");
  assert.ok(!/[—·’]/.test(sms[0].get("Body")), "plain characters (GSM)");
  assert.equal(sms[0].get("StatusCallback"), "https://plateli.example/api/notify-hook?p=twilio");
  const wa = sent((x) => x.path.endsWith("/messages")).map((x) => JSON.parse(x.body));
  assert.equal(wa.length, 3);
  assert.equal(wa[0].type, "template"); assert.equal(wa[0].template.name, "nouvelle_commande");
  assert.equal(wa[0].template.components[0].parameters[0].text, o.id);
  assert.ok(sent((x) => x.path.endsWith("/messages")).every((x) => x.headers.authorization === "Bearer SECRET-wa-token"));
});

test("notifications: the same order never notifies twice (idempotent event)", async () => {
  const o = await order("Leila");
  const n = seen.length;
  const saved = await (await db()).get(K.order(o.id));
  await N.emit("NEW_ORDER_CREATED", saved); await N.emit("NEW_ORDER_CREATED", saved);
  await N.settle();
  assert.equal(seen.length, n, "no second message");
  assert.equal((await N.history(50)).filter((e) => e.id === o.id).length, 1);
});

test("notifications: a failing channel retries, never blocks the order or the other channels", async () => {
  let failsLeft = 2;
  behave.telegram = (m) => (m.chat_id === "222" && failsLeft-- > 0 ? { status: 502, body: { ok: false, description: "Bad Gateway" } } : null);
  behave.whatsapp = () => ({ status: 400, body: { error: { message: "(#132001) Template name does not exist in the translation (token SECRET-wa-token)" } } });
  const t0 = Date.now();
  const o = await order("Karim");
  const d = byK(await event(o.id));
  assert.equal(d["telegram:0"].status, "sent");
  assert.equal(d["telegram:1"].status, "retry"); assert.equal(d["telegram:1"].tries, 2); assert.ok(d["telegram:1"].nextAt > t0);
  assert.equal(d["whatsapp:0"].status, "failed"); assert.equal(d["whatsapp:0"].tries, 1, "a 4xx is not retried");
  assert.match(d["whatsapp:0"].error, /Template name does not exist/);
  assert.ok(!d["whatsapp:0"].error.includes("SECRET-wa-token"), "a credential echoed by a provider is hidden");
  assert.equal(d["sms:0"].status, "accepted");
  // not due yet: tick does nothing; the admin's "Réessayer" sends it now
  assert.equal((await N.tick()).tried, 0);
  const r = await call("/api/notify", { method: "POST", auth: tok, data: { op: "retry", id: o.id, k: "telegram:1" } });
  assert.equal(r.status, 200); assert.equal(r.body.delivery.status, "sent"); assert.equal(r.body.delivery.tries, 3);
  // a sent message is never sent again, even if asked
  const n = seen.length;
  await N.attempt(o.id, "telegram:1"); await N.tick();
  assert.equal(seen.length, n);
  behave = {};
  // a provider that does not answer at all: the order is still saved at once
  setEnv({ TELEGRAM_API_BASE: "http://127.0.0.1:9", TWILIO_API_BASE: "http://127.0.0.1:9", WHATSAPP_API_BASE: "http://127.0.0.1:9" });
  const m = (await L.loadMenu()).menu;
  const t1 = Date.now();
  const ok = await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "earthy-balance-bowl", q: 1, opts: opts(m, "earthy-balance-bowl") }] } });
  assert.equal(ok.status, 201); assert.ok(Date.now() - t1 < 1500, "the order does not wait for the alerts");
  await N.settle();
  const d2 = byK(await event(ok.body.id));
  assert.ok(Object.values(d2).every((x) => ["retry", "failed"].includes(x.status)), JSON.stringify(d2));
  assert.match(d2["telegram:0"].error, /injoignable|délai/);
  setEnv({ TELEGRAM_API_BASE: FAKE, TWILIO_API_BASE: FAKE, WHATSAPP_API_BASE: FAKE });
  // later, due retries are sent by tick (called by open admin pages)
  const r2 = await db();
  for (const k of ["telegram:0", "telegram:1"]) { const x = await r2.get(K.notifD(ok.body.id, k)); x.nextAt = Date.now() - 1; await r2.set(K.notifD(ok.body.id, k), x); }
  const tk = await call("/api/notify", { method: "POST", auth: tok, data: { op: "tick" } });
  assert.ok(tk.body.tried >= 2);
  const d3 = byK(await event(ok.body.id));
  assert.equal(d3["telegram:0"].status, "sent"); assert.equal(d3["telegram:1"].status, "sent");
});

test("notifications: mock mode is labelled as a simulation and sends nothing", async () => {
  setEnv({ SMS_PROVIDER: "mock", WHATSAPP_PROVIDER: "mock" });
  const n = sent((x) => x.path.includes("/Messages.json") || x.path.endsWith("/messages")).length;
  const o = await order("Mock");
  const d = byK(await event(o.id));
  for (const k of ["sms:0", "sms:1", "whatsapp:0", "whatsapp:1"]) { assert.equal(d[k].status, "mock", k); assert.match(d[k].detail, /Mode test/); }
  assert.equal(sent((x) => x.path.includes("/Messages.json") || x.path.endsWith("/messages")).length, n, "nothing sent");
  const t = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "sms", who: 0 } });
  assert.equal(t.body.test.deliveries[0].status, "mock");
  setEnv({ SMS_PROVIDER: "twilio", WHATSAPP_PROVIDER: "meta" });
});

test("notifications: generic HTTP SMS provider with placeholders and a success check", async () => {
  setEnv({ SMS_PROVIDER: "http", SMS_HTTP_URL: `${FAKE}/sms?u={key}&p={secret}&to={to_digits}&msg={text}`, SMS_HTTP_OK: "^OK", SMS_API_KEY: "user1", SMS_API_SECRET: "pw1" });
  const t = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "sms", who: 1 } });
  assert.equal(t.body.test.deliveries[0].status, "accepted");
  const q = sent((x) => x.path === "/sms").at(-1).query;
  assert.equal(q.to, "21620222129"); assert.equal(q.u, "user1"); assert.match(q.msg, /^PLATELI: TEST/);
  behave.http = () => "ERR 105 invalid number";
  const t2 = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "sms", who: 1 } });
  assert.equal(t2.body.test.deliveries[0].status, "retry"); // a 200 that is not "OK…" is not a success
  behave = {};
  setEnv({ SMS_PROVIDER: "twilio", SMS_HTTP_URL: undefined, SMS_HTTP_OK: undefined, SMS_API_KEY: "AC_test_sid", SMS_API_SECRET: "SECRET-twilio-token" });
});

test("notifications: delivery receipts are checked (signatures) and never downgrade a status", async () => {
  const o = await order("Receipt");
  const r = await db();
  const d = byK(await event(o.id));
  // Twilio: a signed receipt marks the SMS delivered; a wrong signature changes nothing
  const smsRec = await r.get(K.notifD(o.id, "sms:0"));
  const form = new URLSearchParams({ MessageSid: smsRec.ref, MessageStatus: "delivered", AccountSid: "AC_test_sid" });
  const sig = (p) => crypto.createHmac("sha1", "SECRET-twilio-token").update("https://plateli.example/api/notify-hook?p=twilio" + [...p.keys()].sort().map((k) => k + p.get(k)).join("")).digest("base64");
  const hdr = { "Content-Type": "application/x-www-form-urlencoded" };
  assert.equal((await call("/api/notify-hook?p=twilio", { method: "POST", raw: form.toString(), headers: { ...hdr, "X-Twilio-Signature": "bad" } })).status, 403);
  assert.equal((await call("/api/notify-hook?p=twilio", { method: "POST", raw: form.toString(), headers: { ...hdr, "X-Twilio-Signature": sig(form) } })).status, 204);
  assert.equal((await r.get(K.notifD(o.id, "sms:0"))).status, "delivered");
  // WhatsApp: verification handshake, then signed statuses; "delivered" after "read" is ignored
  const v = await call("/api/notify-hook?p=whatsapp&hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=4242");
  assert.equal(v.status, 200); assert.equal(v.body, 4242);
  assert.equal((await call("/api/notify-hook?p=whatsapp&hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1")).status, 403);
  const waRec = await r.get(K.notifD(o.id, "whatsapp:0"));
  const wa = (status) => JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: waRec.ref, status }] } }] }] });
  const wsig = (b) => "sha256=" + crypto.createHmac("sha256", "SECRET-wa-app").update(b).digest("hex");
  assert.equal((await call("/api/notify-hook?p=whatsapp", { method: "POST", raw: wa("read"), headers: { "Content-Type": "application/json" } })).status, 403);
  for (const s of ["read", "delivered"]) assert.equal((await call("/api/notify-hook?p=whatsapp", { method: "POST", raw: wa(s), headers: { "Content-Type": "application/json", "X-Hub-Signature-256": wsig(wa(s)) } })).status, 200);
  assert.equal((await r.get(K.notifD(o.id, "whatsapp:0"))).status, "read");
  // a failure receipt for a message only accepted marks it failed with the reason
  const wa1 = await r.get(K.notifD(o.id, "whatsapp:1"));
  const fb = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: wa1.ref, status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] }] } }] }] });
  await call("/api/notify-hook?p=whatsapp", { method: "POST", raw: fb, headers: { "Content-Type": "application/json", "X-Hub-Signature-256": wsig(fb) } });
  const f = await r.get(K.notifD(o.id, "whatsapp:1"));
  assert.equal(f.status, "failed"); assert.match(f.error, /undeliverable/);
  assert.ok(d["telegram:0"]);
});

test("notifications: push to the admin devices, signed receipt from the device, dead subscriptions removed", async () => {
  const r = await db();
  // a subscription whose push service answers 410 Gone is dropped, and the test reports it honestly
  const id = await N.addPushSub({ endpoint: "https://push.example/push/dead", keys: webpushKeys() }, "Ancien appareil");
  assert.ok(id);
  assert.equal((await N.pushDevices()).length, 1);
  // a real send through web-push, with the push services answered here: one device OK, one gone (410)
  const https = (await import("node:https")).default, realRequest = https.request, pushes = [];
  https.request = (o, cb) => {
    const { EventEmitter } = events;
    const req = new EventEmitter(); let body = Buffer.alloc(0);
    req.write = (b) => { body = Buffer.concat([body, Buffer.from(b)]); }; req.destroy = () => {};
    req.end = () => setImmediate(() => { pushes.push({ path: o.path, headers: o.headers, size: body.length }); const res = new EventEmitter(); res.statusCode = o.path.endsWith("/dead") ? 410 : 201; res.headers = {}; cb(res); res.emit("end"); });
    return req;
  };
  try {
    const keys = webpushKeys();
    await N.addPushSub({ endpoint: "https://push.example/push/ok", keys }, "Téléphone admin");
    const t = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "push" } });
    const dv = t.body.test.deliveries[0];
    assert.equal(dv.status, "accepted"); assert.match(dv.detail, /1\/2 appareil.*1 abonnement\(s\) expiré/);
    assert.deepEqual((await N.pushDevices()).map((x) => x.label), ["Téléphone admin"], "the dead subscription is removed");
    const ok = pushes.find((x) => x.path.endsWith("/ok"));
    assert.equal(ok.headers.TTL, 3600); assert.equal(ok.headers.Urgency, "high"); assert.match(ok.headers.Authorization, /^vapid t=/); assert.ok(ok.size > 100, "encrypted payload");
    // an order reaches the subscribed device too
    const o = await order("Push");
    assert.equal(byK(await event(o.id))["push:all"].status, "accepted");
  } finally { https.request = realRequest; }
  await N.removePushSub({ endpoint: "https://push.example/push/ok" });
  // the receipt endpoint only accepts the token signed by the server
  const ev = N.testEvent("push", "all");
  await r.set(K.notif(ev.id), { ...ev, keys: ["push:all"] });
  await r.set(K.notifD(ev.id, "push:all"), { k: "push:all", ch: "push", who: "all", status: "accepted", tries: 1, at: Date.now() });
  assert.equal((await call("/api/notify-hook?p=push", { method: "POST", data: { ev: ev.id, dk: "push:all", ack: "forged" } })).status, 403);
  assert.equal((await call("/api/notify-hook?p=push", { method: "POST", data: { ev: ev.id, dk: "push:all", ack: await N.ackToken(ev.id, "push:all") } })).status, 200);
  assert.equal((await r.get(K.notifD(ev.id, "push:all"))).status, "delivered");
  // VAPID key: generated once, the same for every device
  const k1 = (await call("/api/notify", { method: "POST", auth: tok, data: { op: "push-key" } })).body.key;
  const k2 = (await call("/api/notify", { method: "POST", auth: tok, data: { op: "push-key" } })).body.key;
  assert.equal(k1, k2); assert.match(k1, /^[A-Za-z0-9_-]{80,}$/);
  assert.equal((await call("/api/notify", { method: "POST", auth: tok, data: { op: "push-sub", sub: { endpoint: "http://not-https", keys: {} } } })).status, 400);
  // only the browsers' push services are accepted as endpoints (the server never posts anywhere else)
  assert.equal((await call("/api/notify", { method: "POST", auth: tok, data: { op: "push-sub", sub: { endpoint: "https://169.254.169.254/latest", keys: webpushKeys() } } })).status, 400);
  assert.equal((await call("/api/notify", { method: "POST", auth: tok, data: { op: "push-sub", sub: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: webpushKeys() }, label: "Android" } })).status, 200);
  await N.removePushSub({ endpoint: "https://fcm.googleapis.com/fcm/send/abc" });
  const id2 = await N.addPushSub({ endpoint: "https://push.example/push/other", keys: webpushKeys() }, "Autre");
  await call("/api/notify", { method: "POST", auth: tok, data: { op: "push-unsub", id: id2 } });
  assert.equal((await N.pushDevices()).length, 0);
  assert.ok(id);
});

test("notifications admin: admin only, settings, Telegram linking, no secret and no full phone number in the answer", async () => {
  assert.equal((await call("/api/notify")).status, 401);
  assert.equal((await call("/api/notify", { method: "POST", data: { op: "tick" } })).status, 401);
  const g = await call("/api/notify", { auth: tok });
  assert.equal(g.status, 200);
  const txt = JSON.stringify(g.body);
  for (const secret of ["SECRET-telegram-token", "SECRET-twilio-token", "SECRET-wa-token", "SECRET-wa-app", "verify-me", "20111609", "20222129", "20333474", "AC_test_sid"]) assert.ok(!txt.includes(secret), "leaks " + secret);
  assert.equal(g.body.admins[0].phone, "+216 •• ••• 609"); assert.equal(g.body.admins[0].phoneSrc, "env");
  assert.equal(g.body.channels.telegram.ok, true); assert.equal(g.body.channels.sms.provider, "twilio"); assert.equal(g.body.channels.whatsapp.receipts, true);
  assert.ok(g.body.history.length > 3);
  // invalid phone refused, valid one stored (masked when shown), channel switched off -> no record for it
  assert.equal((await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{ phone: "abc" }] } })).status, 400);
  const p = await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{}, { name: "Associé", phone: "+216 50 111 222" }], enabled: { whatsapp: false } } });
  assert.equal(p.status, 200); assert.equal(p.body.admins[1].phone, "+216 •• ••• 222"); assert.equal(p.body.admins[1].name, "Associé");
  const o = await order("Off");
  const d = byK(await event(o.id));
  assert.ok(!d["whatsapp:0"] && d["sms:1"]);
  const smsTo = sent((x) => x.path.includes("/Messages.json")).slice(-3).map((x) => new URLSearchParams(x.body).get("To")).sort();
  assert.deepEqual(smsTo, ["+21620111609", "+21620333474", "+21650111222"]);
  await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{}, { name: "Admin 2", phone: "" }], enabled: { whatsapp: true } } });
  // Telegram: chats that wrote to the bot, then linked from the dashboard
  const f = await call("/api/notify", { method: "POST", auth: tok, data: { op: "tg-find" } });
  assert.deepEqual(f.body.chats.map((c) => c.name), ["Moemen", "Associé"]);
  const l = await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{ tg: "333", tgName: "Moemen" }] } });
  assert.equal(l.body.admins[0].tg, true); assert.equal(l.body.admins[0].tgName, "Moemen");
  const t = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "telegram", who: 0 } });
  assert.equal(t.body.test.deliveries[0].status, "sent");
  assert.equal(JSON.parse(sent((x) => x.path.endsWith("/sendMessage")).at(-1).body).chat_id, "333");
  await call("/api/notify", { method: "PUT", auth: tok, data: { admins: [{ tg: "" }] } });
  // a test to an admin with no address is a clear failure, not a silent success
  setEnv({ ADMIN_PHONE_2: undefined });
  const t2 = await call("/api/notify", { method: "POST", auth: tok, data: { op: "test", ch: "sms", who: 1 } });
  assert.equal(t2.body.test.deliveries[0].status, "failed"); assert.match(t2.body.test.deliveries[0].error, /Aucun numéro/);
  setEnv({ ADMIN_PHONE_2: PROVIDERS.ADMIN_PHONE_2 });
  // not configured at all: no record, the dashboard says what is missing (names of variables only)
  setEnv({ TELEGRAM_BOT_TOKEN: undefined, SMS_PROVIDER: undefined, WHATSAPP_PROVIDER: undefined });
  const g2 = await call("/api/notify", { auth: tok });
  assert.equal(g2.body.channels.telegram.ok, false); assert.equal(g2.body.channels.telegram.missing, "TELEGRAM_BOT_TOKEN");
  const o2 = await order("Nothing");
  assert.deepEqual((await event(o2.id)).deliveries, []);
});

test("index.html: no admin phone number and no provider secret in the public page", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(path.join(root, "index.html"), "utf8") + readFileSync(path.join(root, "sw.js"), "utf8");
  // no international number and no Tunisian mobile number, except the fake ones of the offline demo (55 000 xxx)
  assert.deepEqual(page.match(/\+216\s*\d/g) || [], []);
  const phones = (page.match(/(?<![\d.#])[2459]\d(?:[ .]?\d{3}){2}(?!\d)/g) || []).filter((x) => !/^55 000 \d{3}$/.test(x));
  assert.deepEqual(phones, []);
  for (const k of ["ADMIN_PHONE_1", "ADMIN_PHONE_2", "ADMIN_PHONE_3"]) { const v = (process.env[k] || "").replace(/\D/g, "").slice(-8); if (v) assert.ok(!page.replace(/\D/g, "").includes(v), k); }
});

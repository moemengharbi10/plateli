// API tests against the local server (in-memory database).  Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
let srv, tok;

async function call(p, { method = "GET", data, auth } = {}) {
  const headers = {};
  if (data !== undefined) headers["Content-Type"] = "application/json";
  if (auth) headers.Authorization = "Bearer " + auth;
  const r = await fetch(BASE + p, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
}
const customer = { name: "Test Client", phone: "55 123 456", addr: "Rue du Test 12, Tunis", pay: "Espèces" };

test.before(async () => {
  srv = spawn(process.execPath, ["dev-server.mjs"], { cwd: root, env: { ...process.env, PORT: String(PORT), ADMIN_PASSWORD: "test-pass", KV_REST_API_URL: "", KV_REST_API_TOKEN: "", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" }, stdio: "pipe" });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + "/api/pulse"); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error("server did not start");
});
test.after(() => srv?.kill());

test("menu: V2 state served, pulse cached by the CDN", async () => {
  const r = await call("/api/state");
  assert.equal(r.status, 200); assert.equal(r.body.v, 2);
  assert.equal(r.body.state.products.find((p) => p.id === "golden-granola-bowl").price, 10000);
  const p = await call("/api/pulse");
  assert.equal(p.status, 200); assert.equal(typeof p.body.m, "number");
  assert.match(p.headers.get("vercel-cdn-cache-control"), /max-age=3/);
});

test("admin login: wrong password refused, right one returns a token", async () => {
  assert.equal((await call("/api/login", { method: "POST", data: { password: "nope" } })).status, 401);
  const r = await call("/api/login", { method: "POST", data: { password: "test-pass" } });
  assert.equal(r.status, 200); tok = r.body.token; assert.ok(tok);
  assert.equal((await call("/api/orders")).status, 401);
  assert.equal((await call("/api/state", { method: "PUT", data: { settings: { fee: 0 } } })).status, 401);
});

let orderId, orderTok;
test("order: prices computed by the server, options and grams saved in the snapshot", async () => {
  const before = (await call("/api/pulse")).body.o;
  const missing = await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "smoky-chicken-toast", q: 1, opts: { pain: "tourte" } }] } });
  assert.equal(missing.status, 400); assert.match(missing.body.error, /Cuisson/);
  const r = await call("/api/orders", { method: "POST", data: { ...customer, items: [
    { pid: "smoky-chicken-toast", q: 1, opts: { pain: "tourte", cuisson: "beurre" }, mods: { avocat: 1 }, p: 1 },
    { pid: "golden-granola-bowl", q: 2, mods: { granola: 1, miel: -1 }, p: 1 },
  ] } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // 13.5 + 2.5 (35 g avocado) + 2 × (10 + 2) + 2 delivery = 42 DT, whatever the browser claims
  assert.equal(r.body.total, 42000);
  orderId = r.body.id; orderTok = r.body.t;
  assert.ok((await call("/api/pulse")).body.o > before);
  const t = await call(`/api/track?id=${orderId}&t=${orderTok}`);
  assert.equal(t.status, 200); assert.equal(t.body.order.status, 0);
  const it = t.body.order.items;
  assert.deepEqual(it[0].opts.map((o) => `${o.g}:${o.c}`), ["Pain:Pain tourte", "Cuisson:Beurre"]);
  assert.deepEqual(it[0].mods, [{ id: "avocat", n: "Avocat", base: 50, add: 35, total: 85, price: 2500 }]);
  assert.deepEqual(it[1].removed, ["Miel"]);
  assert.equal(t.body.order.name, undefined); // tracking never returns personal data
});

test("admin: status changes, cancellation and archive; customer sees them", async () => {
  const list = await call("/api/orders", { auth: tok });
  assert.equal(list.status, 200); assert.ok(list.body.orders.some((o) => o.id === orderId && !o.seenAt));
  assert.equal((await call("/api/orders", { method: "PATCH", auth: tok, data: { id: orderId, status: 7 } })).status, 400);
  let r = await call("/api/orders", { method: "PATCH", auth: tok, data: { id: orderId, status: 1 } });
  assert.equal(r.body.order.status, 1); assert.ok(r.body.order.seenAt);
  assert.equal((await call(`/api/track?id=${orderId}&t=${orderTok}`)).body.order.status, 1);
  r = await call("/api/orders", { method: "PATCH", auth: tok, data: { id: orderId, status: 4 } });
  assert.equal(r.body.order.status, 4); assert.ok(r.body.order.cancelledAt);
  assert.deepEqual(r.body.order.history.map((h) => h.s), [0, 1, 4]);
  r = await call("/api/orders", { method: "PATCH", auth: tok, data: { id: orderId, archived: true } });
  assert.equal(r.body.order.archived, true);
  const again = await call("/api/orders", { auth: tok });
  assert.ok(again.body.orders.some((o) => o.id === orderId && o.archived)); // archived ≠ deleted
});

test("admin menu: saved, cleaned, versioned; a hidden category blocks its products", async () => {
  const st = (await call("/api/state")).body;
  const cats = st.state.categories.map((c) => (c.id === "sweet" ? { ...c, active: false } : c));
  const stale = await call("/api/state", { method: "PUT", auth: tok, data: { categories: cats, base: st.rev - 1 } });
  assert.equal(stale.status, 409); // edited elsewhere in the meantime
  const r = await call("/api/state", { method: "PUT", auth: tok, data: { categories: cats, base: st.rev } });
  assert.equal(r.status, 200); assert.ok(r.body.rev > st.rev);
  assert.equal((await call("/api/pulse")).body.m, r.body.rev);
  const o = await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "fresh-glow-bowl", q: 1 }] } });
  assert.equal(o.status, 409);
  // historical order keeps its snapshot
  assert.equal((await call(`/api/track?id=${orderId}&t=${orderTok}`)).body.order.items[1].n, "Golden Granola Bowl");
  // restore
  const back = await call("/api/state", { method: "PUT", auth: tok, data: { categories: st.state.categories } });
  assert.equal(back.status, 200);
  assert.equal((await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "fresh-glow-bowl", q: 1 }] } })).status, 201);
});

test("admin menu: invalid data rejected or cleaned", async () => {
  const bad = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { fee: -10, hours: "x" }, products: [{ id: "hack", cat: "toasts", name: "Hack", price: 1000, image: "https://evil.example/x.png", groups: [], recipe: [] }] } });
  assert.equal(bad.status, 200);
  const st = (await call("/api/state")).body.state;
  assert.equal(st.settings.fee, 0);
  assert.equal(st.products.length, 1); assert.equal(st.products[0].image, "");
});

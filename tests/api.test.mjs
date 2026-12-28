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

let ipSeq = 0;
async function call(p, { method = "GET", data, auth } = {}) {
  const headers = { "X-Real-IP": "10.0.0." + (++ipSeq % 250) }; // each call from its own address: the rate limits are tested apart
  if (data !== undefined) headers["Content-Type"] = "application/json";
  if (auth) headers.Authorization = "Bearer " + auth;
  const r = await fetch(BASE + p, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
}
const customer = { name: "Test Client", phone: "55 123 456", addr: "Rue du Test 12, Tunis", zone: "la-marsa", pay: "Espèces" };

test.before(async () => {
  srv = spawn(process.execPath, ["dev-server.mjs"], { cwd: root, env: { ...process.env, PLATELI_NO_ENV_FILE: "1", PORT: String(PORT), ADMIN_PASSWORD: "test-pass", KV_REST_API_URL: "", KV_REST_API_TOKEN: "", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" }, stdio: "pipe" });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + "/api/pulse"); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error("server did not start");
});
test.after(() => srv?.kill());

test("menu: V3 state served, pulse cached by the CDN", async () => {
  const r = await call("/api/state");
  assert.equal(r.status, 200); assert.equal(r.body.v, 3);
  assert.equal(r.body.state.products.find((p) => p.id === "oriental-green-bowl").price, 16000);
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
test("order: prices computed by the server, options, supplements and sauce saved in the snapshot", async () => {
  const before = (await call("/api/pulse")).body.o;
  const missing = await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "smoky-chicken-toast", q: 1, opts: { pain: "tourte" } }] } });
  assert.equal(missing.status, 400); assert.match(missing.body.error, /Cuisson/);
  // the browser cannot remove an ingredient, add a supplement that is not offered, or order Ruby Fresh
  for (const item of [{ pid: "creamy-carbonara", opts: { cuisson: "huile" }, mods: { pates: -1 } }, { pid: "beef-melt-bowl", opts: { riz: "blanc", fromage: "mozzarella", cuisson: "huile" }, mods: { "patate-douce": 1 } }, { pid: "golden-granola-bowl", mods: { granola: 1 } }, { pid: "ruby-fresh" }]) {
    const bad = await call("/api/orders", { method: "POST", data: { ...customer, items: [item] } });
    assert.equal(bad.status, 409, JSON.stringify(item));
  }
  const r = await call("/api/orders", { method: "POST", data: { ...customer, items: [
    { pid: "oriental-green-bowl", q: 1, opts: { "mais-houmous": "houmous", cuisson: "huile" }, mods: { "riz-jaune": 1, "poulet-grille": 1, avocat: 1 }, p: 1 },
    { pid: "triple-egg-power-bowl", q: 1, opts: { riz: "blanc", cuisson: "beurre" }, mods: { oeufs: 2, "pommes-de-terre": 1 }, p: 1 },
    { pid: "creamy-carbonara", q: 2, opts: { cuisson: "huile" }, mods: { "jambon-fume": 1, "fromage-rape": 2 }, p: 1 },
  ], total: 1 } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // 24 + 17.1 + 2 × 16.9 + 2 delivery = 76.9 DT, whatever the browser claims (V4: +1 DT on the bowl)
  assert.equal(r.body.total, 76900);
  orderId = r.body.id; orderTok = r.body.t;
  assert.ok((await call("/api/pulse")).body.o > before);
  const t = await call(`/api/track?id=${orderId}&t=${orderTok}`);
  assert.equal(t.status, 200); assert.equal(t.body.order.status, 0);
  const it = t.body.order.items;
  assert.deepEqual(it.map((x) => x.p), [24000, 17100, 16900]);
  assert.deepEqual(it[0].opts.map((o) => `${o.g}:${o.c}`), ["Maïs ou houmous:Houmous", "Cuisson:Huile d'olive"]);
  assert.deepEqual(it[0].sauce, ["Sauce Chili"]);
  assert.deepEqual(it[0].mods.map((x) => x.txt), ["150 g + 75 g = 225 g", "130 g + 60 g = 190 g", "½ avocat + ¼ avocat = ¾ avocat"]);
  assert.deepEqual(it[1].mods.map((x) => [x.n, x.cnt, x.price]), [["Pommes de terre croustillantes", 1, 1000], ["Œufs", 2, 1600]]);
  assert.equal(it[0].det[0], "Sauce : Sauce Chili");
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
  assert.equal((await call(`/api/track?id=${orderId}&t=${orderTok}`)).body.order.items[1].n, "Triple Egg Power Bowl");
  // restore
  const back = await call("/api/state", { method: "PUT", auth: tok, data: { categories: st.state.categories } });
  assert.equal(back.status, 200);
  assert.equal((await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "fresh-glow-bowl", q: 1 }] } })).status, 201);
});

test("admin price change applies to new orders only; old orders keep their price", async () => {
  const st = (await call("/api/state")).body;
  const products = st.state.products.map((p) => (p.id === "creamy-carbonara" ? { ...p, price: 11900 } : p));
  const r = await call("/api/state", { method: "PUT", auth: tok, data: { products, base: st.rev } });
  assert.equal(r.status, 200);
  const o = await call("/api/orders", { method: "POST", data: { ...customer, items: [{ pid: "creamy-carbonara", q: 1, opts: { cuisson: "huile" } }] } });
  assert.equal(o.status, 201); assert.equal(o.body.total, 11900 + 2000);
  assert.equal((await call(`/api/track?id=${orderId}&t=${orderTok}`)).body.order.items[2].p, 16900);
});

test("rate limit: one address cannot place unlimited orders or try unlimited passwords", async () => {
  const hit = async (path, data) => { const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Real-IP": "10.9.9.9" }, body: JSON.stringify(data) }); return r.status; };
  const codes = []; for (let i = 0; i < 32; i++) codes.push(await hit("/api/orders", { ...customer, items: [{ pid: "coca-zero", q: 1 }] }));
  assert.equal(codes.filter((c) => c === 201).length, 30); assert.equal(codes.at(-1), 429);
  const pw = []; for (let i = 0; i < 9; i++) pw.push(await hit("/api/login", { password: "x" + i }));
  assert.deepEqual(pw.slice(0, 8), Array(8).fill(401)); assert.equal(pw[8], 429);
});

test("admin password change: checks, other sessions signed out, new password works", async () => {
  const other = (await call("/api/login", { method: "POST", data: { password: "test-pass" } })).body.token; // the partner's session
  assert.equal((await call("/api/login", { method: "PUT", data: { current: "test-pass", next: "nouveau-mdp-1" } })).status, 401);
  assert.equal((await call("/api/login", { method: "PUT", auth: tok, data: { current: "faux", next: "nouveau-mdp-1" } })).status, 403);
  assert.equal((await call("/api/login", { method: "PUT", auth: tok, data: { current: "test-pass", next: "court" } })).status, 400);
  const r = await call("/api/login", { method: "PUT", auth: tok, data: { current: "test-pass", next: "nouveau-mdp-1" } });
  assert.equal(r.status, 200); assert.ok(r.body.token);
  assert.equal((await call("/api/orders", { auth: other })).status, 401);
  assert.equal((await call("/api/orders", { auth: tok })).status, 401);
  tok = r.body.token;
  assert.equal((await call("/api/orders", { auth: tok })).status, 200);
  assert.equal((await call("/api/login", { method: "POST", data: { password: "test-pass" } })).status, 401);
  assert.equal((await call("/api/login", { method: "POST", data: { password: "nouveau-mdp-1" } })).status, 200);
});

test("admin menu: invalid data rejected or cleaned", async () => {
  const bad = await call("/api/state", { method: "PUT", auth: tok, data: { settings: { fee: -10, hours: "x" }, products: [{ id: "hack", cat: "toasts", name: "Hack", price: 1000, image: "https://evil.example/x.png", groups: [], recipe: [] }] } });
  assert.equal(bad.status, 200);
  const st = (await call("/api/state")).body.state;
  assert.equal(st.settings.fee, 0);
  assert.equal(st.products.length, 1); assert.equal(st.products[0].image, "");
});

// Backup and restore of the database (tools/backup.mjs, tools/restore.mjs) on the in-memory database.
import test from "node:test";
import assert from "node:assert/strict";

for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "VERCEL_ENV"]) delete process.env[k];
const { db, K, loadMenu } = await import("../api/_lib.js");
const { makeBackup } = await import("../tools/backup.mjs");
const { restoreBackup } = await import("../tools/restore.mjs");

test("backup holds the menu, every order and the uploaded photos; restore puts them back without overwriting", async () => {
  const r = await db();
  const st = (await loadMenu()).menu; // fresh V3 menu, as the admin saves it
  st.products[0].image = "/api/image?id=photo123";
  await r.set(K.state, st);
  await r.set(K.img("photo123"), { type: "image/webp", b64: "AAAA" });
  for (const [id, at] of [["PL-1041", 1], ["PL-1042", 2]]) { await r.set(K.order(id), { id, at, items: [{ n: "Coca-Cola Zero", q: 1, p: 2000 }] }); await r.zadd(K.orders, { score: at, member: id }); }
  await r.set(K.seq, 2);
  const b = await makeBackup(r, K);
  assert.equal(b.app, "plateli"); assert.equal(b.state.v, 3);
  assert.deepEqual(b.orders.map((o) => o.id), ["PL-1041", "PL-1042"]);
  assert.deepEqual(Object.keys(b.images), ["photo123"]);

  // disaster: menu replaced, one order and the photo lost; a newer order exists
  await r.set(K.state, { v: 3, products: [] });
  await r.del(K.order("PL-1042")); await r.del(K.img("photo123"));
  await r.set(K.order("PL-1041"), { id: "PL-1041", at: 1, items: [], status: 3 }); // changed since: must not be overwritten
  const done = await restoreBackup(r, K, JSON.parse(JSON.stringify(b)), { orders: true });
  assert.deepEqual(done, { menu: true, images: 1, orders: 1 });
  assert.equal((await r.get(K.state)).products[0].image, "/api/image?id=photo123");
  assert.deepEqual((await r.get(K.state + ":before-restore")).products, []);
  assert.equal((await r.get(K.order("PL-1041"))).status, 3);
  assert.ok(await r.get(K.order("PL-1042")));
  assert.ok(await r.get(K.img("photo123")));
  await assert.rejects(restoreBackup(r, K, { app: "x" }), /pas une sauvegarde/);
});

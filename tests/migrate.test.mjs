// The V1 menu saved in the database is migrated to V2 on first read, and kept as a backup.
import test from "node:test";
import assert from "node:assert/strict";

for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "VERCEL_ENV"]) delete process.env[k];
const { loadMenu, db, K } = await import("../api/_lib.js");

test("V1 state -> V2 menu, V1 kept under plateli:state:v1-backup, old orders untouched", async () => {
  const r = await db();
  const v1 = { ings: [{ id: "riz" }], dishes: [{ id: "d1", n: "Bowl poulet avocat" }], drinks: [], packs: [], theme: { preset: "lime", primary: "#0f5a32", accent: "#b9dd3f" }, settings: { fee: 3000, hours: "Midi et soir" } };
  await r.set(K.state, v1);
  const oldOrder = { id: "PL-1041", items: [{ k: "d", ref: "d1", n: "Bowl poulet avocat", q: 1, p: 18500 }], fee: 2000, status: 3 };
  await r.set(K.order("PL-1041"), oldOrder);
  const { menu, theme, rev } = await loadMenu();
  assert.equal(menu.v, 2); assert.equal(menu.settings.fee, 3000); assert.equal(theme.preset, "lime"); assert.ok(rev > 0);
  assert.deepEqual(await r.get(K.stateV1), v1);
  assert.equal((await r.get(K.state)).v, 2);
  assert.deepEqual(await r.get(K.order("PL-1041")), oldOrder);
  const again = await loadMenu();
  assert.equal(again.rev, rev); // migrated once only
});

// Migrations of the menu saved in the database: V1 -> V3 and V2 -> V3, each once, old record kept as a backup.
// tests/fixtures/v2-menu.json is the V2 menu exactly as V2 saved it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "VERCEL_ENV"]) delete process.env[k];
const { loadMenu, db, K, core: C } = await import("../api/_lib.js");
const V2 = () => JSON.parse(readFileSync(new URL("./fixtures/v2-menu.json", import.meta.url), "utf8"));

test("V2 menu as saved by V2 -> exactly the V3 menu", () => {
  const { menu, migrated, from } = C.migrateMenu(V2());
  assert.ok(migrated); assert.equal(from, 2); assert.equal(menu.v, 3);
  const def = C.normalizeMenu(C.defaultMenu());
  const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
  for (const k of ["categories", "ingredients", "groups", "products", "packs"]) assert.deepEqual(byId(menu[k]), byId(def[k]), k);
  assert.deepEqual(menu.settings, def.settings);
  assert.equal(C.migrateMenu(menu).migrated, false); // once only
});

test("V2 -> V3 keeps what the owner set up", () => {
  const v2 = V2();
  const P = (id) => v2.products.find((p) => p.id === id);
  P("golden-chicken-bowl").name = "Golden Chicken"; P("golden-chicken-bowl").image = "/api/image?id=abcdef12"; P("golden-chicken-bowl").order = 9;
  P("golden-chicken-bowl").recipe.find((l) => l.ing === "poulet-grille").qty = 150; // owner's grams, not changed by V3
  P("creamy-carbonara").recipe.find((l) => l.ing === "fromage-rape").qty = 25;   // V3 sets 60 g
  P("smoky-chicken-toast").recipe.find((l) => l.ing === "oeufs-brouilles").qty = 150; // 3 eggs -> 3 poached eggs
  P("pancake-paradise").active = false;
  P("tiramisu-dream").deleted = true;
  P("classic-caesar").groups = [];
  v2.products.push({ id: "mon-wrap", cat: "toasts", name: "Mon wrap", price: 9000, custom: true, groups: ["pain"], recipe: [{ ing: "poulet-grille", qty: 100, step: 50, extra: 3000 }, { ing: "oeufs", qty: 100 }] });
  v2.categories.find((c) => c.id === "slayta").desc = "Mon texte";
  v2.ingredients.find((x) => x.id === "laitue").extra = 700; // owner's own default
  const { menu: m } = C.migrateMenu(v2);
  const p = (id) => C.findProduct(m, id);
  assert.equal(p("golden-chicken-bowl").name, "Golden Chicken");
  assert.equal(p("golden-chicken-bowl").image, "/api/image?id=abcdef12");
  assert.equal(p("golden-chicken-bowl").order, 9);
  assert.equal(p("golden-chicken-bowl").price, 15700); // V2 -> V3 takes the current default prices (V4)
  assert.equal(p("golden-chicken-bowl").recipe.find((l) => l.ing === "poulet-grille").qty, 150);
  assert.equal(p("creamy-carbonara").recipe.find((l) => l.ing === "fromage-rape").qty, 60);
  assert.equal(p("smoky-chicken-toast").recipe.find((l) => l.ing === "oeufs-poches").qty, 3);
  assert.equal(p("pancake-paradise").active, false);
  assert.equal(p("tiramisu-dream").deleted, true);
  assert.deepEqual(p("classic-caesar").groups, []);
  assert.ok(p("ruby-fresh").deleted);
  // the owner's product: kept, every ingredient fixed, eggs now counted (100 g = 2 eggs)
  assert.deepEqual(p("mon-wrap").recipe, [{ ing: "poulet-grille", qty: 100 }, { ing: "oeufs", qty: 2 }]);
  assert.equal(C.hasSupplements(m, p("mon-wrap")), false);
  assert.equal(C.findCat(m, "slayta").desc, "Mon texte");
  assert.match(C.findCat(m, "bowlita").desc, /Sauce Chili/);
  assert.equal(C.findIng(m, "laitue").extra, 700);
  assert.equal(C.findIng(m, "sauce-maison").name, "Sauce fait maison");
});

test("database: V1 -> V3 with a V1 backup; V2 -> V3 with a V2 backup; orders untouched", async () => {
  const r = await db();
  const v1 = { ings: [{ id: "riz" }], dishes: [{ id: "d1", n: "Bowl poulet avocat" }], drinks: [], packs: [], theme: { preset: "lime", primary: "#0f5a32", accent: "#b9dd3f" }, settings: { fee: 3000, hours: "Midi et soir" } };
  await r.set(K.state, v1);
  const oldOrder = { id: "PL-1041", items: [{ k: "d", ref: "d1", n: "Bowl poulet avocat", q: 1, p: 18500 }], fee: 2000, status: 3 };
  await r.set(K.order("PL-1041"), oldOrder);
  const a = await loadMenu();
  assert.equal(a.menu.v, 3); assert.equal(a.menu.settings.fee, 3000); assert.equal(a.theme.preset, "lime"); assert.ok(a.rev > 0);
  assert.deepEqual(await r.get(K.stateV1), v1);
  assert.equal((await loadMenu()).rev, a.rev); // migrated once only

  const v2 = { ...V2(), theme: { preset: "lime" }, rev: 41 };
  await r.set(K.state, v2);
  const b = await loadMenu();
  assert.equal(b.menu.v, 3); assert.ok(b.rev > a.rev); assert.equal(b.theme.preset, "lime");
  assert.deepEqual(await r.get(K.stateV2), v2);
  assert.equal((await r.get(K.state)).v, 3);
  assert.deepEqual(await r.get(K.order("PL-1041")), oldOrder);
});

// Unit tests of the shared core: menu rules and price calculation.  Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../api/_core.js";

const menu = () => C.normalizeMenu(C.defaultMenu());

test("default menu: 6 categories in site order, every product is orderable", () => {
  const m = menu();
  assert.deepEqual(C.visibleCategories(m).map((c) => c.name), ["Bowlita", "Slayta", "Toasty Toast", "Pâtes & Pasta", "Sweet Moments", "Nos drinks"]);
  const count = (cat) => C.visibleProducts(m, cat).length;
  assert.deepEqual(["bowlita", "slayta", "toasts", "pates", "sweet", "drinks"].map(count), [6, 3, 4, 3, 4, 7]);
  for (const p of m.products) assert.ok(C.productState(m, p).available, p.id);
  assert.deepEqual(C.visibleProducts(m, "slayta").map((p) => p.name), ["The Classic Caesar", "Mediterranean Pasta Bowl", "Plateli Signature Salade"]);
  assert.equal(C.findProduct(m, "strawberry-vanilla").name, "Whey Strawberry Vanilla");
  assert.equal(C.findProduct(m, "oriental-green-bowl").tagline, "Fresh • Oriental • Protein");
});

test("bowls: rice choice (white / yellow) for the egg bowls and « riz au choix », other mandatory choices", () => {
  const m = menu();
  const miss = (pid) => C.evalItem(m, { pid }).missing;
  assert.deepEqual(miss("triple-egg-power-bowl"), ["Riz", "Cuisson"]);
  assert.deepEqual(miss("earthy-balance-bowl"), ["Riz", "Cuisson"]);
  assert.deepEqual(miss("beef-melt-bowl"), ["Riz", "Fromage", "Cuisson"]);
  assert.deepEqual(miss("oriental-green-bowl"), ["Maïs ou houmous", "Cuisson"]);
  assert.deepEqual(miss("golden-chicken-bowl"), ["Cuisson"]);
  const riz = C.groupsOf(m, C.findProduct(m, "triple-egg-power-bowl"))[0];
  assert.deepEqual(riz.choices.map((c) => [c.label, c.image]), [["Riz blanc parfumé", "img/i/riz-blanc.webp"], ["Riz jaune oriental", "img/i/riz-jaune.webp"]]);
  const s = C.priceItem(m, { pid: "triple-egg-power-bowl", opts: { riz: "jaune", cuisson: "huile" }, mods: { oeufs: 1 } });
  assert.equal(s.p, 14500 + 1200); // one more egg (50 g)
  assert.deepEqual(s.opts.map((o) => o.c), ["Riz jaune oriental", "Huile d'olive"]);
  // the chosen rice counts in the plate weight
  assert.equal(C.evalItem(m, { pid: "triple-egg-power-bowl", opts: { riz: "blanc", cuisson: "huile" } }).macros.grams, 595);
});

test("toasts require a bread and a cooking choice", () => {
  const m = menu();
  const e = C.evalItem(m, { pid: "smoky-chicken-toast" });
  assert.deepEqual(e.missing, ["Pain", "Cuisson"]);
  assert.throws(() => C.priceItem(m, { pid: "smoky-chicken-toast", opts: { pain: "tourte" } }), (err) => err.status === 400 && /Cuisson/.test(err.message));
  const s = C.priceItem(m, { pid: "smoky-chicken-toast", q: 2, opts: { pain: "tourte", cuisson: "beurre" } });
  assert.equal(s.p, 13500); assert.equal(s.q, 2);
  assert.deepEqual(s.opts.map((o) => o.c), ["Pain tourte", "Beurre"]);
});

test("Mushroom Velvet requires white or rosé sauce; unknown choices are refused", () => {
  const m = menu();
  assert.deepEqual(C.evalItem(m, { pid: "mushroom-velvet", opts: { cuisson: "huile" } }).missing, ["Sauce"]);
  assert.throws(() => C.priceItem(m, { pid: "mushroom-velvet", opts: { cuisson: "huile", "sauce-pates": "curry" } }), (e) => e.status === 409);
  assert.equal(C.priceItem(m, { pid: "mushroom-velvet", opts: { cuisson: "huile", "sauce-pates": "rosee" } }).p, 18500);
});

test("grams: extra steps add their price, removing never lowers it, max is enforced", () => {
  const m = menu();
  const base = C.priceItem(m, { pid: "golden-granola-bowl" });
  assert.equal(base.p, 10000);
  const more = C.priceItem(m, { pid: "golden-granola-bowl", mods: { granola: 1 } });
  assert.equal(more.p, 12000); // +20 g granola = +2 DT
  assert.deepEqual(more.mods[0], { id: "granola", n: "Granola", base: 40, add: 20, total: 60, price: 2000 });
  const removed = C.priceItem(m, { pid: "golden-granola-bowl", mods: { granola: 1, miel: -1 } });
  assert.equal(removed.p, 12000);
  assert.deepEqual(removed.removed, ["Miel"]);
  assert.equal(C.priceItem(m, { pid: "golden-granola-bowl", mods: { granola: 3 } }).p, 16000); // 40 + 60 = 100 g (max)
  assert.throws(() => C.priceItem(m, { pid: "golden-granola-bowl", mods: { granola: 4 } }), (e) => e.status === 409);
});

test("fixed ingredients cannot be removed and non-customisable products refuse changes", () => {
  const m = menu();
  assert.throws(() => C.priceItem(m, { pid: "italian-classic", opts: { cuisson: "huile" }, mods: { pates: -1 } }), /ne peut pas être retiré/);
  assert.throws(() => C.priceItem(m, { pid: "tiramisu-dream", mods: { tiramisu: 1 } }), /ne se personnalise pas/);
  assert.throws(() => C.priceItem(m, { pid: "coca-zero", q: 21 }), /Quantité/);
});

test("cascade: hidden category, hidden product, sold-out ingredient, deleted ingredient", () => {
  const m = menu();
  m.categories.find((c) => c.id === "sweet").active = false;
  assert.equal(C.productState(m, C.findProduct(m, "golden-granola-bowl")).visible, false);
  assert.throws(() => C.priceItem(m, { pid: "golden-granola-bowl" }), (e) => e.status === 409);
  m.categories.find((c) => c.id === "sweet").deleted = false;
  const m2 = menu();
  m2.ingredients.find((x) => x.id === "avocat").active = false;
  // removable ingredient sold out: the toast stays available, avocado is left out at no discount, extra avocado refused
  const e = C.evalItem(m2, { pid: "avocado-sunrise", opts: { pain: "cereales", cuisson: "huile" } });
  assert.ok(e.ok); assert.equal(e.unit, 11500); assert.ok(e.det.includes("Sans avocat (épuisé)"));
  assert.throws(() => C.priceItem(m2, { pid: "avocado-sunrise", opts: { pain: "cereales", cuisson: "huile" }, mods: { avocat: 1 } }), /épuisé/);
  // fixed ingredient sold out: product unavailable
  m2.ingredients.find((x) => x.id === "pates").active = false;
  assert.equal(C.productState(m2, C.findProduct(m2, "italian-classic")).available, false);
  // option whose ingredient is sold out cannot be chosen
  m2.ingredients.find((x) => x.id === "beurre").active = false;
  assert.throws(() => C.priceItem(m2, { pid: "classic-caesar", opts: { cuisson: "beurre" } }), /n'est plus disponible/);
  // deleted ingredient leaves the recipe
  m2.ingredients.find((x) => x.id === "miel").deleted = true;
  assert.ok(!C.recipeOf(m2, C.findProduct(m2, "golden-granola-bowl")).some((l) => l.id === "miel"));
});

test("product without price cannot be ordered; packs ask the options of each dish", () => {
  const m = menu();
  C.findProduct(m, "coca-zero").price = 0;
  assert.equal(C.productState(m, C.findProduct(m, "coca-zero")).available, false);
  m.packs = [{ id: "duo", name: "Duo", price: 25000, items: ["classic-caesar", "fresh-orange"], sleeve: "#c6d93a", active: true }];
  const mm = C.normalizeMenu(m);
  assert.deepEqual(C.evalItem(mm, { pack: "duo", items: [{}, {}] }).missing, ["The Classic Caesar · Cuisson"]);
  const s = C.priceItem(mm, { pack: "duo", q: 1, items: [{ opts: { cuisson: "huile" } }, { opts: {} }] });
  assert.equal(s.p, 25000); assert.equal(s.k, "k");
});

test("normalizeMenu cleans what the admin sends", () => {
  const m = C.normalizeMenu({ categories: [{ id: "x", name: "<b>X</b>", style: "evil", image: "javascript:alert(1)" }, { id: "x", name: "dup" }], products: [{ id: "BAD ID" }, { id: "p1", cat: "x", price: -5, recipe: [{ ing: "a", qty: 10 }, { ing: "a", qty: 20 }] }] });
  assert.equal(m.categories.length, 1);
  assert.equal(m.categories[0].style, "grid");
  assert.equal(m.categories[0].image, "");
  assert.equal(m.products.length, 1);
  assert.equal(m.products[0].price, 0);
  assert.equal(m.products[0].recipe.length, 1);
});

test("migration from the V1 menu keeps delivery settings", () => {
  const { menu: m, migrated } = C.migrateMenu({ ings: [], dishes: [{ id: "d1" }], settings: { fee: 2500, hours: "9h-22h" }, theme: { preset: "lime" } });
  assert.ok(migrated); assert.equal(m.settings.fee, 2500); assert.equal(m.settings.hours, "9h-22h"); assert.equal(m.v, 2);
  assert.equal(C.migrateMenu(m).migrated, false);
  // details of an old V1 order are still readable
  assert.deepEqual(C.itemDetails({ n: "Ma création", sel: { base: "toast", ing: { oeuf: 2, "s-ranch": 1 } } }), ["oeuf ×2, sauce ranch"]);
});

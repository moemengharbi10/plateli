// Unit tests of the shared core: menu rules and price calculation (V3 rules, V4 prices).  Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../api/_core.js";

const menu = () => C.normalizeMenu(C.defaultMenu());
const price = (m, item) => C.priceItem(m, item).p;
const refused = (m, item, re) => assert.throws(() => C.priceItem(m, item), (e) => e.status >= 400 && (!re || re.test(e.message)));
const BOWL_OPTS = {
  "oriental-green-bowl": { "mais-houmous": "mais", cuisson: "huile" }, "golden-chicken-bowl": { cuisson: "huile" },
  "triple-egg-power-bowl": { riz: "blanc", cuisson: "huile" }, "beef-melt-bowl": { riz: "jaune", fromage: "gruyere", cuisson: "beurre" },
  "earthy-balance-bowl": { riz: "blanc", cuisson: "huile" }, "creamy-steak-signature": { cuisson: "huile" },
  "classic-caesar": { cuisson: "huile" }, "mediterranean-pasta-bowl": {}, "plateli-signature-salade": { cuisson: "huile" },
  "smoky-chicken-toast": { pain: "cereales", cuisson: "huile" }, "beef-bacon-crush": { pain: "tourte", cuisson: "huile" },
  "avocado-sunrise": { pain: "cereales", cuisson: "huile" }, "ocean-fresh-toast": { pain: "cereales", cuisson: "huile" },
  "italian-classic": { cuisson: "huile" }, "creamy-carbonara": { cuisson: "huile" }, "mushroom-velvet": { "sauce-pates": "blanche", cuisson: "huile" },
};
const opts = (pid) => BOWL_OPTS[pid] || {};

test("prices of the whole menu (millimes): those of https://plateli.vercel.app on 30/12/2026 (V6.1)", () => {
  const m = menu();
  const want = {
    "oriental-green-bowl": 16000, "golden-chicken-bowl": 15700, "triple-egg-power-bowl": 15000, "beef-melt-bowl": 17500, "earthy-balance-bowl": 14500, "creamy-steak-signature": 23000,
    "classic-caesar": 13500, "mediterranean-pasta-bowl": 14700, "plateli-signature-salade": 15700,
    "smoky-chicken-toast": 16000, "beef-bacon-crush": 18000, "avocado-sunrise": 13000, "ocean-fresh-toast": 15000,
    "italian-classic": 14800, "creamy-carbonara": 11900, "mushroom-velvet": 16500,
    "tiramisu-dream": 10000, "fresh-glow-bowl": 13000, "golden-granola-bowl": 10000, "pancake-paradise": 14000,
    "power-shake": 14000, "strawberry-vanilla": 10000, "coca-zero": 2000, "sugar-free-delight": 1700, "fresh-orange": 4000, "orange-ginger": 5000,
  };
  for (const [pid, p] of Object.entries(want)) assert.equal(price(m, { pid, opts: opts(pid) }), p, pid);
  assert.deepEqual(C.visibleCategories(m).map((c) => c.name), ["Bowlita", "Slayta", "Toasty Toast", "Pâtes & Pasta", "Sweet Moments", "Nos drinks"]);
  assert.deepEqual(["bowlita", "slayta", "toasts", "pates", "sweet", "drinks"].map((c) => C.visibleProducts(m, c).length), [6, 3, 4, 3, 4, 6]);
});

test("the three examples of the specification", () => {
  const m = menu();
  assert.equal(price(m, { pid: "oriental-green-bowl", opts: opts("oriental-green-bowl"), mods: { "riz-jaune": 1, "poulet-grille": 1, avocat: 1 } }), 24000);
  assert.equal(price(m, { pid: "triple-egg-power-bowl", opts: opts("triple-egg-power-bowl"), mods: { oeufs: 2, "pommes-de-terre": 1 } }), 17600);
  assert.equal(price(m, { pid: "creamy-carbonara", opts: opts("creamy-carbonara"), mods: { "jambon-fume": 1, "fromage-rape": 2 } }), 17900);
});

test("supplements: exactly the authorised ingredients, quantity and price of each dish", () => {
  const m = menu();
  const SPEC = {
    "oriental-green-bowl": { "riz-jaune": [75, 2000], "poulet-grille": [60, 3500], avocat: [0.25, 2500] },
    "golden-chicken-bowl": { "riz-blanc": [75, 2000], "pommes-de-terre": [60, 1000], "poulet-grille": [60, 3500] },
    "triple-egg-power-bowl": { "pommes-de-terre": [60, 1000], oeufs: [1, 800] },
    "beef-melt-bowl": { "viande-hachee": [50, 5000] },
    "earthy-balance-bowl": { "pommes-de-terre": [60, 1000], oeufs: [1, 800] },
    "creamy-steak-signature": { puree: [75, 3000], "steak-creme": [50, 5000] },
    "classic-caesar": { laitue: [40, 500], "poulet-grille": [60, 3500] },
    "mediterranean-pasta-bowl": { oeufs: [1, 800], thon: [40, 1500] },
    "plateli-signature-salade": { laitue: [40, 500], "oeufs-poches": [1, 800], "poulet-grille": [60, 3500] },
    "beef-bacon-crush": { "beef-bacon": [25, 4500], "oeufs-brouilles": [1, 800], avocat: [0.25, 2500] },
    "smoky-chicken-toast": { "poulet-fume": [40, 3500], "oeufs-poches": [1, 800], avocat: [0.25, 2500] },
    "avocado-sunrise": { "oeufs-poches": [1, 800], avocat: [0.25, 2500] },
    "ocean-fresh-toast": { "oeufs-poches": [1, 800], thon: [40, 1500] },
    "italian-classic": { "viande-hachee": [50, 5000] },
    "creamy-carbonara": { "jambon-fume": [30, 1000], "fromage-rape": [30, 2500] },
    "mushroom-velvet": { "poulet-grille": [60, 3500] },
  };
  for (const p of m.products.filter((x) => !x.deleted)) {
    const lines = C.recipeOf(m, p);
    const sup = Object.fromEntries(lines.filter((l) => l.sup).map((l) => [l.id, [l.step, l.extra]]));
    assert.deepEqual(sup, SPEC[p.id] || {}, p.id);
    assert.equal(C.hasSupplements(m, p), !!SPEC[p.id], p.id);
    const base = price(m, { pid: p.id, opts: opts(p.id) });
    for (const l of lines) {
      if (l.sup) assert.equal(price(m, { pid: p.id, opts: opts(p.id), mods: { [l.id]: 1 } }), base + l.extra, `${p.id} + ${l.id}`);
      else refused(m, { pid: p.id, opts: opts(p.id), mods: { [l.id]: 1 } }); // fixed: no supplement
      refused(m, { pid: p.id, opts: opts(p.id), mods: { [l.id]: -1 } }); // nothing can be removed
    }
  }
  // the maximum number of supplements is enforced by the server
  assert.equal(price(m, { pid: "triple-egg-power-bowl", opts: opts("triple-egg-power-bowl"), mods: { oeufs: 3 } }), 15000 + 2400);
  refused(m, { pid: "triple-egg-power-bowl", opts: opts("triple-egg-power-bowl"), mods: { oeufs: 4 } }, /3 suppléments maximum/);
  refused(m, { pid: "triple-egg-power-bowl", opts: opts("triple-egg-power-bowl"), mods: { oeufs: 1.5 } }, /quantité invalide/);
  refused(m, { pid: "triple-egg-power-bowl", opts: opts("triple-egg-power-bowl"), mods: { inconnu: 1 } }, /inconnu/);
});

test("standard quantities: eggs one by one, avocado in portions, ham, carbonara cheese, poached eggs", () => {
  const m = menu();
  const std = (pid) => Object.fromEntries(C.recipeOf(m, C.findProduct(m, pid)).map((l) => [l.id, C.qtyTxt(l.unit, l.qty)]));
  assert.equal(std("triple-egg-power-bowl").oeufs, "3 œufs");
  assert.equal(std("earthy-balance-bowl").oeufs, "2 œufs");
  assert.equal(std("mediterranean-pasta-bowl").oeufs, "1 œuf");
  assert.equal(std("beef-bacon-crush")["oeufs-brouilles"], "1 œuf");
  for (const pid of ["oriental-green-bowl", "beef-bacon-crush", "smoky-chicken-toast", "avocado-sunrise"]) assert.equal(std(pid).avocat, "½ avocat", pid);
  assert.equal(std("creamy-carbonara")["fromage-rape"], "60 g");
  assert.equal(std("creamy-carbonara")["jambon-fume"], "60 g");
  assert.equal(std("mediterranean-pasta-bowl").thon, "80 g");
  assert.ok(std("avocado-sunrise")["jambon-fume"], "ham in the Avocado Sunrise");
  for (const pid of ["plateli-signature-salade", "smoky-chicken-toast", "avocado-sunrise", "ocean-fresh-toast"]) {
    assert.ok(std(pid)["oeufs-poches"], pid + " poached"); assert.equal(std(pid)["oeufs-brouilles"], undefined, pid);
  }
  assert.ok(std("beef-bacon-crush")["oeufs-brouilles"]); // its eggs are not changed
  assert.deepEqual(Object.keys(std("fresh-glow-bowl")), ["fruits-saison"]);
  assert.match(C.findProduct(m, "fresh-glow-bowl").desc, /fruits frais de saison/i);
  // the supplement is shown in the unit of the ingredient
  const s = C.priceItem(m, { pid: "smoky-chicken-toast", opts: opts("smoky-chicken-toast"), mods: { avocat: 2, "oeufs-poches": 1 } });
  assert.equal(s.p, 16000 + 5000 + 800);
  assert.deepEqual(s.mods.map((x) => x.txt), ["2 œufs + 1 œuf = 3 œufs", "½ avocat + ½ avocat = 1 avocat"]);
  assert.deepEqual(s.mods.map((x) => [x.cnt, x.price]), [[1, 800], [2, 5000]]);
});

test("sweets and drinks are fixed; Ruby Fresh can no longer be ordered", () => {
  const m = menu();
  for (const cat of ["sweet", "drinks"]) for (const p of C.visibleProducts(m, cat)) {
    assert.equal(C.hasSupplements(m, p), false, p.id);
    for (const l of C.recipeOf(m, p)) refused(m, { pid: p.id, mods: { [l.id]: 1 } }, /ne se personnalise pas/);
  }
  assert.ok(!C.visibleProducts(m, "drinks").some((p) => p.id === "ruby-fresh"));
  refused(m, { pid: "ruby-fresh" }, /n'est plus proposé/);
  assert.equal(C.itemDetails({ n: "Ruby Fresh ❤️", det: [] }).length, 0); // an old order line still reads
});

test("sauces: Chili for every bowl, Motard for Slayta, fait maison for the toasts, saved in the order", () => {
  const m = menu();
  const sauces = (pid) => C.evalItem(m, { pid, opts: opts(pid) }).sauces;
  for (const p of C.visibleProducts(m, "bowlita")) assert.deepEqual(sauces(p.id), ["Sauce Chili"], p.id);
  for (const p of C.visibleProducts(m, "slayta")) assert.deepEqual(sauces(p.id), ["Sauce Motard"], p.id);
  for (const p of C.visibleProducts(m, "toasts")) assert.deepEqual(sauces(p.id), ["Sauce fait maison"], p.id);
  for (const cat of ["pates", "sweet", "drinks"]) for (const p of C.visibleProducts(m, cat)) assert.deepEqual(sauces(p.id), [], p.id);
  assert.deepEqual(m.ingredients.filter((x) => x.sauce).map((x) => x.name).sort(), ["Sauce Chili", "Sauce Motard", "Sauce fait maison"]);
  // Caesar and Mediterranean keep their own dressing; Mushroom Velvet keeps its white or rosé choice
  assert.ok(C.recipeOf(m, C.findProduct(m, "classic-caesar")).some((l) => l.id === "sauce-cesar"));
  assert.ok(C.recipeOf(m, C.findProduct(m, "mediterranean-pasta-bowl")).some((l) => l.id === "vinaigrette"));
  assert.deepEqual(C.evalItem(m, { pid: "mushroom-velvet", opts: { cuisson: "huile" } }).missing, ["Sauce"]);
  const s = C.priceItem(m, { pid: "golden-chicken-bowl", opts: opts("golden-chicken-bowl") });
  assert.deepEqual(s.sauce, ["Sauce Chili"]); assert.equal(s.det[0], "Sauce : Sauce Chili");
});

test("mandatory choices still asked: rice, cheese, bread, cooking", () => {
  const m = menu();
  const miss = (pid) => C.evalItem(m, { pid }).missing;
  assert.deepEqual(miss("triple-egg-power-bowl"), ["Riz", "Cuisson"]);
  assert.deepEqual(miss("beef-melt-bowl"), ["Riz", "Fromage", "Cuisson"]);
  assert.deepEqual(miss("oriental-green-bowl"), ["Maïs ou houmous", "Cuisson"]);
  assert.deepEqual(miss("smoky-chicken-toast"), ["Pain", "Cuisson"]);
  refused(m, { pid: "smoky-chicken-toast", opts: { pain: "tourte" } }, /Cuisson/);
  refused(m, { pid: "mushroom-velvet", opts: { cuisson: "huile", "sauce-pates": "curry" } });
  const s = C.priceItem(m, { pid: "triple-egg-power-bowl", q: 2, opts: { riz: "jaune", cuisson: "beurre" } });
  assert.equal(s.p, 15000); assert.equal(s.q, 2);
  assert.deepEqual(s.opts.map((o) => o.c), ["Riz jaune oriental", "Beurre"]);
  refused(m, { pid: "coca-zero", q: 21 }, /Quantité/);
});

test("cascade: hidden category, sold-out ingredient, deleted ingredient, price 0, packs", () => {
  const m = menu();
  m.categories.find((c) => c.id === "sweet").active = false;
  assert.equal(C.productState(m, C.findProduct(m, "golden-granola-bowl")).visible, false);
  refused(m, { pid: "golden-granola-bowl" });
  const m2 = menu();
  m2.ingredients.find((x) => x.id === "avocat").active = false; // the recipe is fixed: the toast is unavailable
  assert.equal(C.productState(m2, C.findProduct(m2, "avocado-sunrise")).available, false);
  refused(m2, { pid: "avocado-sunrise", opts: opts("avocado-sunrise") }, /épuisé/);
  m2.ingredients.find((x) => x.id === "beurre").active = false;
  refused(m2, { pid: "classic-caesar", opts: { cuisson: "beurre" } }, /n'est plus disponible/);
  m2.ingredients.find((x) => x.id === "miel").deleted = true;
  assert.ok(!C.recipeOf(m2, C.findProduct(m2, "golden-granola-bowl")).some((l) => l.id === "miel"));
  C.findProduct(m2, "coca-zero").price = 0;
  assert.equal(C.productState(m2, C.findProduct(m2, "coca-zero")).available, false);
  const m3 = menu();
  m3.packs = [{ id: "duo", name: "Duo", price: 25000, items: ["classic-caesar", "fresh-orange"], sleeve: "#c6d93a", active: true }];
  const mm = C.normalizeMenu(m3);
  assert.deepEqual(C.evalItem(mm, { pack: "duo", items: [{}, {}] }).missing, ["The Classic Caesar · Cuisson"]);
  assert.equal(price(mm, { pack: "duo", items: [{ opts: { cuisson: "huile" } }, { opts: {} }] }), 25000);
});

test("a supplement set on one dish is not offered on another", () => {
  const m = menu();
  // poulet grillé has a supplement on the Caesar, not as a line of the Beef Melt
  refused(m, { pid: "beef-melt-bowl", opts: opts("beef-melt-bowl"), mods: { "poulet-grille": 1 } }, /inconnu/);
  // changing the ingredient's default price does not change dishes that set their own
  m.ingredients.find((x) => x.id === "poulet-grille").extra = 9999;
  assert.equal(price(m, { pid: "classic-caesar", opts: opts("classic-caesar"), mods: { "poulet-grille": 1 } }), 17000);
});

test("normalizeMenu cleans what the admin sends", () => {
  const m = C.normalizeMenu({
    categories: [{ id: "x", name: "<b>X</b>", style: "evil", image: "javascript:alert(1)" }, { id: "x", name: "dup" }],
    ingredients: [{ id: "a", name: "A", unit: { s: "pièce", g: 30 }, step: 0.333, max: 99 }],
    products: [{ id: "BAD ID" }, { id: "p1", cat: "x", price: -5, recipe: [{ ing: "a", qty: 1.257, sup: "yes", max: 50 }, { ing: "a", qty: 20 }] }],
  });
  assert.equal(m.categories.length, 1);
  assert.equal(m.categories[0].style, "grid");
  assert.equal(m.categories[0].image, "");
  assert.equal(m.products.length, 1);
  assert.equal(m.products[0].price, 0);
  assert.deepEqual(m.products[0].recipe, [{ ing: "a", qty: 1.26, max: C.MAX_SUP }]); // "yes" is not true: no supplement
  assert.deepEqual(m.ingredients[0].unit, { s: "pièce", p: "pièces", g: 30 });
  assert.equal(m.ingredients[0].step, 0.33); assert.equal(m.ingredients[0].max, C.MAX_SUP);
});

test("old orders still read: V1 selection and V2 snapshot", () => {
  assert.deepEqual(C.itemDetails({ n: "Ma création", sel: { base: "toast", ing: { oeuf: 2, "s-ranch": 1 } } }), ["oeuf ×2, sauce ranch"]);
  assert.deepEqual(C.itemDetails({ n: "Golden Granola Bowl", det: ["Granola : 40 g + 20 g (+2,000 DT)", "Sans miel"] }), ["Granola : 40 g + 20 g (+2,000 DT)", "Sans miel"]);
  assert.equal(C.orderSubtotal({ items: [{ p: 12000, q: 2 }, { p: 3000, q: 1 }] }), 27000);
});

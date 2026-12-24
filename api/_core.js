// PLATELI V2 · shared core: default menu, menu rules, price calculation and order snapshots.
// The API uses this file to price every order (the browser's prices are never trusted).
// index.html carries an exact copy between the CORE markers so the page shows the same
// prices before ordering: after editing this file run `npm run sync-core` (npm test checks it).
/* CORE:START */
const CORE_VERSION = 2;
const STATUSES = [
  { id: 0, n: "Reçue", long: "Commande reçue", d: "La cuisine a bien reçu ta commande." },
  { id: 1, n: "En préparation", long: "En préparation", d: "Ton plat est en train d'être préparé." },
  { id: 2, n: "En route", long: "En route", d: "Ton livreur est parti, il arrive." },
  { id: 3, n: "Livrée", long: "Livrée", d: "Bon appétit !" },
  { id: 4, n: "Annulée", long: "Commande annulée", d: "Cette commande a été annulée. Contacte-nous si tu as une question." },
];
const FALLBACK_IMG = "img/i/_fallback.webp";
const MAX_STEPS = 6; // extra portions allowed when an ingredient has no maximum
const SECTION_STYLES = [["bowlita", "Affiche Bowlita"], ["salad", "Affiche Slayta"], ["toast", "Affiche Toasty"], ["pasta", "Menu Pâtes"], ["sweet", "Affiche Sweet"], ["drinks", "Drinks"], ["grid", "Grille simple"]];

// ---------------------------------------------------------------- default menu
// Grams, extra prices and selling prices are starting values: the owner edits them in the admin.
// per = [protein g, kcal, carbs g, fat g] per 100 g (usual USDA / Ciqual figures, indicative).
const ING = (id, name, per, step, extraDT, image) => ({ id, name, image: image === undefined ? "img/i/" + id + ".webp" : image, per, step, extra: Math.round(extraDT * 1000), max: null, active: true, deleted: false });
const DEFAULT_INGREDIENTS = [
  ING("poulet-fume", "Poulet fumé", [20, 110, 2, 2.5], 40, 2.5),
  ING("beef-bacon", "Beef bacon", [27, 330, 1, 26], 25, 3),
  ING("oeufs-brouilles", "Œufs brouillés", [10, 149, 1.6, 11], 50, 1.5),
  ING("avocat", "Avocat", [2, 160, 8.5, 14.7], 35, 2.5),
  ING("roquette", "Roquette", [2.6, 25, 3.7, 0.7], 10, 1),
  ING("tomates-cerises", "Tomates cerises", [0.9, 18, 3.9, 0.2], 40, 1),
  ING("concombre", "Concombre", [0.7, 15, 3.6, 0.1], 40, 0.8),
  ING("champignons", "Champignons", [3.1, 26, 3.3, 0.8], 40, 1.5),
  ING("sauce-maison", "Sauce maison", [1.5, 180, 6, 17], 15, 0.8),
  ING("pain-cereales", "Pain céréales", [10, 260, 43, 4.2], 40, 1),
  ING("pain-tourte", "Pain tourte", [9, 255, 49, 1.8], 40, 1),
  ING("laitue", "Laitue", [1.2, 15, 2.9, 0.2], 40, 0.8),
  ING("croutons", "Croûtons", [11.9, 407, 74, 6.6], 15, 1),
  ING("poulet-grille", "Poulet grillé", [31, 165, 0, 3.6], 60, 3.5),
  ING("sauce-cesar", "Sauce César", [2.2, 540, 3.3, 58], 20, 1),
  ING("poivron", "Poivron", [1, 31, 6, 0.3], 30, 0.8),
  ING("oignon", "Oignon", [1.1, 40, 9.3, 0.1], 20, 0.5),
  ING("oeufs", "Œufs", [12.6, 155, 1.1, 10.6], 50, 1.2),
  ING("persil", "Persil", [3, 36, 6.3, 0.8], 5, 0.3),
  ING("coriandre", "Coriandre", [2.1, 23, 3.7, 0.5], 5, 0.3),
  ING("olives", "Olives", [0.8, 115, 6, 11], 20, 1),
  ING("thon", "Thon", [25.5, 116, 0, 0.8], 40, 2.5),
  ING("pates", "Pâtes", [5.8, 158, 30.9, 0.9], 75, 1.5),
  ING("vinaigrette", "Vinaigrette", [0.3, 300, 6, 30], 15, 0.5),
  ING("boulgour", "Boulgour", [3.1, 83, 18.6, 0.2], 60, 1),
  ING("carottes-rapees", "Carottes râpées", [0.9, 41, 9.6, 0.2], 30, 0.8),
  ING("chou-rouge", "Chou rouge", [1.4, 31, 7.4, 0.2], 30, 0.8),
  ING("mais", "Maïs", [3.3, 86, 19, 1.4], 30, 1),
  ING("viande-hachee", "Viande hachée", [25.9, 250, 0, 15.6], 50, 3.5),
  ING("sauce-tomate", "Sauce tomate fraîche", [1.5, 45, 7.5, 1.2], 50, 1),
  ING("sauce-blanche", "Sauce blanche", [3.8, 130, 9.4, 8.5], 50, 1.5),
  ING("sauce-rosee", "Sauce rosée", [2.8, 105, 8.5, 6], 50, 1.5, ""),
  ING("jambon-fume", "Jambon fumé", [18, 110, 2, 3.5], 30, 2.5),
  ING("fromage-rape", "Fromage râpé", [27, 380, 1.4, 29], 15, 1.5),
  ING("basilic", "Basilic frais", [3.2, 23, 2.7, 0.6], 3, 0.5),
  ING("poulet", "Poulet", [27, 160, 0, 5], 50, 3),
  ING("tiramisu", "Tiramisu", [4.4, 283, 28, 16], 50, 3),
  ING("pomme", "Pomme", [0.3, 52, 13.8, 0.2], 50, 1.5),
  ING("fraise", "Fraise", [0.7, 32, 7.7, 0.3], 50, 2),
  ING("kiwi", "Kiwi", [1.1, 61, 14.7, 0.5], 40, 1.5),
  ING("grenade", "Grenade", [1.7, 83, 18.7, 1.2], 30, 2),
  ING("mini-pancakes", "Mini pancakes", [6.4, 227, 28.3, 9.7], 40, 2),
  ING("banane", "Banane", [1.1, 89, 22.8, 0.3], 50, 1),
  ING("granola", "Granola", [10, 460, 64, 18], 20, 2),
  ING("yaourt", "Yaourt", [3.5, 61, 4.7, 3.3], 50, 1.5),
  ING("miel", "Miel", [0.3, 304, 82.4, 0], 10, 1),
  ING("fruits-secs", "Fruits secs", [2.5, 300, 70, 0.5], 20, 2.5),
  ING("vanille", "Vanille", [0.1, 288, 12.7, 0.1], 2, 0.5),
  ING("whey", "Whey protéine", [78, 380, 8, 6], 30, 4),
  ING("amandes", "Amandes", [21.2, 579, 21.6, 49.9], 10, 1.5),
  ING("sesame", "Sésame", [17.7, 573, 23.5, 49.7], 5, 0.5),
  ING("noisettes", "Noisettes", [15, 628, 16.7, 60.8], 10, 1.5),
  ING("pistaches", "Pistaches", [20.2, 560, 27.2, 45.3], 10, 2.5),
  ING("cajou", "Noix de cajou", [18.2, 553, 30.2, 43.9], 10, 2),
  ING("cacahuetes", "Cacahuètes", [25.8, 567, 16.1, 49.2], 10, 1, ""),
  ING("graines-courge", "Graines de courge", [30.2, 559, 10.7, 49.1], 10, 1.5),
  ING("oranges", "Oranges pressées", [0.7, 45, 10.4, 0.2], 50, 1),
  ING("gingembre", "Gingembre", [1.8, 80, 17.8, 0.8], 5, 0.5),
  // bowls
  ING("riz-blanc", "Riz blanc parfumé", [2.7, 130, 28, 0.3], 75, 1.5),
  ING("riz-jaune", "Riz jaune oriental", [2.7, 150, 29, 2.5], 75, 1.5),
  ING("peperoncino", "Peperoncino", [1.9, 40, 8.8, 0.4], 5, 0.3),
  ING("tomate", "Tomate", [0.9, 18, 3.9, 0.2], 40, 0.8),
  ING("houmous", "Houmous", [7.9, 166, 14.3, 9.6], 30, 1.5, ""),
  ING("pommes-de-terre", "Pommes de terre croustillantes", [2.6, 150, 23, 5], 60, 1.5),
  ING("epinards", "Épinards", [3, 35, 3.8, 1.5], 40, 1.2),
  ING("patate-douce", "Patate douce", [2, 90, 20.7, 0.2], 100, 2.5),
  ING("mozzarella", "Mozzarella", [22.2, 280, 2.2, 22.4], 20, 2, ""),
  ING("gruyere", "Gruyère", [29.8, 413, 0.4, 32.3], 20, 2.5, "img/i/fromage-rape.webp"),
  ING("carottes-vapeur", "Carottes vapeur", [0.8, 35, 8.2, 0.2], 40, 0.8),
  ING("lentilles", "Lentilles", [9, 116, 20, 0.4], 60, 1.5),
  ING("puree", "Purée de pommes de terre", [1.9, 113, 15.9, 4.2], 75, 2),
  ING("chou-fleur-pane", "Chou-fleur pané", [4, 180, 18, 10], 50, 2),
  ING("steak-creme", "Steak à la crème", [22, 230, 2, 15], 50, 5),
  ING("huile-olive", "Huile d'olive", [0, 884, 0, 100], 5, 0),
  ING("beurre", "Beurre", [0.9, 717, 0.1, 81], 5, 0),
];
const DEFAULT_GROUPS = [
  { id: "cuisson", name: "Cuisson", hint: "Ton plat cuisiné à l'huile d'olive ou au beurre.", required: true, active: true, deleted: false, choices: [
    { id: "huile", label: "Huile d'olive", ing: "huile-olive", qty: 0, price: 0, active: true },
    { id: "beurre", label: "Beurre", ing: "beurre", qty: 0, price: 0, active: true }] },
  { id: "pain", name: "Pain", hint: "Choisis ton pain.", required: true, active: true, deleted: false, choices: [
    { id: "cereales", label: "Pain céréales", ing: "pain-cereales", qty: 80, price: 0, active: true },
    { id: "tourte", label: "Pain tourte", ing: "pain-tourte", qty: 80, price: 0, active: true }] },
  { id: "sauce-pates", name: "Sauce", hint: "Sauce blanche ou sauce rosée.", required: true, active: true, deleted: false, choices: [
    { id: "blanche", label: "Sauce blanche", ing: "sauce-blanche", qty: 100, price: 0, active: true },
    { id: "rosee", label: "Sauce rosée", ing: "sauce-rosee", qty: 100, price: 0, active: true }] },
  { id: "riz", name: "Riz", hint: "Riz blanc parfumé ou riz jaune oriental.", required: true, active: true, deleted: false, choices: [
    { id: "blanc", label: "Riz blanc parfumé", ing: "riz-blanc", qty: 150, price: 0, active: true },
    { id: "jaune", label: "Riz jaune oriental", ing: "riz-jaune", qty: 150, price: 0, active: true }] },
  { id: "mais-houmous", name: "Maïs ou houmous", hint: "", required: true, active: true, deleted: false, choices: [
    { id: "mais", label: "Maïs", ing: "mais", qty: 40, price: 0, active: true },
    { id: "houmous", label: "Houmous", ing: "houmous", qty: 40, price: 0, active: true }] },
  { id: "fromage", name: "Fromage", hint: "Mozzarella ou gruyère.", required: true, active: true, deleted: false, choices: [
    { id: "mozzarella", label: "Mozzarella", ing: "mozzarella", qty: 30, price: 0, active: true },
    { id: "gruyere", label: "Gruyère", ing: "gruyere", qty: 30, price: 0, active: true }] },
];
const DEFAULT_CATEGORIES = [
  { id: "bowlita", name: "Bowlita", nav: "Bowlita", kind: "Bowls", anchor: "bowls", style: "bowlita", sub: "fait à ta façon", desc: "Nos bowls complets et généreux : riz, protéines et légumes. Choisis ton riz et ta cuisson, retire ou ajoute au gramme : le prix s'ajuste tout seul.", image: "img/p/oriental-green-bowl.webp", order: 1, active: true, deleted: false },
  { id: "slayta", name: "Slayta", nav: "Slayta", kind: "Salades", anchor: "salades", style: "salad", sub: "salades signature", desc: "Nos salades signature, fraîches et généreuses. Retire ce que tu n'aimes pas, double ce que tu adores : le prix s'ajuste au gramme près.", image: "img/p/plateli-signature-salade.webp", order: 2, active: true, deleted: false },
  { id: "toasts", name: "Toasty Toast", nav: "Toasty Toast", kind: "Toasts", anchor: "toasts", style: "toast", sub: "Signature toasts", desc: "Pain céréales ou pain tourte, grillé minute. Des toasts signature riches en protéines, du petit-déj jusqu'au soir.", image: "img/p/smoky-chicken-toast.webp", order: 3, active: true, deleted: false },
  { id: "pates", name: "Pâtes & Pasta", nav: "Pâtes", kind: "Pâtes", anchor: "pasta", style: "pasta", sub: "MENU", desc: "Notre collection de pâtes, cuisinées à l'huile d'olive ou au beurre, comme tu préfères.", image: "img/p/italian-classic.webp", order: 4, active: true, deleted: false },
  { id: "sweet", name: "Sweet Moments", nav: "Sweet Moments", kind: "Desserts", anchor: "sweet", style: "sweet", sub: "Desserts & bowls", desc: "Desserts et bowls fruités, pour finir sur une note douce… ou bien commencer la journée.", image: "img/p/golden-granola-bowl.webp", order: 5, active: true, deleted: false },
  { id: "drinks", name: "Nos drinks", nav: "Drinks", kind: "Drinks", anchor: "drinks", style: "drinks", sub: "Refresh & Energy", desc: "Shakes protéinés, jus pressés minute et boissons zéro sucre, pour accompagner ton plat ou ta séance.", image: "img/p/power-shake.webp", order: 6, active: true, deleted: false },
];
// recipe line: [ingredient, base grams, options] · options: fixed (cannot be removed), step, extra (millimes), max (grams)
const R = (rows) => rows.map(([ing, qty, o = {}]) => ({ ing, qty, ...o }));
const PROD = (o) => ({ image: "img/p/" + o.id + ".webp", photo: "", tagline: "", groups: [], custom: false, recipe: [], nut: null, active: true, deleted: false, ...o });
const DEFAULT_PRODUCTS = [
  PROD({ id: "oriental-green-bowl", cat: "bowlita", order: 1, name: "Oriental Green Bowl", tagline: "Fresh • Oriental • Protein", price: 17500, desc: "Riz jaune oriental, laitue, carotte, poulet grillé, maïs ou houmous, tomate, concombre, avocat et peperoncino.", groups: ["mais-houmous", "cuisson"], custom: true,
    recipe: R([["riz-jaune", 150, { fixed: true }], ["laitue", 40], ["carottes-rapees", 40], ["poulet-grille", 130], ["tomate", 60], ["concombre", 50], ["avocat", 50], ["peperoncino", 5]]) }),
  PROD({ id: "golden-chicken-bowl", cat: "bowlita", order: 2, name: "Golden Chicken Bowl", tagline: "Golden • Savory • Protein", price: 17500, desc: "Riz blanc parfumé, pommes de terre croustillantes, légumes sautés (oignons, champignons, épinards, tomates cerises), poulet grillé et peperoncino.", groups: ["cuisson"], custom: true,
    recipe: R([["riz-blanc", 150, { fixed: true }], ["pommes-de-terre", 120], ["oignon", 30], ["champignons", 40], ["epinards", 50], ["tomates-cerises", 50], ["poulet-grille", 140], ["peperoncino", 5]]) }),
  PROD({ id: "triple-egg-power-bowl", cat: "bowlita", order: 3, name: "Triple Egg Power Bowl", tagline: "Power • Energy • Protein", price: 14500, desc: "Riz au choix (blanc parfumé ou jaune oriental), pommes de terre croustillantes, légumes sautés (oignons, champignons, épinards, tomates cerises), trois œufs et peperoncino.", groups: ["riz", "cuisson"], custom: true,
    recipe: R([["pommes-de-terre", 120], ["oignon", 30], ["champignons", 40], ["epinards", 50], ["tomates-cerises", 50], ["oeufs", 150], ["peperoncino", 5]]) }),
  PROD({ id: "beef-melt-bowl", cat: "bowlita", order: 4, name: "Beef Melt Bowl", tagline: "Rich • Cheesy • Satisfying", price: 18500, desc: "Riz au choix, patate douce, viande hachée, mozzarella ou gruyère, salade d'oignons et poivrons, peperoncino.", groups: ["riz", "fromage", "cuisson"], custom: true,
    recipe: R([["patate-douce", 200], ["viande-hachee", 120], ["oignon", 30], ["poivron", 40], ["peperoncino", 5]]) }),
  PROD({ id: "earthy-balance-bowl", cat: "bowlita", order: 5, name: "Earthy Balance Bowl", tagline: "Balanced • Natural • Nourishing", price: 14000, desc: "Riz au choix, pommes de terre, œufs, carottes vapeur et lentilles.", groups: ["riz", "cuisson"], custom: true,
    recipe: R([["pommes-de-terre", 120], ["oeufs", 100], ["carottes-vapeur", 80], ["lentilles", 100]]) }),
  PROD({ id: "creamy-steak-signature", cat: "bowlita", order: 6, name: "Creamy Steak Signature", tagline: "Creamy • Gourmet • Comfort", price: 22500, desc: "Purée de pommes de terre, chou-fleur pané, steak à la crème.", groups: ["cuisson"], custom: true,
    recipe: R([["puree", 200], ["chou-fleur-pane", 120], ["steak-creme", 150]]) }),
  PROD({ id: "classic-caesar", cat: "slayta", order: 1, name: "The Classic Caesar", price: 16500, desc: "Laitue, croûtons, poulet grillé, sauce César, roquette, tomates cerises.", groups: ["cuisson"], custom: true,
    recipe: R([["laitue", 80], ["croutons", 25], ["poulet-grille", 120], ["sauce-cesar", 30], ["roquette", 15], ["tomates-cerises", 50]]) }),
  PROD({ id: "mediterranean-pasta-bowl", cat: "slayta", order: 2, name: "Mediterranean Pasta Bowl", price: 15500, desc: "Poivron, oignon, œufs, persil, coriandre, olives, thon, pâtes, vinaigrette.", custom: true,
    recipe: R([["poivron", 40], ["oignon", 20], ["oeufs", 50], ["persil", 5], ["coriandre", 5], ["olives", 25], ["thon", 80], ["pates", 150], ["vinaigrette", 20]]) }),
  PROD({ id: "plateli-signature-salade", cat: "slayta", order: 3, name: "Plateli Signature Salade", price: 18500, desc: "Laitue, boulgour, œufs brouillés, poulet grillé, carottes râpées, chou rouge, tomates cerises, maïs.", groups: ["cuisson"], custom: true,
    recipe: R([["laitue", 60], ["boulgour", 120], ["oeufs-brouilles", 100], ["poulet-grille", 120], ["carottes-rapees", 40], ["chou-rouge", 30], ["tomates-cerises", 50], ["mais", 40]]) }),
  PROD({ id: "smoky-chicken-toast", cat: "toasts", order: 1, name: "Smoky Chicken Toast", price: 13500, photo: "img/p/smoky-chicken-toast-photo.webp", desc: "Sauce maison, roquette, poulet fumé, œufs brouillés, avocat.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["sauce-maison", 20], ["roquette", 15], ["poulet-fume", 80], ["oeufs-brouilles", 100], ["avocat", 50]]) }),
  PROD({ id: "beef-bacon-crush", cat: "toasts", order: 2, name: "Beef Bacon Crush", price: 14500, photo: "img/p/beef-bacon-crush-photo.webp", desc: "Beef bacon, sauce maison, roquette, œufs brouillés, avocat.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["beef-bacon", 50], ["sauce-maison", 20], ["roquette", 15], ["oeufs-brouilles", 100], ["avocat", 50]]) }),
  PROD({ id: "avocado-sunrise", cat: "toasts", order: 3, name: "Avocado Sunrise", price: 11500, photo: "img/p/avocado-sunrise-photo.webp", desc: "Sauce maison, œufs brouillés, avocat, tomates cerises.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["sauce-maison", 20], ["oeufs-brouilles", 100], ["avocat", 70], ["tomates-cerises", 50]]) }),
  PROD({ id: "ocean-fresh-toast", cat: "toasts", order: 4, name: "Ocean Fresh Toast", price: 13000, photo: "img/p/ocean-fresh-toast-photo.webp", desc: "Sauce maison, œufs brouillés, thon, tomates cerises, concombre, champignons.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["sauce-maison", 20], ["oeufs-brouilles", 100], ["thon", 60], ["tomates-cerises", 40], ["concombre", 40], ["champignons", 40]]) }),
  PROD({ id: "italian-classic", cat: "pates", order: 1, name: "Italian Classic", price: 16500, desc: "La bolognaise : pâtes, viande hachée, sauce tomate fraîche.", groups: ["cuisson"], custom: true,
    recipe: R([["pates", 200, { fixed: true }], ["viande-hachee", 100], ["sauce-tomate", 100]]) }),
  PROD({ id: "creamy-carbonara", cat: "pates", order: 2, name: "Creamy Carbonara", price: 17500, desc: "Pâtes, sauce blanche, jambon fumé, fromage râpé.", groups: ["cuisson"], custom: true,
    recipe: R([["pates", 200, { fixed: true }], ["sauce-blanche", 100], ["jambon-fume", 60], ["fromage-rape", 20]]) }),
  PROD({ id: "mushroom-velvet", cat: "pates", order: 3, name: "Mushroom Velvet Pasta", price: 18500, desc: "Pâtes, sauce blanche ou rosée au choix, poulet, champignons, basilic frais.", groups: ["sauce-pates", "cuisson"], custom: true,
    recipe: R([["pates", 200, { fixed: true }], ["poulet", 100], ["champignons", 60], ["basilic", 3]]) }),
  PROD({ id: "tiramisu-dream", cat: "sweet", order: 1, name: "Tiramisu Dream", price: 9000, desc: "Tiramisu, saupoudré de cacao.", recipe: R([["tiramisu", 150, { fixed: true }]]) }),
  PROD({ id: "fresh-glow-bowl", cat: "sweet", order: 2, name: "Fresh Glow Bowl", price: 9500, desc: "Pomme, fraise, kiwi, grenade.", custom: true,
    recipe: R([["pomme", 60], ["fraise", 60], ["kiwi", 50], ["grenade", 40]]) }),
  PROD({ id: "pancake-paradise", cat: "sweet", order: 3, name: "Pancake Paradise", price: 11000, desc: "Mini pancakes, kiwi, fraise, banane.", custom: true,
    recipe: R([["mini-pancakes", 120], ["kiwi", 40], ["fraise", 50], ["banane", 50]]) }),
  PROD({ id: "golden-granola-bowl", cat: "sweet", order: 4, name: "Golden Granola Bowl", price: 10000, desc: "Granola, yaourt, miel, pomme, fraise, fruits secs.", custom: true,
    recipe: R([["granola", 40, { step: 20, extra: 2000, max: 100 }], ["yaourt", 100], ["miel", 15], ["pomme", 50], ["fraise", 50], ["fruits-secs", 20]]) }),
  PROD({ id: "strawberry-vanilla", cat: "drinks", order: 1, name: "Whey Strawberry Vanilla", price: 9500, desc: "Fraise, vanille et une dose de whey.", custom: true,
    recipe: R([["fraise", 80], ["vanille", 2], ["whey", 30, { max: 60 }]]) }),
  PROD({ id: "power-shake", cat: "drinks", order: 2, name: "Plateli Power Shake", price: 12500, desc: "Amandes, sésame, noisettes, pistaches, noix de cajou, cacahuètes, graines de courge décortiquées, 1 dose de whey, yaourt.", custom: true,
    recipe: R([["amandes", 10], ["sesame", 5], ["noisettes", 10], ["pistaches", 10], ["cajou", 10], ["cacahuetes", 10], ["graines-courge", 10], ["whey", 30, { max: 60 }], ["yaourt", 150]]) }),
  PROD({ id: "coca-zero", cat: "drinks", order: 3, name: "Coca-Cola Zero", price: 3000, desc: "Canette 33 cl, bien fraîche.", nut: [0, 1] }),
  PROD({ id: "sugar-free-delight", cat: "drinks", order: 4, name: "Sugar-Free Delight", price: 3000, desc: "Délice sans sucre, saveur menthe, servi bien frais." }),
  PROD({ id: "fresh-orange", cat: "drinks", order: 5, name: "Fresh Orange", price: 5500, desc: "Jus d'oranges pressées minute.", recipe: R([["oranges", 250, { fixed: true }]]) }),
  PROD({ id: "orange-ginger", cat: "drinks", order: 6, name: "Orange Ginger Boost", price: 6000, desc: "Jus d'oranges pressées et gingembre frais.", recipe: R([["oranges", 240, { fixed: true }], ["gingembre", 10, { fixed: true }]]) }),
  PROD({ id: "ruby-fresh", cat: "drinks", order: 7, name: "Ruby Fresh ❤️", price: 7000, desc: "Jus de grenade pressée.", recipe: R([["grenade", 250, { fixed: true }]]), nut: [0.4, 135] }),
];
const DEFAULT_SETTINGS = { fee: 2000, hours: "Tous les jours, 11:00 – 23:00" };
function defaultMenu() {
  return JSON.parse(JSON.stringify({ v: CORE_VERSION, categories: DEFAULT_CATEGORIES, ingredients: DEFAULT_INGREDIENTS, groups: DEFAULT_GROUPS, products: DEFAULT_PRODUCTS, packs: [], settings: DEFAULT_SETTINGS }));
}

// ---------------------------------------------------------------- errors + small helpers
function coreError(status, message) { const e = new Error(message); e.status = status; return e; }
const live = (x) => !!x && x.active !== false && !x.deleted;
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name), "fr");
const fmtDT = (m) => (Math.round(m) / 1000).toFixed(3).replace(".", ",") + " DT";
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const r1 = (v) => Math.round(v * 10) / 10;
const findIng = (m, id) => (m.ingredients || []).find((x) => x.id === id);
const findGroup = (m, id) => (m.groups || []).find((x) => x.id === id);
const findCat = (m, id) => (m.categories || []).find((x) => x.id === id);
const findProduct = (m, id) => (m.products || []).find((x) => x.id === id);
const imgOf = (x) => (x && x.image) || FALLBACK_IMG;

// ---------------------------------------------------------------- normalisation (also the server-side validation of what the admin saves)
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const IMG = /^(img\/[\w./-]{1,120}|\/api\/image\?id=[\w-]{6,40})$/;
const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const DATA_IMG = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const bool = (v, d) => (typeof v === "boolean" ? v : d);
function uniqueIds(list) { const seen = new Set(); return list.filter((x) => x && ID.test(x.id) && !seen.has(x.id) && seen.add(x.id)); }
function normalizeMenu(input, opts = {}) {
  // images: files of the site or pictures uploaded through /api/image (data: URLs only in the offline demo)
  const img = (v) => (typeof v === "string" && (IMG.test(v) || (opts.allowData && v.length < 600000 && DATA_IMG.test(v))) ? v : "");
  const m = input && typeof input === "object" ? input : {};
  const arr = (v) => (Array.isArray(v) ? v.slice(0, 400) : []);
  const out = { v: CORE_VERSION };
  out.categories = uniqueIds(arr(m.categories).map((c) => c && ({
    id: str(c.id, 48), name: str(c.name, 60) || "Catégorie", nav: str(c.nav, 30), kind: str(c.kind, 30), anchor: (ID.test(str(c.anchor, 48)) ? str(c.anchor, 48) : str(c.id, 48)),
    style: SECTION_STYLES.some(([s]) => s === c.style) ? c.style : "grid", sub: str(c.sub, 60), desc: str(c.desc, 400), image: img(c.image),
    order: int(c.order, -999, 9999, 0), active: bool(c.active, true), deleted: bool(c.deleted, false),
  })));
  out.ingredients = uniqueIds(arr(m.ingredients).map((x) => x && ({
    id: str(x.id, 48), name: str(x.name, 60) || "Ingrédient", image: img(x.image),
    per: Array.isArray(x.per) ? [0, 1, 2, 3].map((i) => num(x.per[i], 0, i === 1 ? 950 : 100, 0)) : [0, 0, 0, 0],
    step: int(x.step, 1, 1000, 10), extra: int(x.extra, 0, 100000, 0), max: x.max === null || x.max === "" || x.max === undefined ? null : int(x.max, 1, 5000, null),
    active: bool(x.active, true), deleted: bool(x.deleted, false),
  })));
  out.groups = uniqueIds(arr(m.groups).map((g) => g && ({
    id: str(g.id, 48), name: str(g.name, 40) || "Option", hint: str(g.hint, 120), required: bool(g.required, true), active: bool(g.active, true), deleted: bool(g.deleted, false),
    choices: uniqueIds(arr(g.choices).slice(0, 20).map((c) => c && ({ id: str(c.id, 48), label: str(c.label, 40) || "Choix", ing: ID.test(str(c.ing, 48)) ? str(c.ing, 48) : "", image: img(c.image), qty: int(c.qty, 0, 2000, 0), price: int(c.price, 0, 100000, 0), active: bool(c.active, true) }))),
  })));
  out.products = uniqueIds(arr(m.products).map((p) => p && ({
    id: str(p.id, 48), cat: str(p.cat, 48), name: str(p.name, 70) || "Produit", tagline: str(p.tagline, 80), desc: str(p.desc, 400), price: int(p.price, 0, 1000000, 0),
    image: img(p.image), photo: img(p.photo), order: int(p.order, -999, 9999, 0),
    groups: [...new Set(arr(p.groups).map((g) => str(g, 48)).filter((g) => ID.test(g)))].slice(0, 8),
    custom: bool(p.custom, false),
    recipe: (() => { const seen = new Set(); return arr(p.recipe).slice(0, 30).filter((l) => l && ID.test(str(l.ing, 48)) && !seen.has(l.ing) && seen.add(l.ing)).map((l) => {
      const o = { ing: str(l.ing, 48), qty: int(l.qty, 0, 5000, 0) };
      if (l.fixed) o.fixed = true;
      if (l.step !== undefined && l.step !== null && l.step !== "") o.step = int(l.step, 1, 1000, 10);
      if (l.extra !== undefined && l.extra !== null && l.extra !== "") o.extra = int(l.extra, 0, 100000, 0);
      if (l.max !== undefined && l.max !== null && l.max !== "") o.max = int(l.max, 1, 5000, 1);
      return o; }); })(),
    nut: Array.isArray(p.nut) && p.nut.length >= 2 ? [num(p.nut[0], 0, 500, 0), num(p.nut[1], 0, 5000, 0)] : null,
    active: bool(p.active, true), deleted: bool(p.deleted, false),
  })));
  out.packs = uniqueIds(arr(m.packs).map((k) => k && ({
    id: str(k.id, 48), name: str(k.name, 70) || "Pack", desc: str(k.desc, 400), price: int(k.price, 0, 2000000, 0),
    items: arr(k.items).map((x) => str(x, 48)).filter((x) => ID.test(x)).slice(0, 12), sleeve: /^#[0-9a-f]{6}$/i.test(k.sleeve) ? k.sleeve : "#c6d93a",
    order: int(k.order, -999, 9999, 0), active: bool(k.active, true), deleted: bool(k.deleted, false),
  })));
  const s = m.settings && typeof m.settings === "object" ? m.settings : {};
  out.settings = { fee: int(s.fee, 0, 50000, DEFAULT_SETTINGS.fee), hours: str(s.hours, 120) || DEFAULT_SETTINGS.hours };
  return out;
}
// V1/v8 saved state ({ings, dishes, drinks, packs, theme, settings}) -> V2 menu.
// The new menu replaces the old one; theme and delivery settings are kept. Old orders are
// separate records with their own snapshot, so they are not touched.
function migrateMenu(st, opts = {}) {
  if (st && st.v === CORE_VERSION && Array.isArray(st.products)) return { menu: normalizeMenu(st, opts), migrated: false };
  const m = defaultMenu();
  if (st && st.settings) { if (Number.isInteger(st.settings.fee)) m.settings.fee = st.settings.fee; if (st.settings.hours) m.settings.hours = String(st.settings.hours).slice(0, 120); }
  return { menu: normalizeMenu(m, opts), migrated: true };
}

// ---------------------------------------------------------------- visibility (cascade: category -> product -> ingredient / option)
function catLive(m, id) { return live(findCat(m, id)); }
function lineInfo(m, l) {
  const ing = findIng(m, l.ing);
  if (!ing || ing.deleted) return null; // a deleted ingredient leaves every recipe
  const step = l.step ?? ing.step ?? 10, extra = l.extra ?? ing.extra ?? 0, max = l.max ?? ing.max ?? null;
  const maxSteps = Math.max(0, Math.min(MAX_STEPS * 3, max ? Math.floor((max - l.qty) / step) : MAX_STEPS));
  return { ing, id: ing.id, name: ing.name, image: imgOf(ing), qty: l.qty, step, extra, max, maxSteps, fixed: !!l.fixed, out: ing.active === false, supplement: l.qty === 0 };
}
function recipeOf(m, p) { return (p.recipe || []).map((l) => lineInfo(m, l)).filter(Boolean); }
function choiceInfo(m, c) {
  const ing = c.ing ? findIng(m, c.ing) : null;
  const ok = c.active !== false && (!c.ing || live(ing));
  return { ...c, image: c.image || (ing && ing.image) || FALLBACK_IMG, ok, ingRef: ing && !ing.deleted ? ing : null };
}
function groupsOf(m, p) {
  return (p.groups || []).map((id) => findGroup(m, id)).filter(live).map((g) => ({ ...g, choices: (g.choices || []).map((c) => choiceInfo(m, c)) }));
}
function productState(m, p) {
  if (!p || !live(p)) return { visible: false, available: false, reason: "Ce produit n'est plus proposé." };
  if (!catLive(m, p.cat)) return { visible: false, available: false, reason: "Ce produit n'est plus proposé." };
  if (!(p.price > 0)) return { visible: true, available: false, reason: "Prix à définir." };
  const lines = recipeOf(m, p);
  const blocked = lines.find((l) => l.out && (l.fixed || !p.custom) && l.qty > 0);
  if (blocked) return { visible: true, available: false, reason: `${blocked.name} : épuisé pour le moment.` };
  for (const g of groupsOf(m, p)) if (g.required && !g.choices.some((c) => c.ok)) return { visible: true, available: false, reason: `${g.name} : aucun choix disponible.` };
  return { visible: true, available: true, reason: "" };
}
function visibleCategories(m) { return (m.categories || []).filter(live).sort(byOrder); }
function visibleProducts(m, catId) { return (m.products || []).filter((p) => p.cat === catId && productState(m, p).visible).sort(byOrder); }
function packState(m, k) {
  if (!k || !live(k)) return { visible: false, available: false, reason: "Ce pack n'est plus proposé." };
  const ps = (k.items || []).map((id) => findProduct(m, id));
  if (!ps.length || ps.some((p) => !productState(m, p).visible)) return { visible: false, available: false, reason: "Ce pack n'est plus proposé." };
  const off = ps.find((p) => !productState(m, p).available);
  if (off) return { visible: true, available: false, reason: `${off.name} : indisponible.` };
  if (!(k.price > 0)) return { visible: true, available: false, reason: "Prix à définir." };
  return { visible: true, available: true, reason: "" };
}

// ---------------------------------------------------------------- nutrition
function macrosOf(lines) {
  let p = 0, k = 0, c = 0, f = 0, g = 0;
  for (const { ing, grams } of lines) { if (!ing || !grams) continue; const per = ing.per || [0, 0, 0, 0]; p += per[0] * grams / 100; k += per[1] * grams / 100; c += per[2] * grams / 100; f += per[3] * grams / 100; g += grams; }
  return { prot: r1(p), kcal: Math.round(k), carbs: r1(c), fat: r1(f), grams: Math.round(g) };
}

// ---------------------------------------------------------------- evaluation of one cart line
// item: { pid, q, opts: { groupId: choiceId }, mods: { ingredientId: steps } }  (steps -1 = removed)
// Returns the price and everything to display; never throws. priceItem() throws when invalid.
function evalProduct(m, item) {
  const res = { kind: "p", ok: false, errors: [], missing: [], q: 1, unit: 0, base: 0, extras: 0, optPrice: 0, det: [], lines: [], groups: [], macros: null, name: "", product: null };
  const p = findProduct(m, item && item.pid);
  res.product = p || null;
  res.name = p ? p.name : "Produit retiré";
  const st = productState(m, p);
  if (!st.available) res.errors.push(st.reason || "Indisponible.");
  if (!p) return res;
  const q = item.q === undefined ? 1 : Number(item.q);
  if (!isInt(q, 1, 20)) res.errors.push("Quantité invalide (1 à 20)."); else res.q = q;
  res.base = p.price;
  // mandatory / optional choices
  const opts = item.opts && typeof item.opts === "object" ? item.opts : {};
  const groups = groupsOf(m, p); const macroLines = [];
  for (const k of Object.keys(opts)) if (!groups.some((g) => g.id === k)) res.errors.push("Option inconnue.");
  for (const g of groups) {
    const cid = opts[g.id];
    const c = cid ? g.choices.find((x) => x.id === cid) : null;
    if (cid && (!c || !c.ok)) res.errors.push(`${g.name} : « ${c ? c.label : cid} » n'est plus disponible.`);
    if (!c && g.required) res.missing.push(g.name);
    res.groups.push({ id: g.id, name: g.name, required: g.required, hint: g.hint, choices: g.choices, selected: c && c.ok ? c.id : null });
    if (c && c.ok) {
      res.optPrice += c.price || 0;
      res.det.push(`${g.name} : ${c.label}${c.price ? " (+" + fmtDT(c.price) + ")" : ""}`);
      if (c.ingRef && c.qty) macroLines.push({ ing: c.ingRef, grams: c.qty });
    }
  }
  // ingredients in grams
  const mods = item.mods && typeof item.mods === "object" ? item.mods : {};
  const lines = recipeOf(m, p);
  if (!p.custom && Object.values(mods).some((v) => v)) res.errors.push("Ce produit ne se personnalise pas.");
  for (const k of Object.keys(mods)) if (!lines.some((l) => l.id === k) && mods[k]) res.errors.push("Ingrédient inconnu dans la personnalisation.");
  for (const l of lines) {
    let s = p.custom ? Number(mods[l.id] || 0) : 0;
    if (!Number.isInteger(s) || s < -1 || s > l.maxSteps) { res.errors.push(`${l.name} : quantité invalide.`); s = 0; }
    if (s === -1 && (l.fixed || l.supplement)) { res.errors.push(`${l.name} ne peut pas être retiré.`); s = 0; }
    if (l.out && s > 0) { res.errors.push(`${l.name} : épuisé pour le moment.`); s = 0; }
    const removed = s === -1 || (l.out && !l.fixed && l.qty > 0);
    const add = s > 0 ? s * l.step : 0;
    const price = s > 0 ? s * l.extra : 0;
    const grams = removed ? 0 : l.qty + add;
    res.extras += price;
    res.lines.push({ ...l, steps: s, removed, auto: removed && s !== -1, add, grams, price });
    macroLines.push({ ing: l.ing, grams });
    if (removed && l.qty > 0) res.det.push(`Sans ${l.name.toLowerCase()}${s === -1 ? "" : " (épuisé)"}`);
    else if (add) res.det.push(`${l.name} : ${l.qty ? l.qty + " g + " + add + " g" : "+ " + add + " g"} (+${fmtDT(price)})`);
  }
  res.unit = res.base + res.extras + res.optPrice;
  res.macros = p.nut ? { prot: p.nut[0], kcal: p.nut[1], carbs: null, fat: null, grams: macrosOf(macroLines).grams } : (macroLines.some((x) => x.grams) ? macrosOf(macroLines) : null);
  res.ok = !res.errors.length && !res.missing.length;
  return res;
}
// pack: { pack, q, items: [ { opts } ] } -> one line per product of the pack
function evalPack(m, item) {
  const res = { kind: "k", ok: false, errors: [], missing: [], q: 1, unit: 0, base: 0, extras: 0, optPrice: 0, det: [], parts: [], name: "", pack: null };
  const k = (m.packs || []).find((x) => x.id === (item && item.pack));
  res.pack = k || null; res.name = k ? k.name : "Pack retiré";
  const st = packState(m, k);
  if (!st.available) res.errors.push(st.reason || "Indisponible.");
  if (!k) return res;
  const q = item.q === undefined ? 1 : Number(item.q);
  if (!isInt(q, 1, 20)) res.errors.push("Quantité invalide (1 à 20)."); else res.q = q;
  res.base = k.price;
  const its = Array.isArray(item.items) ? item.items : [];
  (k.items || []).forEach((pid, i) => {
    const part = evalProduct(m, { pid, q: 1, opts: (its[i] && its[i].opts) || {}, mods: {} });
    part.errors = part.errors.filter((e) => !/Quantité/.test(e));
    res.parts.push(part);
    part.errors.forEach((e) => res.errors.push(e));
    part.missing.forEach((g) => res.missing.push(`${part.name} · ${g}`));
    res.optPrice += part.optPrice;
    res.det.push(part.name + (part.det.length ? " — " + part.det.join(", ") : ""));
  });
  res.unit = res.base + res.optPrice;
  res.ok = !res.errors.length && !res.missing.length;
  return res;
}
function evalItem(m, item) { return item && item.pack ? evalPack(m, item) : evalProduct(m, item); }
// Server side: price a line or refuse it. Returns the snapshot stored in the order.
function priceItem(m, item) {
  const r = evalItem(m, item);
  if (r.errors.length) throw coreError(409, `« ${r.name} » : ${r.errors[0]}`);
  if (r.missing.length) throw coreError(400, `« ${r.name} » : choisis ${r.missing.join(", ")}.`);
  if (r.kind === "k") {
    return { k: "k", ref: r.pack.id, n: r.pack.name, q: r.q, p: r.unit, base: r.base, det: r.det, cz: { items: r.parts.map((x) => ({ pid: x.product.id, opts: Object.fromEntries(x.groups.filter((g) => g.selected).map((g) => [g.id, g.selected])) })) } };
  }
  const p = r.product, cat = findCat(m, p.cat);
  return {
    k: "p", ref: p.id, n: p.name, cat: cat ? cat.name : "", q: r.q, p: r.unit, base: r.base, extras: r.extras, optPrice: r.optPrice,
    opts: r.groups.filter((g) => g.selected).map((g) => { const c = g.choices.find((x) => x.id === g.selected); return { g: g.name, gid: g.id, c: c.label, cid: c.id, price: c.price || 0 }; }),
    mods: r.lines.filter((l) => l.add).map((l) => ({ id: l.id, n: l.name, base: l.qty, add: l.add, total: l.grams, price: l.price })),
    removed: r.lines.filter((l) => l.removed && l.qty > 0).map((l) => l.name),
    det: r.det,
    cz: { opts: Object.fromEntries(r.groups.filter((g) => g.selected).map((g) => [g.id, g.selected])), mods: Object.fromEntries(r.lines.filter((l) => l.steps).map((l) => [l.id, l.steps])) },
  };
}
// Text lines describing an order item (V2 snapshot, or an older v1 order)
function itemDetails(it) {
  if (Array.isArray(it.det)) return it.det;
  if (it.sel && it.sel.ing) return [Object.entries(it.sel.ing).filter(([, q]) => q).map(([id, q]) => id.replace(/^s-/, "sauce ").replace(/-/g, " ") + (q > 1 ? " ×" + q : "")).join(", ")].filter(Boolean);
  return [];
}
const orderSubtotal = (o) => (o.items || []).reduce((s, it) => s + (it.p || 0) * (it.q || 0), 0);
/* CORE:END */

export {
  CORE_VERSION, STATUSES, FALLBACK_IMG, MAX_STEPS, SECTION_STYLES, defaultMenu, normalizeMenu, migrateMenu, coreError, live, byOrder, fmtDT,
  findIng, findGroup, findCat, findProduct, imgOf, lineInfo, recipeOf, groupsOf, productState, packState, visibleCategories, visibleProducts,
  macrosOf, evalProduct, evalPack, evalItem, priceItem, itemDetails, orderSubtotal,
};

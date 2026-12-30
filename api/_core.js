// PLATELI V6 · shared core: default menu, menu rules, price calculation, order snapshots and forfaits (V6).
// The API uses this file to price every order (the browser's prices are never trusted).
// index.html carries an exact copy between the CORE markers so the page shows the same
// prices before ordering: after editing this file run `npm run sync-core` (npm test checks it).
/* CORE:START */
const CORE_VERSION = 3;
const STATUSES = [
  { id: 0, n: "Reçue", long: "Commande reçue", d: "La cuisine a bien reçu ta commande." },
  { id: 1, n: "En préparation", long: "En préparation", d: "Ta commande est en cours de préparation." },
  { id: 2, n: "En route", long: "En route", d: "Ta commande est en route." },
  { id: 3, n: "Livrée", long: "Livrée", d: "Ta commande a été livrée. Bon appétit !" },
  { id: 4, n: "Annulée", long: "Commande annulée", d: "Cette commande a été annulée. Contacte-nous si tu as une question." },
];
// V5: « Prête » is a step inside « En préparation » (status 1 + readyAt): the numbering of the statuses, and so every
// order saved before, does not change. The admin then confirms the rider's departure, which moves the order to « En route ».
const READY = { n: "Prête", long: "Commande prête", d: "Ta commande est prête : le livreur part dans un instant." };
const statusOf = (o) => (o && o.status === 1 && o.readyAt ? READY : STATUSES[(o && o.status) || 0] || STATUSES[0]);
// the only payment method from V5 on (older orders keep what they had, « Carte à la livraison » included)
const PAY_CASH = "Espèces à la livraison";
const FALLBACK_IMG = "img/i/_fallback.webp";
const MAX_SUP = 10;    // ceiling of supplements on one ingredient of one dish
const DEFAULT_SUP = 3; // supplements allowed when neither the recipe nor the ingredient sets a maximum
const SECTION_STYLES = [["bowlita", "Affiche Bowlita"], ["salad", "Affiche Slayta"], ["toast", "Affiche Toasty"], ["pasta", "Menu Pâtes"], ["sweet", "Affiche Sweet"], ["drinks", "Drinks"], ["grid", "Grille simple"]];

// ---------------------------------------------------------------- default menu
// Prices in millimes (15000 = 15,000 DT). Grams and nutrition values are starting values: the owner edits them in the admin.
// per = [protein g, kcal, carbs g, fat g] per 100 g (usual USDA / Ciqual figures, indicative).
// unit: ingredients counted by the piece instead of grams (s / p = singular / plural, g = grams of one piece, for nutrition).
// sauce: one of the accompanying sauces, shown with the dish, in the cart and in the order.
const UNIT = (s, p, g) => ({ s, p, g });
const EGG = UNIT("œuf", "œufs", 50);
const AVOCADO = UNIT("avocat", "avocats", 136);
const ING = (id, name, per, step, extraDT, image, more = {}) => ({ id, name, image: image === undefined ? "img/i/" + id + ".webp" : image, per, step, extra: Math.round(extraDT * 1000), max: null, unit: null, sauce: false, active: true, deleted: false, ...more });
const DEFAULT_INGREDIENTS = [
  ING("poulet-fume", "Poulet fumé", [20, 110, 2, 2.5], 40, 3.5),
  ING("beef-bacon", "Beef bacon", [27, 330, 1, 26], 25, 4.5),
  ING("oeufs-brouilles", "Œufs brouillés", [10, 149, 1.6, 11], 1, 0.8, undefined, { unit: EGG }),
  ING("oeufs-poches", "Œufs pochés", [12.5, 143, 0.7, 9.5], 1, 0.8, undefined, { unit: EGG }),
  ING("avocat", "Avocat", [2, 160, 8.5, 14.7], 0.25, 2.5, undefined, { unit: AVOCADO }),
  ING("roquette", "Roquette", [2.6, 25, 3.7, 0.7], 10, 1),
  ING("tomates-cerises", "Tomates cerises", [0.9, 18, 3.9, 0.2], 40, 1),
  ING("concombre", "Concombre", [0.7, 15, 3.6, 0.1], 40, 0.8),
  ING("champignons", "Champignons", [3.1, 26, 3.3, 0.8], 40, 1.5),
  ING("sauce-maison", "Sauce fait maison", [1.5, 180, 6, 17], 15, 0.8, undefined, { sauce: true }),
  ING("sauce-chili", "Sauce Chili", [1.9, 93, 19.2, 0.9], 20, 0, "", { sauce: true }),
  ING("sauce-motard", "Sauce Motard", [1.5, 180, 6, 17], 20, 0, "", { sauce: true }),
  ING("pain-cereales", "Pain céréales", [10, 260, 43, 4.2], 40, 1),
  ING("pain-tourte", "Pain tourte", [9, 255, 49, 1.8], 40, 1),
  ING("laitue", "Laitue", [1.2, 15, 2.9, 0.2], 40, 0.5),
  ING("croutons", "Croûtons", [11.9, 407, 74, 6.6], 15, 1),
  ING("poulet-grille", "Poulet grillé", [31, 165, 0, 3.6], 60, 3.5),
  ING("sauce-cesar", "Sauce César", [2.2, 540, 3.3, 58], 20, 1),
  ING("poivron", "Poivron", [1, 31, 6, 0.3], 30, 0.8),
  ING("oignon", "Oignon", [1.1, 40, 9.3, 0.1], 20, 0.5),
  ING("oeufs", "Œufs", [12.6, 155, 1.1, 10.6], 1, 0.8, undefined, { unit: EGG }),
  ING("persil", "Persil", [3, 36, 6.3, 0.8], 5, 0.3),
  ING("coriandre", "Coriandre", [2.1, 23, 3.7, 0.5], 5, 0.3),
  ING("olives", "Olives", [0.8, 115, 6, 11], 20, 1),
  ING("thon", "Thon", [25.5, 116, 0, 0.8], 40, 1.5),
  ING("pates", "Pâtes", [5.8, 158, 30.9, 0.9], 75, 1.5),
  ING("vinaigrette", "Vinaigrette", [0.3, 300, 6, 30], 15, 0.5),
  ING("boulgour", "Boulgour", [3.1, 83, 18.6, 0.2], 60, 1),
  ING("carottes-rapees", "Carottes râpées", [0.9, 41, 9.6, 0.2], 30, 0.8),
  ING("chou-rouge", "Chou rouge", [1.4, 31, 7.4, 0.2], 30, 0.8),
  ING("mais", "Maïs", [3.3, 86, 19, 1.4], 30, 1),
  ING("viande-hachee", "Viande hachée", [25.9, 250, 0, 15.6], 50, 5),
  ING("sauce-tomate", "Sauce tomate fraîche", [1.5, 45, 7.5, 1.2], 50, 1),
  ING("sauce-blanche", "Sauce blanche", [3.8, 130, 9.4, 8.5], 50, 1.5),
  ING("sauce-rosee", "Sauce rosée", [2.8, 105, 8.5, 6], 50, 1.5, ""),
  ING("jambon-fume", "Jambon fumé", [18, 110, 2, 3.5], 30, 1),
  ING("fromage-rape", "Fromage râpé", [27, 380, 1.4, 29], 30, 2.5),
  ING("basilic", "Basilic frais", [3.2, 23, 2.7, 0.6], 3, 0.5),
  ING("poulet", "Poulet", [27, 160, 0, 5], 50, 3),
  ING("tiramisu", "Tiramisu", [4.4, 283, 28, 16], 50, 3),
  ING("pomme", "Pomme", [0.3, 52, 13.8, 0.2], 50, 1.5),
  ING("fraise", "Fraise", [0.7, 32, 7.7, 0.3], 50, 2),
  ING("kiwi", "Kiwi", [1.1, 61, 14.7, 0.5], 40, 1.5),
  ING("grenade", "Grenade", [1.7, 83, 18.7, 1.2], 30, 2),
  ING("fruits-saison", "Fruits de saison", [0.8, 55, 13.5, 0.3], 50, 1.5),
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
  ING("riz-blanc", "Riz blanc parfumé", [2.7, 130, 28, 0.3], 75, 2),
  ING("riz-jaune", "Riz jaune oriental", [2.7, 150, 29, 2.5], 75, 2),
  ING("peperoncino", "Peperoncino", [1.9, 40, 8.8, 0.4], 5, 0.3),
  ING("tomate", "Tomate", [0.9, 18, 3.9, 0.2], 40, 0.8),
  ING("houmous", "Houmous", [7.9, 166, 14.3, 9.6], 30, 1.5, ""),
  ING("pommes-de-terre", "Pommes de terre croustillantes", [2.6, 150, 23, 5], 60, 1),
  ING("epinards", "Épinards", [3, 35, 3.8, 1.5], 40, 1.2),
  ING("patate-douce", "Patate douce", [2, 90, 20.7, 0.2], 100, 2.5),
  ING("mozzarella", "Mozzarella", [22.2, 280, 2.2, 22.4], 20, 2, ""),
  ING("gruyere", "Gruyère", [29.8, 413, 0.4, 32.3], 20, 2.5, "img/i/fromage-rape.webp"),
  ING("carottes-vapeur", "Carottes vapeur", [0.8, 35, 8.2, 0.2], 40, 0.8),
  ING("lentilles", "Lentilles", [9, 116, 20, 0.4], 60, 1.5),
  ING("puree", "Purée de pommes de terre", [1.9, 113, 15.9, 4.2], 75, 3),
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
  { id: "bowlita", name: "Bowlita", nav: "Bowlita", kind: "Bowls", anchor: "bowls", style: "bowlita", sub: "fait à ta façon", desc: "Nos bowls complets et généreux : riz, protéines et légumes, servis avec la Sauce Chili. Choisis ton riz et ta cuisson, ajoute des suppléments si tu as faim : le prix s'ajuste tout seul.", image: "img/p/oriental-green-bowl.webp", order: 1, active: true, deleted: false },
  { id: "slayta", name: "Slayta", nav: "Slayta", kind: "Salades", anchor: "salades", style: "salad", sub: "salades signature", desc: "Nos salades signature, fraîches et généreuses, servies avec la Sauce Motard. Ajoute des suppléments si tu veux : le prix s'ajuste tout seul.", image: "img/p/plateli-signature-salade.webp", order: 2, active: true, deleted: false },
  { id: "toasts", name: "Toasty Toast", nav: "Toasty Toast", kind: "Toasts", anchor: "toasts", style: "toast", sub: "Signature toasts", desc: "Pain céréales ou pain tourte, grillé minute, avec notre sauce fait maison. Des toasts signature riches en protéines, du petit-déj jusqu'au soir.", image: "img/p/smoky-chicken-toast.webp", order: 3, active: true, deleted: false },
  { id: "pates", name: "Pâtes & Pasta", nav: "Pâtes", kind: "Pâtes", anchor: "pasta", style: "pasta", sub: "MENU", desc: "Notre collection de pâtes, cuisinées à l'huile d'olive ou au beurre, comme tu préfères.", image: "img/p/italian-classic.webp", order: 4, active: true, deleted: false },
  { id: "sweet", name: "Sweet Moments", nav: "Sweet Moments", kind: "Desserts", anchor: "sweet", style: "sweet", sub: "Desserts & bowls", desc: "Desserts et bowls fruités, pour finir sur une note douce… ou bien commencer la journée.", image: "img/p/golden-granola-bowl.webp", order: 5, active: true, deleted: false },
  { id: "drinks", name: "Nos drinks", nav: "Drinks", kind: "Drinks", anchor: "drinks", style: "drinks", sub: "Refresh & Energy", desc: "Shakes protéinés, jus pressés minute et boissons zéro sucre, pour accompagner ton plat ou ta séance.", image: "img/p/power-shake.webp", order: 6, active: true, deleted: false },
];
// recipe line: [ingredient, standard quantity, options]. Every ingredient is FIXED (included, cannot be removed or changed)
// unless the line allows supplements: SUP(quantity added, price in DT, maximum number of supplements).
// Quantity in grams, or in the ingredient's unit: eggs one by one, avocado in fractions (0.5 = ½ avocat).
const R = (rows) => rows.map(([ing, qty, o = {}]) => ({ ing, qty, ...o }));
const SUP = (step, priceDT, max) => ({ sup: true, step, extra: Math.round(priceDT * 1000), ...(max ? { max } : {}) });
const PROD = (o) => ({ image: "img/p/" + o.id + ".webp", photo: "", tagline: "", groups: [], custom: false, recipe: [], nut: null, active: true, deleted: false, soldOut: false, blend: false, ...o });
const DEFAULT_PRODUCTS = [
  PROD({ id: "oriental-green-bowl", cat: "bowlita", order: 1, name: "Oriental Green Bowl", tagline: "Fresh • Oriental • Protein", price: 16000, desc: "Riz jaune oriental, laitue, carotte, poulet grillé, maïs ou houmous, tomate, concombre, ½ avocat et peperoncino. Servi avec la Sauce Chili.", groups: ["mais-houmous", "cuisson"], custom: true,
    recipe: R([["riz-jaune", 150, SUP(75, 2)], ["laitue", 40], ["carottes-rapees", 40], ["poulet-grille", 130, SUP(60, 3.5)], ["tomate", 60], ["concombre", 50], ["avocat", 0.5, SUP(0.25, 2.5)], ["peperoncino", 5], ["sauce-chili", 20]]) }),
  PROD({ id: "golden-chicken-bowl", cat: "bowlita", order: 2, name: "Golden Chicken Bowl", tagline: "Golden • Savory • Protein", price: 15700, desc: "Riz blanc parfumé, pommes de terre croustillantes, légumes sautés (oignons, champignons, épinards, tomates cerises), poulet grillé et peperoncino. Servi avec la Sauce Chili.", groups: ["cuisson"], custom: true,
    recipe: R([["riz-blanc", 150, SUP(75, 2)], ["pommes-de-terre", 120, SUP(60, 1)], ["oignon", 30], ["champignons", 40], ["epinards", 50], ["tomates-cerises", 50], ["poulet-grille", 140, SUP(60, 3.5)], ["peperoncino", 5], ["sauce-chili", 20]]) }),
  PROD({ id: "triple-egg-power-bowl", cat: "bowlita", order: 3, name: "Triple Egg Power Bowl", tagline: "Power • Energy • Protein", price: 15000, desc: "Riz au choix (blanc parfumé ou jaune oriental), pommes de terre croustillantes, légumes sautés (oignons, champignons, épinards, tomates cerises), trois œufs et peperoncino. Servi avec la Sauce Chili.", groups: ["riz", "cuisson"], custom: true,
    recipe: R([["pommes-de-terre", 120, SUP(60, 1)], ["oignon", 30], ["champignons", 40], ["epinards", 50], ["tomates-cerises", 50], ["oeufs", 3, SUP(1, 0.8)], ["peperoncino", 5], ["sauce-chili", 20]]) }),
  PROD({ id: "beef-melt-bowl", cat: "bowlita", order: 4, name: "Beef Melt Bowl", tagline: "Rich • Cheesy • Satisfying", price: 17500, desc: "Riz au choix, patate douce, viande hachée, mozzarella ou gruyère, salade d'oignons et poivrons, peperoncino. Servi avec la Sauce Chili.", groups: ["riz", "fromage", "cuisson"], custom: true,
    recipe: R([["patate-douce", 200], ["viande-hachee", 120, SUP(50, 5)], ["oignon", 30], ["poivron", 40], ["peperoncino", 5], ["sauce-chili", 20]]) }),
  PROD({ id: "earthy-balance-bowl", cat: "bowlita", order: 5, name: "Earthy Balance Bowl", tagline: "Balanced • Natural • Nourishing", price: 14500, desc: "Riz au choix, pommes de terre, deux œufs, carottes vapeur et lentilles. Servi avec la Sauce Chili.", groups: ["riz", "cuisson"], custom: true,
    recipe: R([["pommes-de-terre", 120, SUP(60, 1)], ["oeufs", 2, SUP(1, 0.8)], ["carottes-vapeur", 80], ["lentilles", 100], ["sauce-chili", 20]]) }),
  PROD({ id: "creamy-steak-signature", cat: "bowlita", order: 6, name: "Creamy Steak Signature", tagline: "Creamy • Gourmet • Comfort", price: 23000, desc: "Purée de pommes de terre, chou-fleur pané, steak à la crème. Servi avec la Sauce Chili.", groups: ["cuisson"], custom: true,
    recipe: R([["puree", 200, SUP(75, 3)], ["chou-fleur-pane", 120], ["steak-creme", 150, SUP(50, 5)], ["sauce-chili", 20]]) }),
  PROD({ id: "classic-caesar", cat: "slayta", order: 1, name: "The Classic Caesar", price: 13500, desc: "Laitue, croûtons, poulet grillé, sauce César, roquette, tomates cerises. Servie avec la Sauce Motard.", groups: ["cuisson"], custom: true,
    recipe: R([["laitue", 80, SUP(40, 0.5)], ["croutons", 25], ["poulet-grille", 120, SUP(60, 3.5)], ["sauce-cesar", 30], ["roquette", 15], ["tomates-cerises", 50], ["sauce-motard", 20]]) }),
  PROD({ id: "mediterranean-pasta-bowl", cat: "slayta", order: 2, name: "Mediterranean Pasta Bowl", price: 14700, desc: "Poivron, oignon, un œuf, persil, coriandre, olives, thon, pâtes, vinaigrette. Servi avec la Sauce Motard.", custom: true,
    recipe: R([["poivron", 40], ["oignon", 20], ["oeufs", 1, SUP(1, 0.8)], ["persil", 5], ["coriandre", 5], ["olives", 25], ["thon", 80, SUP(40, 1.5)], ["pates", 150], ["vinaigrette", 20], ["sauce-motard", 20]]) }),
  PROD({ id: "plateli-signature-salade", cat: "slayta", order: 3, name: "Plateli Signature Salade", price: 15700, desc: "Laitue, boulgour, œufs pochés, poulet grillé, carottes râpées, chou rouge, tomates cerises, maïs. Servie avec la Sauce Motard.", groups: ["cuisson"], custom: true,
    recipe: R([["laitue", 60, SUP(40, 0.5)], ["boulgour", 120], ["oeufs-poches", 2, SUP(1, 0.8)], ["poulet-grille", 120, SUP(60, 3.5)], ["carottes-rapees", 40], ["chou-rouge", 30], ["tomates-cerises", 50], ["mais", 40], ["sauce-motard", 20]]) }),
  PROD({ id: "smoky-chicken-toast", cat: "toasts", order: 1, name: "Smoky Chicken Toast", price: 16000, photo: "img/p/smoky-chicken-toast-photo.webp", desc: "Sauce fait maison, roquette, poulet fumé, œufs pochés, ½ avocat.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["sauce-maison", 20], ["roquette", 15], ["poulet-fume", 80, SUP(40, 3.5)], ["oeufs-poches", 2, SUP(1, 0.8)], ["avocat", 0.5, SUP(0.25, 2.5)]]) }),
  PROD({ id: "beef-bacon-crush", cat: "toasts", order: 2, name: "Beef Bacon Crush", price: 18000, photo: "img/p/beef-bacon-crush-photo.webp", desc: "Beef bacon, sauce fait maison, roquette, un œuf brouillé, ½ avocat.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["beef-bacon", 50, SUP(25, 4.5)], ["sauce-maison", 20], ["roquette", 15], ["oeufs-brouilles", 1, SUP(1, 0.8)], ["avocat", 0.5, SUP(0.25, 2.5)]]) }),
  PROD({ id: "avocado-sunrise", cat: "toasts", order: 3, name: "Avocado Sunrise", price: 13000, photo: "img/p/avocado-sunrise-photo.webp", desc: "Sauce fait maison, œufs pochés, ½ avocat, jambon, tomates cerises.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["sauce-maison", 20], ["oeufs-poches", 2, SUP(1, 0.8)], ["avocat", 0.5, SUP(0.25, 2.5)], ["jambon-fume", 50], ["tomates-cerises", 50]]) }),
  PROD({ id: "ocean-fresh-toast", cat: "toasts", order: 4, name: "Ocean Fresh Toast", price: 15000, photo: "img/p/ocean-fresh-toast-photo.webp", desc: "Sauce fait maison, œufs pochés, thon, tomates cerises, concombre, champignons.", groups: ["pain", "cuisson"], custom: true,
    recipe: R([["sauce-maison", 20], ["oeufs-poches", 2, SUP(1, 0.8)], ["thon", 60, SUP(40, 1.5)], ["tomates-cerises", 40], ["concombre", 40], ["champignons", 40]]) }),
  PROD({ id: "italian-classic", cat: "pates", order: 1, name: "Italian Classic", price: 14800, desc: "La bolognaise : pâtes, viande hachée, sauce tomate fraîche.", groups: ["cuisson"], custom: true,
    recipe: R([["pates", 200], ["viande-hachee", 100, SUP(50, 5)], ["sauce-tomate", 100]]) }),
  PROD({ id: "creamy-carbonara", cat: "pates", order: 2, name: "Creamy Carbonara", price: 11900, desc: "Pâtes, sauce blanche, jambon fumé, fromage râpé.", groups: ["cuisson"], custom: true,
    recipe: R([["pates", 200], ["sauce-blanche", 100], ["jambon-fume", 60, SUP(30, 1)], ["fromage-rape", 60, SUP(30, 2.5)]]) }),
  PROD({ id: "mushroom-velvet", cat: "pates", order: 3, name: "Mushroom Velvet Pasta", price: 16500, desc: "Pâtes, sauce blanche ou rosée au choix, poulet grillé, champignons, basilic frais.", groups: ["sauce-pates", "cuisson"], custom: true,
    recipe: R([["pates", 200], ["poulet-grille", 100, SUP(60, 3.5)], ["champignons", 60], ["basilic", 3]]) }),
  PROD({ id: "tiramisu-dream", cat: "sweet", order: 1, name: "Tiramisu Dream", price: 10000, image: "img/p/tiramisu-dream-v4.webp", blend: true, desc: "Tiramisu, saupoudré de cacao.", recipe: R([["tiramisu", 150]]) }),
  PROD({ id: "fresh-glow-bowl", cat: "sweet", order: 2, name: "Fresh Glow Bowl", price: 13000, image: "img/p/fresh-glow-bowl-v4.webp", blend: true, desc: "Bowl de fruits frais de saison.", recipe: R([["fruits-saison", 210]]) }),
  PROD({ id: "pancake-paradise", cat: "sweet", order: 3, name: "Pancake Paradise", price: 14000, desc: "Mini pancakes, kiwi, fraise, banane.",
    recipe: R([["mini-pancakes", 120], ["kiwi", 40], ["fraise", 50], ["banane", 50]]) }),
  PROD({ id: "golden-granola-bowl", cat: "sweet", order: 4, name: "Golden Granola Bowl", price: 10000, desc: "Granola, yaourt, miel, pomme, fraise, fruits secs.",
    recipe: R([["granola", 40], ["yaourt", 100], ["miel", 15], ["pomme", 50], ["fraise", 50], ["fruits-secs", 20]]) }),
  PROD({ id: "strawberry-vanilla", cat: "drinks", order: 1, name: "Whey Strawberry Vanilla", price: 10000, desc: "Fraise, vanille et une dose de whey.",
    recipe: R([["fraise", 80], ["vanille", 2], ["whey", 30]]) }),
  PROD({ id: "power-shake", cat: "drinks", order: 2, name: "Plateli Power Shake", price: 14000, desc: "Amandes, sésame, noisettes, pistaches, noix de cajou, cacahuètes, graines de courge décortiquées, 1 dose de whey, yaourt.",
    recipe: R([["amandes", 10], ["sesame", 5], ["noisettes", 10], ["pistaches", 10], ["cajou", 10], ["cacahuetes", 10], ["graines-courge", 10], ["whey", 30], ["yaourt", 150]]) }),
  PROD({ id: "coca-zero", cat: "drinks", order: 3, name: "Coca-Cola Zero", price: 2000, desc: "Canette 33 cl, bien fraîche.", nut: [0, 1] }),
  PROD({ id: "sugar-free-delight", cat: "drinks", order: 4, name: "Sugar-Free Delight", price: 1700, desc: "Délice sans sucre, saveur menthe, servi bien frais." }),
  PROD({ id: "fresh-orange", cat: "drinks", order: 5, name: "Fresh Orange", price: 4000, desc: "Jus d'oranges pressées minute.", recipe: R([["oranges", 250]]) }),
  PROD({ id: "orange-ginger", cat: "drinks", order: 6, name: "Orange Ginger Boost", price: 5000, desc: "Jus d'oranges pressées et gingembre frais.", recipe: R([["oranges", 240], ["gingembre", 10]]) }),
  // removed from the menu in V3: kept (deleted) so that it cannot be ordered and old orders still read well
  PROD({ id: "ruby-fresh", cat: "drinks", order: 7, name: "Ruby Fresh ❤️", price: 7000, desc: "Jus de grenade pressée.", recipe: R([["grenade", 250]]), nut: [0.4, 135], active: false, deleted: true }),
];
// delivery areas (V5). eta: [min, max] minutes, an optional estimate set by the owner for the zone, used only when the
// route service (Google Maps) is not configured or does not answer. New areas are added from the admin (Paramètres).
const ZONE = (id, name) => ({ id, name, active: true, eta: null });
const DEFAULT_ZONES = [
  ZONE("aouina", "Aouina"), ZONE("le-kram", "Le Kram"), ZONE("hay-el-wahat", "Hay El Wahat"), ZONE("ain-zaghouan", "Ain Zaghouan"),
  ZONE("jardins-de-carthage", "Jardins de Carthage / Grand Jardin Carthage"), ZONE("la-marsa", "La Marsa"), ZONE("bhar-lazrag", "Bhar Lazrag"), ZONE("gammarth", "Gammarth"),
];
const DEFAULT_SETTINGS = { fee: 2000, hours: "Tous les jours, 09:00 – 00:00", open: "09:00", close: "00:00", days: "Ouvert tous les jours", zones: DEFAULT_ZONES, forfaits: true, forfaitsOff: [] };
const hoursText = (s) => `${s.days === "Ouvert tous les jours" ? "Tous les jours" : s.days}, ${s.open} – ${s.close}`;
// ---------------------------------------------------------------- one-time updates of a saved menu
// Each update runs once on the menu kept in the database; its id is then remembered in menu.patches, so it is
// never applied twice (a price rise included). A new menu (defaults above) already has them all.
const PATCHES = [
  { id: "2026-12-v4", note: "+1,000 DT sur Bowlita, Slayta et Toasty Toast · nouvelles photos Fresh Glow Bowl et Tiramisu Dream", run(m) {
    for (const p of m.products || []) if (["bowlita", "slayta", "toasts"].includes(p.cat) && !p.deleted && p.price > 0) p.price += 1000;
    v4Photos(m);
  } },
  // V5: a price SET (not added), so running it on a menu where the price is already right changes nothing
  { id: "2026-12-v5", note: "Beef Melt Bowl à 17,000 DT · horaires 09:00 – 00:00 tous les jours · 8 zones de livraison", run(m) {
    const p = (m.products || []).find((x) => x.id === "beef-melt-bowl" && !x.deleted);
    if (p) p.price = 17000;
    v5Settings(m);
  } },
];
// V6.1: the prices of a new menu are those of the site on 30/12/2026 (set from the admin, no update of the saved menu)
function v5Settings(m) {
  const s = (m.settings = { ...(m.settings || {}) });
  Object.assign(s, { open: "09:00", close: "00:00", days: "Ouvert tous les jours" });
  s.hours = hoursText(s);
  if (!Array.isArray(s.zones) || !s.zones.length) s.zones = JSON.parse(JSON.stringify(DEFAULT_ZONES));
}
function v4Photos(m) {
  const img = { "fresh-glow-bowl": "img/p/fresh-glow-bowl-v4.webp", "tiramisu-dream": "img/p/tiramisu-dream-v4.webp" };
  for (const p of m.products || []) if (img[p.id]) { p.image = img[p.id]; p.blend = true; }
  return m;
}
const PATCH_IDS = PATCHES.map((x) => x.id);
function applyPatches(m) {
  const done = new Set(m.patches || []), ran = [];
  for (const x of PATCHES) if (!done.has(x.id)) { x.run(m); done.add(x.id); ran.push(x.id); }
  m.patches = [...done];
  return ran;
}
function defaultMenu() {
  return JSON.parse(JSON.stringify({ v: CORE_VERSION, categories: DEFAULT_CATEGORIES, ingredients: DEFAULT_INGREDIENTS, groups: DEFAULT_GROUPS, products: DEFAULT_PRODUCTS, packs: [], settings: DEFAULT_SETTINGS, patches: PATCH_IDS }));
}

// ---------------------------------------------------------------- errors + small helpers
function coreError(status, message) { const e = new Error(message); e.status = status; return e; }
const live = (x) => !!x && x.active !== false && !x.deleted;
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name), "fr");
const fmtDT = (m) => (Math.round(m) / 1000).toFixed(3).replace(".", ",") + " DT";
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const r1 = (v) => Math.round(v * 10) / 10;
const q2 = (v) => Math.round(v * 100) / 100;
const findIng = (m, id) => (m.ingredients || []).find((x) => x.id === id);
const findGroup = (m, id) => (m.groups || []).find((x) => x.id === id);
const findCat = (m, id) => (m.categories || []).find((x) => x.id === id);
const findProduct = (m, id) => (m.products || []).find((x) => x.id === id);
const imgOf = (x) => (x && x.image) || FALLBACK_IMG;
// grams of a quantity (pieces x grams of one piece)
const gramsOf = (unit, q) => (unit ? q * unit.g : q);
// "130 g", "3 œufs", "½ avocat", "1 ¼ avocat"
function qtyTxt(unit, q) {
  if (!unit) return `${Math.round(q)} g`;
  const whole = Math.floor(q + 1e-9), frac = Math.round((q - whole) * 100);
  const F = { 25: "¼", 50: "½", 75: "¾" };
  const n = frac ? (F[frac] ? (whole ? whole + " " : "") + F[frac] : String(q2(q)).replace(".", ",")) : String(whole);
  return `${n} ${q >= 2 ? unit.p : unit.s}`;
}

// ---------------------------------------------------------------- normalisation (also the server-side validation of what the admin saves)
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const IMG = /^(img\/[\w./-]{1,120}|\/api\/image\?id=[\w-]{6,40})$/;
const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const DATA_IMG = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const bool = (v, d) => (typeof v === "boolean" ? v : d);
const given = (v) => v !== undefined && v !== null && v !== "";
function uniqueIds(list) { const seen = new Set(); return list.filter((x) => x && ID.test(x.id) && !seen.has(x.id) && seen.add(x.id)); }
function cleanUnit(u) {
  if (!u || typeof u !== "object") return null;
  const s = str(u.s, 20); if (!s) return null;
  return { s, p: str(u.p, 20) || s + "s", g: num(u.g, 1, 2000, 50) };
}
// quantities: whole grams, or hundredths of a piece (0.25 = ¼)
const qtyOf = (v, unit, max) => (unit ? q2(num(v, 0, Math.min(max, 100), 0)) : int(v, 0, max, 0));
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
  out.ingredients = uniqueIds(arr(m.ingredients).map((x) => { if (!x) return x; const unit = cleanUnit(x.unit); return {
    id: str(x.id, 48), name: str(x.name, 60) || "Ingrédient", image: img(x.image),
    per: Array.isArray(x.per) ? [0, 1, 2, 3].map((i) => num(x.per[i], 0, i === 1 ? 950 : 100, 0)) : [0, 0, 0, 0],
    step: unit ? (qtyOf(x.step, unit, 20) || 1) : int(x.step, 1, 1000, 10), extra: int(x.extra, 0, 100000, 0), max: given(x.max) ? int(x.max, 1, MAX_SUP, DEFAULT_SUP) : null,
    unit, sauce: bool(x.sauce, false), active: bool(x.active, true), deleted: bool(x.deleted, false),
  }; }));
  const unitOf = (id) => (out.ingredients.find((x) => x.id === id) || {}).unit || null;
  out.groups = uniqueIds(arr(m.groups).map((g) => g && ({
    id: str(g.id, 48), name: str(g.name, 40) || "Option", hint: str(g.hint, 120), required: bool(g.required, true), active: bool(g.active, true), deleted: bool(g.deleted, false),
    choices: uniqueIds(arr(g.choices).slice(0, 20).map((c) => { if (!c) return c; const ing = ID.test(str(c.ing, 48)) ? str(c.ing, 48) : ""; return { id: str(c.id, 48), label: str(c.label, 40) || "Choix", ing, image: img(c.image), qty: qtyOf(c.qty, unitOf(ing), 2000), price: int(c.price, 0, 100000, 0), active: bool(c.active, true) }; })),
  })));
  out.products = uniqueIds(arr(m.products).map((p) => p && ({
    id: str(p.id, 48), cat: str(p.cat, 48), name: str(p.name, 70) || "Produit", tagline: str(p.tagline, 80), desc: str(p.desc, 400), price: int(p.price, 0, 1000000, 0),
    image: img(p.image), photo: img(p.photo), order: int(p.order, -999, 9999, 0),
    groups: [...new Set(arr(p.groups).map((g) => str(g, 48)).filter((g) => ID.test(g)))].slice(0, 8),
    custom: bool(p.custom, false),
    recipe: (() => { const seen = new Set(); return arr(p.recipe).slice(0, 30).filter((l) => l && ID.test(str(l.ing, 48)) && !seen.has(l.ing) && seen.add(l.ing)).map((l) => {
      const ing = str(l.ing, 48), unit = unitOf(ing);
      const o = { ing, qty: qtyOf(l.qty, unit, 5000) };
      if (l.sup === true) o.sup = true;
      if (given(l.step)) o.step = unit ? (qtyOf(l.step, unit, 20) || 1) : int(l.step, 1, 1000, 10);
      if (given(l.extra)) o.extra = int(l.extra, 0, 100000, 0);
      if (given(l.max)) o.max = int(l.max, 1, MAX_SUP, DEFAULT_SUP);
      return o; }); })(),
    nut: Array.isArray(p.nut) && p.nut.length >= 2 ? [num(p.nut[0], 0, 500, 0), num(p.nut[1], 0, 5000, 0)] : null,
    active: bool(p.active, true), deleted: bool(p.deleted, false),
    soldOut: bool(p.soldOut, false), // ÉPUISÉ: shown greyed, cannot be ordered (set dish by dish from the admin)
    blend: bool(p.blend, false),     // photo on a white background: blended into the card colour
  })));
  out.packs = uniqueIds(arr(m.packs).map((k) => k && ({
    id: str(k.id, 48), name: str(k.name, 70) || "Pack", desc: str(k.desc, 400), price: int(k.price, 0, 2000000, 0),
    items: arr(k.items).map((x) => str(x, 48)).filter((x) => ID.test(x)).slice(0, 12), sleeve: /^#[0-9a-f]{6}$/i.test(k.sleeve) ? k.sleeve : "#c6d93a",
    order: int(k.order, -999, 9999, 0), active: bool(k.active, true), deleted: bool(k.deleted, false),
  })));
  const s = m.settings && typeof m.settings === "object" ? m.settings : {};
  const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
  out.settings = { fee: int(s.fee, 0, 50000, DEFAULT_SETTINGS.fee), hours: str(s.hours, 120) || DEFAULT_SETTINGS.hours,
    open: HM.test(s.open) ? s.open : DEFAULT_SETTINGS.open, close: HM.test(s.close) ? s.close : DEFAULT_SETTINGS.close, days: str(s.days, 40) || DEFAULT_SETTINGS.days,
    zones: Array.isArray(s.zones) ? cleanZones(s.zones) : JSON.parse(JSON.stringify(DEFAULT_ZONES)),
    forfaits: bool(s.forfaits, true), // V6: the forfaits section shown on the site (the owner can hide it)
    // V6.1: the forfaits set « indisponible » one by one from the admin (Disponibilité)
    forfaitsOff: arr(s.forfaitsOff).filter((x, i, a) => typeof x === "string" && FORFAIT_PLANS.some((p) => p.id === x) && a.indexOf(x) === i) };
  // the opening hours were set as two times (V5): the text shown in the footer follows them
  if (HM.test(s.open) && HM.test(s.close)) out.settings.hours = hoursText(out.settings);
  out.patches = [...new Set(arr(m.patches).map((x) => str(x, 40)).filter((x) => /^[\w-]{1,40}$/.test(x)))].slice(0, 50);
  return out;
}

function zoneSlug(v) { return String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48); }
function cleanZones(list) {
  return uniqueIds(list.slice(0, 40).map((z) => {
    if (!z || typeof z !== "object") return null;
    const name = str(z.name, 60); if (!name) return null;
    const id = ID.test(str(z.id, 48)) ? str(z.id, 48) : zoneSlug(name);
    const e = Array.isArray(z.eta) ? [int(z.eta[0], 1, 180, 0), int(z.eta[1], 1, 180, 0)] : null;
    return { id, name, active: bool(z.active, true), eta: e && e[0] && e[1] >= e[0] ? e : null };
  }));
}
const activeZones = (m) => ((m.settings && m.settings.zones) || []).filter((z) => z.active !== false);
const findZone = (m, id) => activeZones(m).find((z) => z.id === id) || null;

// ---------------------------------------------------------------- migrations of the saved menu
// V1/v8 saved state ({ings, dishes, drinks, packs, theme, settings}) -> the default menu (theme and delivery settings kept).
// V2 menu -> V3 (see upgradeV2). Old orders are separate records with their own snapshot: they are never touched.
function migrateMenu(st, opts = {}) {
  if (st && st.v === CORE_VERSION && Array.isArray(st.products)) {
    const menu = normalizeMenu(st, opts), ran = applyPatches(menu);
    return ran.length ? { menu: normalizeMenu(menu, opts), migrated: true, from: 3, patches: ran } : { menu, migrated: false };
  }
  // the V2 upgrade takes the prices and photos of the defaults, which already include every update
  // (and the settings of the V5 update: hours and zones; the prices of the defaults are the current ones)
  if (st && st.v === 2 && Array.isArray(st.products)) { const m2 = v4Photos(upgradeV2(st)); v5Settings(m2); return { menu: normalizeMenu({ ...m2, patches: PATCH_IDS }, opts), migrated: true, from: 2 }; }
  const m = defaultMenu();
  if (st && st.settings) { if (Number.isInteger(st.settings.fee)) m.settings.fee = st.settings.fee; }
  return { menu: normalizeMenu(m, opts), migrated: true, from: 1 };
}
// V2 -> V3 (December 2026): new prices, supplements set dish by dish (every other ingredient fixed), eggs counted one by
// one, avocado in halves and quarters, poached eggs, ham in the Avocado Sunrise, cheese of the carbonara, the three
// accompanying sauces (Chili for the bowls, Motard for Slayta, fait maison for the toasts), sweets and drinks fixed, Ruby Fresh removed.
// Kept as the owner set them: photos, names, keywords, order, visibility, options of each dish, packs, settings,
// products and categories of their own, and the standard grams the new menu does not change.
const V2_CAT_DESC = {
  bowlita: "Nos bowls complets et généreux : riz, protéines et légumes. Choisis ton riz et ta cuisson, retire ou ajoute au gramme : le prix s'ajuste tout seul.",
  slayta: "Nos salades signature, fraîches et généreuses. Retire ce que tu n'aimes pas, double ce que tu adores : le prix s'ajuste au gramme près.",
  toasts: "Pain céréales ou pain tourte, grillé minute. Des toasts signature riches en protéines, du petit-déj jusqu'au soir.",
};
// supplement defaults of the V2 ingredients that V3 changes (updated only if the owner had not changed them)
const V2_ING_DEFAULTS = { "poulet-fume": [40, 2500], "beef-bacon": [25, 3000], laitue: [40, 800], thon: [40, 2500], "viande-hachee": [50, 3500], "jambon-fume": [30, 2500], "fromage-rape": [15, 1500], "riz-blanc": [75, 1500], "riz-jaune": [75, 1500], "pommes-de-terre": [60, 1500], puree: [75, 2000] };
const V3_SET_QTY = { "triple-egg-power-bowl": ["oeufs"], "earthy-balance-bowl": ["oeufs"], "mediterranean-pasta-bowl": ["oeufs"], "beef-bacon-crush": ["oeufs-brouilles"], "creamy-carbonara": ["fromage-rape"] };
const V3_SWAP = { "oeufs-poches": "oeufs-brouilles", "poulet-grille": "poulet" };
function upgradeV2(st) {
  const m = JSON.parse(JSON.stringify(st)), d = defaultMenu();
  const list = (k) => (Array.isArray(m[k]) ? m[k] : (m[k] = []));
  const ings = list("ingredients"), prods = list("products"), cats = list("categories");
  for (const x of ings) x.max = null; // V2 « max » was in grams; V3 counts supplements
  for (const def of d.ingredients) {
    const x = ings.find((i) => i.id === def.id);
    if (!x) { ings.push(def); continue; }
    const was = V2_ING_DEFAULTS[def.id];
    if (def.unit || (was && x.step === was[0] && x.extra === was[1])) { x.step = def.step; x.extra = def.extra; }
    if (def.unit) x.unit = def.unit;
    if (def.sauce) { x.sauce = true; x.name = def.name; }
  }
  const defUnit = (id) => (d.ingredients.find((i) => i.id === id) || {}).unit || null;
  for (const p of prods) {
    const def = d.products.find((x) => x.id === p.id);
    const old = Array.isArray(p.recipe) ? p.recipe : [];
    if (!def) { // a product of the owner: its ingredients become fixed; supplements can then be set in the admin
      p.recipe = old.map((l) => { const u = defUnit(l.ing); return { ing: l.ing, qty: u ? Math.max(0.25, Math.round((Number(l.qty) || 0) / u.g * 4) / 4) : l.qty }; });
      continue;
    }
    p.recipe = def.recipe.map((l) => {
      const line = { ...l };
      if (l.ing === "avocat" || (V3_SET_QTY[p.id] || []).includes(l.ing)) return line;
      const src = old.find((o) => o.ing === l.ing) || (V3_SWAP[l.ing] && old.find((o) => o.ing === V3_SWAP[l.ing]));
      if (!src || !(Number(src.qty) >= 0)) return line;
      const u = defUnit(l.ing); // V2 quantities were grams
      line.qty = u ? Math.max(1, Math.round(Number(src.qty) / u.g)) : Number(src.qty);
      return line;
    });
    p.price = def.price; p.custom = def.custom; p.desc = def.desc;
    if (def.deleted) { p.deleted = true; p.active = false; }
  }
  for (const def of d.products) if (!prods.some((p) => p.id === def.id)) prods.push(def);
  for (const def of d.categories) { const c = cats.find((x) => x.id === def.id); if (!c) cats.push(def); else if (c.desc === V2_CAT_DESC[c.id]) c.desc = def.desc; }
  m.v = CORE_VERSION;
  return m;
}

// ---------------------------------------------------------------- visibility (cascade: category -> product -> ingredient / option)
function catLive(m, id) { return live(findCat(m, id)); }
function lineInfo(m, l) {
  const ing = findIng(m, l.ing);
  if (!ing || ing.deleted) return null; // a deleted ingredient leaves every recipe
  const unit = ing.unit || null, sup = !!l.sup;
  const step = l.step ?? ing.step ?? (unit ? 1 : 10), extra = l.extra ?? ing.extra ?? 0;
  const maxSteps = sup ? Math.max(0, Math.min(MAX_SUP, l.max ?? ing.max ?? DEFAULT_SUP)) : 0;
  return { ing, id: ing.id, name: ing.name, image: imgOf(ing), qty: l.qty, unit, step, extra, maxSteps, sup, fixed: !sup, sauce: !!ing.sauce, out: ing.active === false, supplement: l.qty === 0 };
}
function recipeOf(m, p) { return (p.recipe || []).map((l) => lineInfo(m, l)).filter(Boolean); }
// the dish offers at least one supplement (the "Personnaliser" button)
function hasSupplements(m, p) { return !!p && !!p.custom && recipeOf(m, p).some((l) => l.sup && l.maxSteps > 0); }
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
  if (p.soldOut) return { visible: true, available: false, soldOut: true, reason: "Épuisé pour le moment." };
  if (!(p.price > 0)) return { visible: true, available: false, reason: "Prix à définir." };
  const lines = recipeOf(m, p);
  const blocked = lines.find((l) => l.out && l.qty > 0); // the recipe is fixed: a sold-out ingredient stops the dish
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
// item: { pid, q, opts: { groupId: choiceId }, mods: { ingredientId: number of supplements } }
// Product total = base price + supplements + priced options. Returns everything to display; never throws.
// priceItem() throws when the line is invalid.
function evalProduct(m, item) {
  const res = { kind: "p", ok: false, errors: [], missing: [], q: 1, unit: 0, base: 0, extras: 0, optPrice: 0, det: [], lines: [], groups: [], sauces: [], macros: null, name: "", product: null };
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
      if (c.ingRef && c.qty) macroLines.push({ ing: c.ingRef, grams: gramsOf(c.ingRef.unit, c.qty) });
    }
  }
  // the recipe: fixed quantities, plus the supplements this dish allows
  const mods = item.mods && typeof item.mods === "object" ? item.mods : {};
  const lines = recipeOf(m, p);
  for (const k of Object.keys(mods)) if (mods[k] && !lines.some((l) => l.id === k)) res.errors.push("Ingrédient inconnu dans la personnalisation.");
  for (const l of lines) {
    let s = Number(mods[l.id] || 0);
    if (!Number.isInteger(s) || s < 0) { res.errors.push(s < 0 ? `${l.name} ne peut pas être retiré : la recette est fixe.` : `${l.name} : quantité invalide.`); s = 0; }
    else if (s > 0 && !p.custom) { res.errors.push("Ce produit ne se personnalise pas."); s = 0; }
    else if (s > 0 && !l.sup) { res.errors.push(`${l.name} : pas de supplément pour ce plat.`); s = 0; }
    else if (s > l.maxSteps) { res.errors.push(`${l.name} : ${l.maxSteps} supplément${l.maxSteps > 1 ? "s" : ""} maximum.`); s = 0; }
    if (l.out && s > 0) { res.errors.push(`${l.name} : épuisé pour le moment.`); s = 0; }
    const add = q2(s * l.step), price = s * l.extra, total = q2(l.qty + add), grams = gramsOf(l.unit, total);
    res.extras += price;
    res.lines.push({ ...l, steps: s, removed: false, auto: false, add, total, grams, price });
    macroLines.push({ ing: l.ing, grams });
    if (add) res.det.push(`${l.name} : ${l.qty ? qtyTxt(l.unit, l.qty) + " + " : "+ "}${qtyTxt(l.unit, add)} (+${fmtDT(price)})`);
  }
  res.sauces = lines.filter((l) => l.sauce && l.qty > 0).map((l) => l.name);
  if (res.sauces.length) res.det.unshift(`Sauce : ${res.sauces.join(", ")}`);
  res.errors = [...new Set(res.errors)];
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
    mods: r.lines.filter((l) => l.add).map((l) => ({ id: l.id, n: l.name, base: l.qty, add: l.add, total: l.total, price: l.price, cnt: l.steps, u: l.unit ? l.unit.s : "g", txt: `${qtyTxt(l.unit, l.qty)} + ${qtyTxt(l.unit, l.add)} = ${qtyTxt(l.unit, l.total)}` })),
    removed: [],
    sauce: r.sauces,
    det: r.det,
    cz: { opts: Object.fromEntries(r.groups.filter((g) => g.selected).map((g) => [g.id, g.selected])), mods: Object.fromEntries(r.lines.filter((l) => l.steps).map((l) => [l.id, l.steps])) },
  };
}
// Text lines describing an order item (V2/V3 snapshot, or an older v1 order)
function itemDetails(it) {
  if (Array.isArray(it.det)) return it.det;
  if (it.sel && it.sel.ing) return [Object.entries(it.sel.ing).filter(([, q]) => q).map(([id, q]) => id.replace(/^s-/, "sauce ").replace(/-/g, " ") + (q > 1 ? " ×" + q : "")).join(", ")].filter(Boolean);
  return [];
}
const orderSubtotal = (o) => (o.items || []).reduce((s, it) => s + (it.p || 0) * (it.q || 0), 0);

// ---------------------------------------------------------------- V6 · forfaits (subscriptions)
// A forfait: N dishes a day for 6 days (Semaine) or 24 days (Mois), chosen by the customer, paid in cash BEFORE it
// starts. The discount applies to every dish from the first (8, 10 or 12 %); every dish of a day arrives in ONE
// delivery (the delivery fee is paid once per day, even with 3 dishes). Supplements are not part of a forfait.
// The Creamy Steak Signature can be chosen only in SOLO Semaine (premium: true).
const FORFAIT_TZ = "Africa/Tunis";
const FORFAIT_PLANS = [
  { id: "solo-semaine", name: "SOLO Semaine", rythme: "SOLO", dur: "Semaine", perDay: 1, days: 6, pct: 8, sleeve: "#d2ea6c", premium: true, postpone: 2 },
  { id: "duo-semaine", name: "DUO Semaine", rythme: "DUO", dur: "Semaine", perDay: 2, days: 6, pct: 10, sleeve: "#8fc1d9", premium: false, postpone: 2 },
  { id: "athlete-semaine", name: "ATHLÈTE Semaine", rythme: "ATHLÈTE", dur: "Semaine", perDay: 3, days: 6, pct: 10, sleeve: "#ffc93c", premium: false, postpone: 2 },
  { id: "solo-mois", name: "SOLO Mois", rythme: "SOLO", dur: "Mois", perDay: 1, days: 24, pct: 12, sleeve: "#f2809f", premium: false, postpone: 8 },
  { id: "duo-mois", name: "DUO Mois", rythme: "DUO", dur: "Mois", perDay: 2, days: 24, pct: 12, sleeve: "#f6a04d", premium: false, postpone: 8 },
  { id: "athlete-mois", name: "ATHLÈTE Mois", rythme: "ATHLÈTE", dur: "Mois", perDay: 3, days: 24, pct: 12, sleeve: "#e8452c", premium: false, postpone: 8 },
];
const FORFAIT_PREMIUM = ["creamy-steak-signature"]; // only in a plan with premium: true
const FORFAIT_DRINKS = ["strawberry-vanilla", "power-shake"]; // the shakes count as a meal; juices and branded drinks do not
const FORFAIT_SLOTS = [{ id: "midi", label: "Midi", hours: "12:00 – 14:00" }, { id: "soir", label: "Soir", hours: "19:00 – 21:00" }];
const FORFAIT_REST = [{ id: -1, label: "Aucun (tous les jours)" }, { id: 0, label: "Dimanche" }, { id: 1, label: "Lundi" }, { id: 2, label: "Mardi" }, { id: 3, label: "Mercredi" }, { id: 4, label: "Jeudi" }, { id: 5, label: "Vendredi" }, { id: 6, label: "Samedi" }];
const FORFAIT_STATUS = { attente: "En attente de paiement", actif: "En cours", termine: "Terminé", annule: "Annulé" };
const FORFAIT_CHANGE_HOUR = 22; // a day can be changed or postponed until 22:00 the evening before
const FORFAIT_START_MAX = 14;   // the first day: from tomorrow to 14 days ahead
const forfaitPlan = (id) => FORFAIT_PLANS.find((p) => p.id === id) || null;
// V6.1: a forfait can be ordered when the section is shown and the admin has not set this forfait « indisponible »
const forfaitOn = (m, id) => !!forfaitPlan(id) && m.settings.forfaits !== false && !(m.settings.forfaitsOff || []).includes(id);
// may this product be chosen in this plan? (visible and in the right section; availability is checked separately)
function forfaitAllowed(m, plan, p) {
  if (!plan || !p || p.deleted) return false;
  const cat = findCat(m, p.cat);
  if (!cat) return false;
  if ((cat.style === "drinks" || cat.id === "drinks") && !FORFAIT_DRINKS.includes(p.id)) return false;
  if (FORFAIT_PREMIUM.includes(p.id) && !plan.premium) return false;
  return true;
}
// the dishes offered in this plan, section by section (those sold out today included: shown greyed)
function forfaitChoices(m, plan) {
  return visibleCategories(m).map((c) => ({ cat: c, items: visibleProducts(m, c.id).filter((p) => forfaitAllowed(m, plan, p)) })).filter((x) => x.items.length);
}
const forfaitUnit = (price, pct) => Math.round(price * (100 - pct) / 100);
// one dish of a forfait: { pid, opts } -> evaluation with the forfait price (never throws)
function evalForfaitItem(m, plan, it) {
  const e = evalProduct(m, { pid: it && it.pid, q: 1, opts: (it && it.opts) || {}, mods: {} });
  if (e.product && !forfaitAllowed(m, plan, e.product)) e.errors.push(FORFAIT_PREMIUM.includes(e.product.id) ? "Ce plat est proposé seulement dans le forfait SOLO Semaine." : "Ce produit ne fait pas partie des forfaits.");
  e.full = e.base + e.optPrice;
  e.price = forfaitUnit(e.full, plan ? plan.pct : 0);
  e.ok = !e.errors.length && !e.missing.length;
  return e;
}
// the snapshot kept in the forfait and in the order of the day (same shape as an order line, at the forfait price)
function priceForfaitItem(m, plan, it) {
  const e = evalForfaitItem(m, plan, it);
  if (e.errors.length) throw coreError(409, `« ${e.name} » : ${e.errors[0]}`);
  if (e.missing.length) throw coreError(400, `« ${e.name} » : choisis ${e.missing.join(", ")}.`);
  const s = priceItem(m, { pid: e.product.id, q: 1, opts: (it && it.opts) || {}, mods: {} });
  return { ...s, p: e.price, full: e.full, pct: plan.pct, det: [...s.det, `Forfait −${plan.pct} % (au lieu de ${fmtDT(e.full)})`] };
}
// the whole forfait: days = [[{pid, opts}, …], …] (one list per day). Returns every total; never throws.
function forfaitQuote(m, planId, days, fee) {
  const plan = forfaitPlan(planId), res = { ok: false, errors: [], plan, meals: 0, days: [], full: 0, price: 0, discount: 0, delivery: 0, total: 0, saved: 0, perDay: 0 };
  if (!plan) { res.errors.push("Forfait inconnu."); return res; }
  const list = Array.isArray(days) ? days : [];
  if (list.length !== plan.days) res.errors.push(`Ce forfait compte ${plan.days} jours.`);
  list.slice(0, plan.days).forEach((d, i) => {
    const its = Array.isArray(d) ? d : [];
    if (its.length !== plan.perDay) res.errors.push(`Jour ${i + 1} : choisis ${plan.perDay} plat${plan.perDay > 1 ? "s" : ""}.`);
    const ev = its.slice(0, plan.perDay).map((it) => evalForfaitItem(m, plan, it));
    ev.forEach((e) => { e.errors.forEach((x) => res.errors.push(`Jour ${i + 1} · ${e.name} : ${x}`)); e.missing.forEach((g) => res.errors.push(`Jour ${i + 1} · ${e.name} : choisis ${g}.`)); });
    const day = { items: ev, full: ev.reduce((s, e) => s + e.full, 0), price: ev.reduce((s, e) => s + e.price, 0) };
    res.days.push(day); res.meals += ev.length; res.full += day.full; res.price += day.price;
  });
  res.errors = [...new Set(res.errors)];
  res.discount = res.full - res.price;
  res.delivery = (fee || 0) * plan.days;
  res.total = res.price + res.delivery;
  // what the customer saves against ordering each dish on its own (one delivery fee per dish)
  res.saved = res.discount + (fee || 0) * Math.max(0, res.meals - plan.days);
  res.perDay = plan.days ? Math.round(res.total / plan.days) : 0;
  res.ok = !res.errors.length;
  return res;
}
// ---- dates: "YYYY-MM-DD" strings in Tunis time (no daylight saving there)
const ISO = /^\d{4}-\d{2}-\d{2}$/;
function tunisParts(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: FORFAIT_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: Number(p.minute) };
}
const tunisToday = (now) => tunisParts(now).date;
function addDays(iso, n) { const [y, mo, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10); }
const weekday = (iso) => { const [y, mo, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); };
// the delivery dates: `count` days from `start`, skipping the rest day of the week (-1: none)
function forfaitDates(start, count, rest = -1) {
  const out = []; let d = start;
  for (let guard = 0; out.length < count && guard < 400; guard++, d = addDays(d, 1)) if (weekday(d) !== rest) out.push(d);
  return out;
}
const nextDate = (after, rest = -1) => forfaitDates(addDays(after, 1), 1, rest)[0];
// can the customer still change (or postpone) the day of this date? until 22:00 the evening before
function forfaitEditable(date, now) {
  const t = tunisParts(now), tomorrow = addDays(t.date, 1);
  return date > tomorrow || (date === tomorrow && t.hour < FORFAIT_CHANGE_HOUR);
}
function forfaitStartOk(start, now) {
  const today = tunisToday(now);
  return ISO.test(start) && start > today && start <= addDays(today, FORFAIT_START_MAX);
}
const DAYS_FR = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const dateFR = (iso) => (ISO.test(iso || "") ? `${DAYS_FR[weekday(iso)]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
/* CORE:END */

export {
  CORE_VERSION, STATUSES, READY, statusOf, PAY_CASH, DEFAULT_ZONES, activeZones, findZone, hoursText, FALLBACK_IMG, MAX_SUP, DEFAULT_SUP, SECTION_STYLES, PATCHES, PATCH_IDS, applyPatches, defaultMenu, normalizeMenu, migrateMenu, upgradeV2, coreError, live, byOrder, fmtDT,
  findIng, findGroup, findCat, findProduct, imgOf, gramsOf, qtyTxt, lineInfo, recipeOf, hasSupplements, groupsOf, productState, packState, visibleCategories, visibleProducts,
  macrosOf, evalProduct, evalPack, evalItem, priceItem, itemDetails, orderSubtotal,
  FORFAIT_TZ, FORFAIT_PLANS, forfaitOn, FORFAIT_PREMIUM, FORFAIT_DRINKS, FORFAIT_SLOTS, FORFAIT_REST, FORFAIT_STATUS, FORFAIT_CHANGE_HOUR, FORFAIT_START_MAX,
  forfaitPlan, forfaitAllowed, forfaitChoices, forfaitUnit, evalForfaitItem, priceForfaitItem, forfaitQuote,
  tunisParts, tunisToday, addDays, weekday, forfaitDates, nextDate, forfaitEditable, forfaitStartOk, dateFR,
};

# PLATELI V3

Site de commande de plats protéinés : site client, panier, suivi de livraison, espace admin, API et synchronisation en direct.
La V3 garde le design et toutes les fonctions de la V2 et applique le nouveau cahier des charges : nouveaux prix, suppléments définis plat par plat (tout le reste est fixe), sauces d'accompagnement, œufs pochés, retrait de Ruby Fresh, préparation à la mise en production.

## 1. Architecture

| Élément | Rôle |
|---|---|
| `index.html` | Toute l'interface (site client, panier, suivi, espace admin), JavaScript sans framework. |
| `api/_core.js` | Règles du menu et calcul des prix, partagés : le serveur s'en sert pour chaque commande, la page en a une copie exacte (entre `CORE:START` et `CORE:END`). |
| `api/_lib.js` | Base de données, migrations du menu, authentification admin, limites de débit. |
| `api/state.js` | `GET` menu public · `PUT` enregistrement du menu (admin). |
| `api/orders.js` | `POST` commande (public, prix recalculés) · `GET` / `PATCH` commandes (admin). |
| `api/track.js` | Suivi d'une commande par le client (sans données personnelles). |
| `api/login.js` | Connexion admin (jeton signé, 12 h). |
| `api/image.js` | Photos envoyées depuis l'admin. |
| `api/pulse.js` | Signal de synchronisation (versions du menu et des commandes), mis en cache 3 s par le CDN. |
| `dev-server.mjs` | Serveur local : mêmes fonctions et mêmes en-têtes qu'en production. |
| `tools/` | `sync-core.mjs`, `backup.mjs`, `restore.mjs`. |
| `tests/` | Tests automatiques (règles, API, migrations, sauvegarde) et test complet dans le navigateur. |

**Base de données : Upstash Redis (pas de SQL).** Clés :

| Clé | Contenu |
|---|---|
| `plateli:state` | Le menu (version 3) : catégories, ingrédients, groupes d'options, produits, packs, réglages, apparence. |
| `plateli:state:v1-backup`, `plateli:state:v2-backup` | L'ancien menu, copié tel quel avant migration (une seule fois). |
| `plateli:order:<id>` | Une commande, avec la copie figée de chaque ligne (nom, prix, options, suppléments, sauce). |
| `plateli:orders` | Index des commandes par date. |
| `plateli:img:<id>` | Photo envoyée depuis l'admin. |
| `plateli:rev:menu`, `plateli:rev:orders` | Numéros de version pour la synchronisation. |
| `plateli:order-seq`, `plateli:rl:*` | Numérotation des commandes, compteurs de limite de débit. |

Il n'y a pas de clés étrangères : les liens (produit → catégorie, produit → ingrédients, produit → groupes d'options) sont vérifiés par le code à chaque lecture. Une commande ne dépend pas du menu : modifier ou supprimer un produit ne change jamais une commande passée.

## 2. Règles du menu V3

**Prix** en millimes entiers partout (15000 = 15,000 DT), jamais de nombres à virgule pour l'argent.

**Prix d'un plat = prix de base + suppléments choisis + options payantes.** Total de la commande = somme des plats + livraison.

**Suppléments.** Chaque ingrédient d'une recette est **fixe** : le client ne peut ni le retirer, ni en changer la quantité. Seuls les ingrédients marqués « Supplément » dans la recette d'un plat peuvent être ajoutés, par portions définies pour ce plat :

| Plat | Prix | Suppléments (quantité · prix) |
|---|---:|---|
| Oriental Green Bowl | 15,000 | Riz jaune 75 g · 2,000 — Poulet grillé 60 g · 3,500 — Avocat ¼ · 2,500 |
| Golden Chicken Bowl | 14,700 | Riz blanc 75 g · 2,000 — Pommes de terre 60 g · 1,000 — Poulet grillé 60 g · 3,500 |
| Triple Egg Power Bowl | 13,500 | Pommes de terre 60 g · 1,000 — Œuf 1 · 0,800 (3 œufs de base) |
| Beef Melt Bowl | 16,000 | Viande hachée 50 g · 5,000 |
| Earthy Balance Bowl | 13,000 | Pommes de terre 60 g · 1,000 — Œuf 1 · 0,800 (2 œufs de base) |
| Creamy Steak Signature | 22,000 | Purée 75 g · 3,000 — Steak à la crème 50 g · 5,000 |
| The Classic Caesar | 12,000 | Laitue 40 g · 0,500 — Poulet grillé 60 g · 3,500 |
| Mediterranean Pasta Bowl | 13,000 | Œuf 1 · 0,800 (1 œuf de base) — Thon 40 g · 1,500 |
| Plateli Signature Salade | 14,200 | Laitue 40 g · 0,500 — Œuf poché 1 · 0,800 — Poulet grillé 60 g · 3,500 |
| Smoky Chicken Toast | 15,000 | Poulet fumé 40 g · 3,500 — Œuf poché 1 · 0,800 — Avocat ¼ · 2,500 |
| Beef Bacon Crush | 17,000 | Beef bacon 25 g · 4,500 — Œuf 1 · 0,800 (1 œuf de base) — Avocat ¼ · 2,500 |
| Avocado Sunrise | 12,000 | Œuf poché 1 · 0,800 — Avocat ¼ · 2,500 (jambon inclus) |
| Ocean Fresh Toast | 14,000 | Œuf poché 1 · 0,800 — Thon 40 g · 1,500 |
| Italian Classic | 14,800 | Viande hachée 50 g · 5,000 |
| Creamy Carbonara | 10,900 | Jambon fumé 30 g · 1,000 — Fromage râpé 30 g · 2,500 (60 g de base) |
| Mushroom Velvet Pasta | 16,500 | Poulet grillé 60 g · 3,500 |

Sweet Moments et Drinks : composition entièrement fixe, aucun supplément. Prix : Tiramisu Dream 10,000 · Fresh Glow Bowl 13,000 (fruits de saison) · Golden Granola Bowl 10,000 · Pancake Paradise 14,000 · Plateli Power Shake 14,000 · Whey Strawberry Vanilla 10,000 · Coca-Cola Zero 2,000 · Sugar-Free Delight 1,700 · Fresh Orange 4,000 · Orange Ginger Boost 5,000. **Ruby Fresh** (jus de grenade) est retiré : invisible et refusé par le serveur, les anciennes commandes restent lisibles.

- Les œufs se comptent à l'unité et l'avocat en portions (½ de base, + ¼ par supplément). Le poids sert seulement au calcul des protéines (1 œuf = 50 g, 1 avocat = 136 g).
- Au plus **3 suppléments par ingrédient** et par plat (réglable dans l'admin, 10 au maximum).
- Le serveur refuse : un ingrédient retiré, un supplément non proposé pour ce plat, un dépassement du maximum, un produit retiré ou masqué. Le prix envoyé par le navigateur est ignoré.

**Sauces d'accompagnement** (3 seulement) : **Sauce Chili** avec tous les bowls Bowlita, **Sauce Motard** avec toutes les salades Slayta, **Sauce fait maison** avec tous les toasts. Elles font partie de la recette (fixes), s'affichent dans la fiche du plat, le panier, le suivi et le détail de la commande côté admin, et sont enregistrées dans chaque commande. La Caesar garde sa sauce César et le Mediterranean sa vinaigrette ; seul le Mushroom Velvet propose le choix sauce blanche ou rosée.

**Choix obligatoires** conservés : riz (Triple Egg, Beef Melt, Earthy), fromage (Beef Melt), maïs ou houmous (Oriental), pain (toasts), cuisson huile ou beurre.

## 3. Migration des données (automatique, sans perte)

Rien à lancer. À la première lecture du menu après la mise en ligne :
- un menu **V1** est remplacé par le menu V3 (copie gardée dans `plateli:state:v1-backup`) ;
- un menu **V2** est mis à jour (copie gardée dans `plateli:state:v2-backup`) : prix, recettes, suppléments, sauces, œufs pochés, jambon, fromage de la carbonara, Ruby Fresh retiré.

Sont conservés : photos, noms, mots-clés, ordre, visibilité, options de chaque plat, packs, réglages, apparence, les produits et catégories que vous avez créés (leurs ingrédients deviennent fixes ; activez des suppléments dans l'admin), et les grammes que le nouveau cahier des charges ne change pas. Les commandes ne sont jamais modifiées.
Les paniers gardés dans les navigateurs avec les anciennes règles ne sont pas repris (nouvelle clé `cart3`).

## 4. Lancer en local

```
npm install
npm start          → http://localhost:3000   (admin : /#admin)
```
Le mot de passe admin local est celui du fichier `.env.local` (`ADMIN_PASSWORD=mono5553@`). Ce fichier reste sur votre PC : il n'est ni envoyé sur GitHub (`.gitignore`) ni mis en ligne (`.vercelignore`). Sans ce fichier, le mot de passe local est `admin123`.
Sans variables Upstash, les données sont gardées en mémoire et perdues à l'arrêt. **Ne mettez pas les variables de la vraie base dans `.env.local` pour un essai** : la page locale modifierait le vrai menu.
Ouvert directement comme fichier (sans serveur), le site passe en **mode démo** (commandes gardées dans le navigateur).

## 5. Tests

```
npm test                                          → 25 tests : prix de tout le menu, les 3 exemples du cahier des charges,
                                                     suppléments plat par plat, ingrédients fixes, sauces, API complète,
                                                     limites de débit, migrations V1 → V3 et V2 → V3, sauvegarde / restauration,
                                                     mot de passe admin (changement, déconnexion des autres appareils, récupération)
python tests/e2e_browser.py http://localhost:3000 → client + deux admins dans un vrai navigateur (Playwright),
                                                     avec ADMIN_PASSWORD = le mot de passe du serveur
```

## 6. Mise en production (Vercel + Upstash)

**Hébergement nécessaire** : un projet Vercel (fichiers statiques + fonctions Node.js 22), une base Upstash Redis reliée au projet, un nom de domaine (facultatif, HTTPS automatique). Il n'y a ni build, ni Docker, ni serveur à gérer. L'offre gratuite Vercel Hobby est réservée à un usage personnel non commercial : pour vendre, passez le projet en **Vercel Pro**.

**Variables d'environnement** (Vercel → Settings → Environment Variables, environnement Production) :

| Variable | Valeur |
|---|---|
| `ADMIN_PASSWORD` | Le mot de passe admin de départ (le vôtre : `mono5553@`). Il sert aussi à récupérer l'accès en cas d'oubli (voir § 8 bis). |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Ajoutées automatiquement quand la base Upstash est reliée au projet (Storage). |

Réglages du projet : Framework Preset « Other », pas de commande de build, Node.js 22.x.

**Déploiement** (PowerShell). D'abord les tests, dans le dossier décompressé (qui n'a pas de `.env.local`) :
```
cd "$HOME\Downloads\PLATELI-V3\plateli"
npm install
npm test
```
Puis la copie vers le dépôt Git relié à Vercel, et l'envoi :
```
robocopy "$HOME\Downloads\PLATELI-V3\plateli" "$HOME\Downloads\PLATELI-v6\plateli" /MIR /XD .git node_modules .vercel backups /XF .env .env.local
cd "$HOME\Downloads\PLATELI-v6\plateli"
git add -A
git commit -m "PLATELI V3"
git push
```
Vercel redéploie tout seul. La migration du menu se fait à la première visite. Vérifiez ensuite : le site, une commande test, l'admin (`/#admin`), puis annulez la commande test.

**Domaine** : Vercel → Settings → Domains → ajouter le domaine, puis créer chez le registraire l'enregistrement DNS indiqué par Vercel. Le certificat HTTPS est automatique.

**Sécurité en place** : prix recalculés par le serveur ; menu de l'admin validé et nettoyé côté serveur ; mot de passe changé depuis l'admin gardé chiffré (scrypt salé) ; routes admin protégées par jeton signé (HMAC, 12 h) envoyé dans un en-tête (pas de cookie, donc pas de faille CSRF) ; comparaisons de mot de passe et de jeton en temps constant ; limites de débit (8 essais de mot de passe et 30 commandes par adresse et par 10 minutes, 20 recherches de suivi) ; textes affichés échappés (XSS) ; images limitées à WebP/JPEG/PNG ; pas de SQL (pas d'injection SQL possible) ; aucune origine tierce autorisée (pas de CORS) ; en-têtes de sécurité (Content-Security-Policy, X-Frame-Options, HSTS, nosniff, Referrer-Policy, Permissions-Policy) ; les fichiers de développement (`tests/`, `tools/`, `dev-server.mjs`, `README.md`) ne sont pas mis en ligne (`.vercelignore`) ; aucun secret dans le code.

**Journaux** : Vercel → Logs (les erreurs serveur y sont écrites sans être montrées au client).

## 7. Sauvegardes

```
npm run backup                         → backups/plateli-AAAA-MM-JJ-HHMM.json (menu, commandes, photos)
npm run restore -- backups\fichier.json          → montre ce qui serait restauré, ne change rien
npm run restore -- backups\fichier.json --yes    → remet le menu et les photos (le menu actuel est gardé à côté)
npm run restore -- backups\fichier.json --yes --orders   → remet aussi les commandes manquantes, sans écraser les autres
```
Ces commandes lisent `KV_REST_API_URL` et `KV_REST_API_TOKEN` dans `.env.local` (à créer seulement pour la sauvegarde, puis à supprimer). Les fichiers de sauvegarde contiennent les noms et téléphones des clients : gardez-les privés (le dossier `backups/` est exclu de Git). Conseil : une sauvegarde par semaine et avant chaque grosse modification du menu.

## 8. Gérer le menu (admin → Menu)

- **Produits → Modifier** : nom, catégorie, description, prix, photos, choix obligatoires, case « Le client peut ajouter des suppléments », et la recette : pour chaque ingrédient, la quantité (grammes, ou pièces pour les œufs et l'avocat) et l'interrupteur **Fixe / Suppl.** avec la quantité d'un supplément, son prix et le nombre maximum. Un supplément réglé sur un plat ne s'applique qu'à ce plat.
- **Ingrédients** : photo, nom, valeurs par défaut d'un supplément (reprises quand vous activez un supplément), protéines et calories, disponibilité. Un ingrédient épuisé rend indisponibles les plats qui le contiennent.
- **Options** : groupes (Cuisson, Pain, Riz, Fromage, Sauce…) et leurs choix.
- **Catégories**, **Packs**, **Apparence**, **Paramètres** (frais de livraison, horaires) : inchangés.
- Supprimer cache l'élément (restaurable via « Voir les éléments supprimés ») ; les commandes ne sont jamais effacées.
- Le bouton **« Voir le site client »** (menu de gauche, en tête de la barre sur téléphone) ouvre le site sans déconnecter ; `/#admin` ramène à l'admin.

## 8 bis. Mot de passe admin et deux admins

- **Un seul mot de passe** pour vous et votre associé. Sur l'écran de connexion, l'œil affiche ou masque ce que vous tapez.
- **Le changer** : admin → Paramètres → « Mot de passe admin » (actuel, nouveau, confirmation, 8 caractères minimum, chaque champ avec son œil). Il est enregistré dans la base sous forme chiffrée (hash scrypt salé), jamais en clair. Tous les autres appareils sont déconnectés en quelques secondes et se reconnectent avec le nouveau mot de passe.
- **Oublié** : Vercel → Settings → Environment Variables → modifiez `ADMIN_PASSWORD` → Deployments → Redeploy. Le nouveau `ADMIN_PASSWORD` remplace alors le mot de passe changé dans l'admin.
- **Notifications** : chaque personne connectée à l'admin reçoit chaque nouvelle commande sur son propre appareil : carte « Nouvelle commande », compteur, titre de l'onglet qui clignote et son. Le son se répète toutes les 20 s tant que personne n'a ouvert la commande (10 minutes au plus). Chacun ferme sa propre carte (« Voir » ou « OK ») ; quand la commande avance (En préparation…), elle disparaît partout.
- **Le son** demande un premier geste sur la page (règle des navigateurs) : après une ouverture ou un rechargement de l'admin, une carte « Son des commandes en pause » apparaît ; touchez « Activer le son ». Paramètres → « Cet appareil » : son activé ou coupé, « Tester le son », notifications du navigateur (sur ordinateur, une alerte du système même quand l'onglet est en arrière-plan), « Se déconnecter » (aussi sur téléphone).
- **Limite** : l'admin doit être ouvert pour recevoir les commandes. Un téléphone écran éteint ou un onglet fermé ne reçoit rien (il faudrait des notifications « push », non incluses). À la caisse, gardez l'admin ouvert sur une tablette ou un ordinateur, écran allumé et son activé.

## 9. Synchronisation « temps réel »

Pas de WebSocket sur Vercel : chaque page interroge `/api/pulse` (admin toutes les 3 s, client qui suit une commande toutes les 4 s, autres pages toutes les 15 s ; plus espacé quand l'onglet est caché). Seul ce qui a changé est rechargé. Délai : quelques secondes.

## 10. Limites connues

- **Comptes clients** : il n'y en a pas (commande sans inscription, suivi par lien ou par numéro + téléphone). Seul l'admin se connecte.
- **Sauces Chili et Motard** : pas encore de photo (image commune) ; quantité de départ 20 g et valeurs nutritionnelles estimées, à corriger dans l'admin. Quantité de jambon de l'Avocado Sunrise : 50 g de départ.
- **Photos** sans image dédiée : Sauce Chili, Sauce Motard, sauce rosée, cacahuètes, houmous, mozzarella. La photo du Fresh Glow Bowl montre des grains de grenade.
- **Fiches nutritionnelles PDF** : faites avec les recettes V2, à refaire (œufs, fromage, jambon, sauces ont changé).
- **Session admin** : par onglet (fermer l'onglet déconnecte) ; 12 h au maximum.
- **Notifications** : seulement quand l'admin est ouvert (pas de notifications push sur téléphone verrouillé).
- **Historique** : l'admin charge les 300 commandes les plus récentes.

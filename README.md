# PLATELI V6.1

Site de commande de plats protéinés : site client, panier, suivi de livraison, espace admin, API et synchronisation en direct.

**V6 : les forfaits.** La V6 garde le design, les numéros, les alertes et toutes les fonctions de la V5, et ajoute :

- **6 forfaits** dans une section « Nos forfaits » (même design de cartes que les packs) : SOLO, DUO, ATHLÈTE (1, 2 ou 3 plats par jour) × Semaine (6 jours) ou Mois (24 jours).
- **Remise sur chaque plat dès le premier** : −8 % (6 à 11 repas), −10 % (12 à 23), −12 % (24 et plus, jamais davantage).
- **Le client choisit ses plats** (bowls, salades, toasts, pâtes, sweets, shakes protéinés), sauf le **Creamy Steak Signature, proposé seulement dans SOLO Semaine (−8 %)**. Les boissons fraîches (sodas, jus) ne font pas partie des forfaits.
- **Une seule livraison par jour, même avec 3 plats** : 2,000 DT par jour, quel que soit le nombre de plats.
- **Paiement avant le début** : le forfait est « En attente de paiement » jusqu'à ce qu'un admin confirme l'encaissement en espèces ; il démarre ensuite.
- **Chaque jour devient une commande** à 08:00 (heure de Tunis), sur le tableau habituel, avec le workflow V5 (Reçue → En préparation → Prête → En route → Livrée) et les alertes aux 3 admins (« Livraison forfait … · payé (forfait) »).
- **Page « Mon forfait »** : planning, statut de chaque livraison, changement de plats ou report d'un jour jusqu'à 22h la veille.
- **Admin → Forfaits** : à encaisser, en cours, terminés ; « Paiement reçu », annulation avec le montant à rembourser, plats à préparer aujourd'hui et demain. Paramètres : « Forfaits affichés sur le site ».

**V6.1** :
- **Disponibilité des forfaits dans l'admin**, en cascade (Disponibilité et Forfaits) : « Forfaits sur le site » (affichés / masqués), puis chaque forfait, groupé Semaine / Mois, DISPONIBLE ou INDISPONIBLE. Enregistré tout de suite ; sur le site, un forfait indisponible reste visible, grisé, avec « Pas disponible pour le moment », et le serveur le refuse.
- **Prix d'un menu neuf = prix du site en ligne au 30/12/2026** (Triple Egg 15,000 ; Beef Melt 17,500 ; Earthy 14,500 ; Classic Caesar 13,500 ; Mediterranean 14,700 ; Signature Salade 15,700 ; Creamy Carbonara 11,900). Le menu enregistré en ligne n'est jamais modifié par le déploiement : vos prix restent ceux de l'admin.
- **En-tête** : le lien « Personnalise » est retiré (le bouton « Personnalise ton plat » et sa section restent).

V6 : `docs/RAPPORT-V6.md` (rapport complet, V6.1 au § 0) et `docs/DEPLOIEMENT-V6.md` (pas à pas).

**V5 (conservée) :**

- **Paiement en espèces à la livraison uniquement** (la carte a disparu ; une ancienne page qui enverrait « Carte » est refusée avec un message clair).
- **Beef Melt Bowl à 17,000 DT** (mise à jour unique qui fixe le prix ; déjà 17,000 DT en ligne depuis la V4).
- **Horaires dans l'en-tête** : « 09:00 – 00:00 | Ouvert tous les jours », dans les carreaux bleus au-dessus du logo, modifiables dans Paramètres.
- **Zones de livraison** (Aouina, Le Kram, Hay El Wahat, Ain Zaghouan, Jardins de Carthage / Grand Jardin Carthage, La Marsa, Bhar Lazrag, Gammarth) : choisies par le client, vérifiées par le serveur, modifiables dans Paramètres.
- **Suivi de livraison complet** : Reçue → En préparation → **Prête** (« Commande prête — Envoyer le livreur ») → En route (départ confirmé par l'admin) → Livrée, en direct chez le client, sans doublon même avec plusieurs admins.
- **Estimation d'arrivée** quand le livreur part : Google Maps (Routes API, itinéraire deux-roues + trafic) si la clé est configurée, sinon fenêtre choisie par l'admin, toujours étiquetée honnêtement.
- **Troisième admin (Nada)** dans les alertes (Telegram, push, SMS, WhatsApp), sans message en double, et **groupe Telegram** possible : le bot poste chaque commande une fois dans le groupe des admins.

V5 : `docs/RAPPORT-V5.md` (rapport complet : changements, fichiers, base, Telegram, Google Maps, tests, limites) et `docs/DEPLOIEMENT-V5.md` (pas à pas).
Documents V4 : `docs/AUDIT-V4.md`, `docs/DEPLOIEMENT.md`, `docs/MIGRATION-ET-RETOUR-ARRIERE.md`, `docs/NOTIFICATIONS.md`, `docs/RAPPORT-DE-TESTS.md`, `.env.example`.

## 1. Architecture

| Élément | Rôle |
|---|---|
| `index.html` | Toute l'interface (site client, panier, suivi, espace admin), JavaScript sans framework. |
| `api/_core.js` | Règles du menu et calcul des prix, partagés : le serveur s'en sert pour chaque commande, la page en a une copie exacte (entre `CORE:START` et `CORE:END`). |
| `api/_lib.js` | Base de données, migrations du menu, authentification admin, limites de débit. |
| `api/state.js` | `GET` menu public · `PUT` enregistrement du menu (admin) · `PATCH` DISPONIBLE / ÉPUISÉ d'un plat (admin, V4), d'un forfait ou de tous les forfaits (admin, V6.1). |
| `api/orders.js` | `POST` commande (public, prix recalculés, plat épuisé refusé) · `GET` / `PATCH` commandes (admin). Après l'enregistrement : événement `NEW_ORDER_CREATED`. |
| `api/_notify.js` | Service de notifications (V4) : événement central, canaux push / Telegram / SMS / WhatsApp, idempotence, nouveaux essais, historique. |
| `api/notify.js` | Section « Notifications & Alertes » (admin) : état des canaux, destinataires masqués, tests, historique, nouvel essai, appareils push. |
| `api/notify-hook.js` | Accusés de réception signés : Twilio (SMS), WhatsApp (Meta), appareils push. |
| `sw.js`, `manifest.webmanifest` | Service worker des notifications push (enregistré seulement quand un admin active le push) et manifeste (app sur l'écran d'accueil, nécessaire pour le push sur iPhone). |
| `api/forfaits.js` | Forfaits (V6) : `POST` demande (public, prix recalculés par le serveur) · `GET` un forfait (lien du client) ou la liste (admin) · `PATCH` changer / reporter un jour (client avec son lien) · payer / annuler (admin) · `GET ?op=tick` tâche quotidienne. |
| `api/_forfait.js` | Vie d'un forfait (V6) : création, paiement, changements, reports, annulation, et création des commandes du jour (une seule fois par jour, sous verrou). |
| `api/track.js` | Suivi d'une commande par le client (sans nom, téléphone ni position ; l'adresse seulement sur l'appareil qui a commandé), étapes, estimation d'arrivée (V5). |
| `api/_eta.js` | Estimation de livraison (V5) : Geocoding + Routes API de Google côté serveur, repli sans clé. |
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
| `plateli:state:pre-2026-12-v4` | Le menu tel qu'il était juste avant la mise à jour V4 (prix +1 DT, photos), pour un retour arrière. |
| `plateli:state:pre-2026-12-v5` | Le menu juste avant la mise à jour V5 (prix du Beef Melt Bowl, horaires, zones). |
| `plateli:order:PL-xxxx` | V5 ajoute à chaque nouvelle commande : `zone`, `geo` (facultatif), `readyAt`, `dispatchedAt`, `deliveredAt`, `eta`. Les anciennes commandes restent lisibles telles quelles (statuts 0 à 4 inchangés). |
| `plateli:notif:<id>`, `plateli:notif:<id>:<canal>:<admin>` | Une alerte (commande ou test) et chacun de ses envois, avec statut, essais, erreur. |
| `plateli:notifs` | Index des 300 dernières alertes. |
| `plateli:notify-settings` | Canaux activés, noms des admins, numéros ou chats Telegram saisis dans l'admin (jamais de secret). |
| `plateli:push-subs`, `plateli:vapid`, `plateli:notif-secret` | Appareils abonnés au push, clés VAPID générées (si non fournies), secret de signature des accusés. |
| `plateli:lock:*`, `plateli:notif-lock:*`, `plateli:notif-ref:*` | Verrous courts (8–30 s) et correspondance identifiant du fournisseur → envoi. |
| `plateli:order:<id>` | Une commande, avec la copie figée de chaque ligne (nom, prix, options, suppléments, sauce). V6 : une commande d'un jour de forfait porte `forfait` (numéro, jour n/N, date, créneau, différence à encaisser). |
| `plateli:forfait:F-xxxx` | V6 : un forfait (client, zone, créneau, jour de repos, jours avec leurs plats et leurs prix, statut, paiement, historique). |
| `plateli:forfaits`, `plateli:forfaits-live` | V6 : index des forfaits ; forfaits en attente ou en cours (pour la tâche de 08:00). |
| `plateli:forfait-seq`, `plateli:forfait-tick`, `plateli:forfait-done` | V6 : numérotation des forfaits (F-1001…), garde « au plus une fois par minute » de la tâche, dernier moment de la journée traité (après minuit / après 08:00). |
| `plateli:orders` | Index des commandes par date. |
| `plateli:img:<id>` | Photo envoyée depuis l'admin. |
| `plateli:rev:menu`, `plateli:rev:orders` | Numéros de version pour la synchronisation. |
| `plateli:order-seq`, `plateli:rl:*` | Numérotation des commandes, compteurs de limite de débit. |

Il n'y a pas de clés étrangères : les liens (produit → catégorie, produit → ingrédients, produit → groupes d'options) sont vérifiés par le code à chaque lecture. Une commande ne dépend pas du menu : modifier ou supprimer un produit ne change jamais une commande passée.

## 2. Règles du menu (V3, prix V4)

**Prix** en millimes entiers partout (15000 = 15,000 DT), jamais de nombres à virgule pour l'argent.

**Prix d'un plat = prix de base + suppléments choisis + options payantes.** Total de la commande = somme des plats + livraison.

**Suppléments.** Chaque ingrédient d'une recette est **fixe** : le client ne peut ni le retirer, ni en changer la quantité. Seuls les ingrédients marqués « Supplément » dans la recette d'un plat peuvent être ajoutés, par portions définies pour ce plat :

Prix V4 en gras : +1,000 DT sur Bowlita, Slayta et Toasty Toast. Pâtes, Sweet Moments et Drinks : prix inchangés.

| Plat | Prix | Suppléments (quantité · prix) |
|---|---:|---|
| Oriental Green Bowl | **16,000** | Riz jaune 75 g · 2,000 — Poulet grillé 60 g · 3,500 — Avocat ¼ · 2,500 |
| Golden Chicken Bowl | **15,700** | Riz blanc 75 g · 2,000 — Pommes de terre 60 g · 1,000 — Poulet grillé 60 g · 3,500 |
| Triple Egg Power Bowl | **14,500** | Pommes de terre 60 g · 1,000 — Œuf 1 · 0,800 (3 œufs de base) |
| Beef Melt Bowl | **17,000** | Viande hachée 50 g · 5,000 |
| Earthy Balance Bowl | **14,000** | Pommes de terre 60 g · 1,000 — Œuf 1 · 0,800 (2 œufs de base) |
| Creamy Steak Signature | **23,000** | Purée 75 g · 3,000 — Steak à la crème 50 g · 5,000 |
| The Classic Caesar | **13,000** | Laitue 40 g · 0,500 — Poulet grillé 60 g · 3,500 |
| Mediterranean Pasta Bowl | **14,000** | Œuf 1 · 0,800 (1 œuf de base) — Thon 40 g · 1,500 |
| Plateli Signature Salade | **15,200** | Laitue 40 g · 0,500 — Œuf poché 1 · 0,800 — Poulet grillé 60 g · 3,500 |
| Smoky Chicken Toast | **16,000** | Poulet fumé 40 g · 3,500 — Œuf poché 1 · 0,800 — Avocat ¼ · 2,500 |
| Beef Bacon Crush | **18,000** | Beef bacon 25 g · 4,500 — Œuf 1 · 0,800 (1 œuf de base) — Avocat ¼ · 2,500 |
| Avocado Sunrise | **13,000** | Œuf poché 1 · 0,800 — Avocat ¼ · 2,500 (jambon inclus) |
| Ocean Fresh Toast | **15,000** | Œuf poché 1 · 0,800 — Thon 40 g · 1,500 |
| Italian Classic | 14,800 | Viande hachée 50 g · 5,000 |
| Creamy Carbonara | 10,900 | Jambon fumé 30 g · 1,000 — Fromage râpé 30 g · 2,500 (60 g de base) |
| Mushroom Velvet Pasta | 16,500 | Poulet grillé 60 g · 3,500 |

Sweet Moments et Drinks : composition entièrement fixe, aucun supplément. Prix : Tiramisu Dream 10,000 · Fresh Glow Bowl 13,000 (fruits de saison) · Golden Granola Bowl 10,000 · Pancake Paradise 14,000 · Plateli Power Shake 14,000 · Whey Strawberry Vanilla 10,000 · Coca-Cola Zero 2,000 · Sugar-Free Delight 1,700 · Fresh Orange 4,000 · Orange Ginger Boost 5,000. **Ruby Fresh** (jus de grenade) est retiré : invisible et refusé par le serveur, les anciennes commandes restent lisibles.

- Les œufs se comptent à l'unité et l'avocat en portions (½ de base, + ¼ par supplément). Le poids sert seulement au calcul des protéines (1 œuf = 50 g, 1 avocat = 136 g).
- Au plus **3 suppléments par ingrédient** et par plat (réglable dans l'admin, 10 au maximum).
- Le serveur refuse : un ingrédient retiré, un supplément non proposé pour ce plat, un dépassement du maximum, un produit retiré, masqué ou **épuisé** (V4). Le prix envoyé par le navigateur est ignoré.

**Disponibilité (V4).** Chaque plat a un état **DISPONIBLE** (vert) ou **ÉPUISÉ** (rouge), réglé dans admin → « Disponibilité ». Un plat épuisé reste sur le menu, grisé, avec un ruban « ÉPUISÉ » et un bouton désactivé ; il disparaît du « Personnalise ton plat ». S'il est déjà dans un panier, la ligne est marquée « Épuisé pour le moment » et la commande attend qu'il soit retiré. Si un client commande juste au moment où le plat s'épuise, le serveur refuse avec le nom du plat et la raison, le panier se met à jour sans perdre ce que le client a tapé. « Visible / Masqué » (Menu → Produits) reste différent : un plat masqué n'apparaît pas du tout.

**Photos V4.** `img/p/fresh-glow-bowl-v4.webp` et `img/p/tiramisu-dream-v4.webp` sont les photos fournies, simplement recadrées (marges blanches) ; pour le tiramisu, le fond gris clair a été rendu blanc sans toucher un seul pixel de la boîte ni du dessert. Sur le site, leur fond blanc se fond dans la couleur de la carte (`mix-blend-mode: multiply`, champ `blend` du produit) ; en thème sombre elles s'affichent comme une photo encadrée. Remplacer l'une d'elles depuis l'admin désactive ce fondu pour ce plat.

**Sauces d'accompagnement** (3 seulement) : **Sauce Chili** avec tous les bowls Bowlita, **Sauce Motard** avec toutes les salades Slayta, **Sauce fait maison** avec tous les toasts. Elles font partie de la recette (fixes), s'affichent dans la fiche du plat, le panier, le suivi et le détail de la commande côté admin, et sont enregistrées dans chaque commande. La Caesar garde sa sauce César et le Mediterranean sa vinaigrette ; seul le Mushroom Velvet propose le choix sauce blanche ou rosée.

**Choix obligatoires** conservés : riz (Triple Egg, Beef Melt, Earthy), fromage (Beef Melt), maïs ou houmous (Oriental), pain (toasts), cuisson huile ou beurre.

## 3. Migration des données (automatique, sans perte)

Rien à lancer. Détails et retour arrière : `docs/MIGRATION-ET-RETOUR-ARRIERE.md`.

**V5.** À la première lecture du menu après le déploiement, la mise à jour `2026-12-v5` s'applique **une fois** : prix du Beef Melt Bowl **fixé** à 17,000 DT (pas ajouté : s'il vaut déjà 17,000 DT, rien ne change), horaires 09:00 – 00:00 tous les jours, 8 zones de livraison. Aucune autre donnée n'est modifiée ; les commandes existantes ne sont pas touchées. Revenir à la V4 du code (Vercel → Deployments → Instant Rollback) est sans risque : la V4 ignore simplement les nouveaux champs.

**V4 (menu V3 déjà en ligne).** À la première lecture du menu après le déploiement, la mise à jour `2026-12-v4` s'applique **une fois** : +1,000 DT sur chaque plat non supprimé des catégories Bowlita, Slayta et Toasty Toast (y compris un prix que vous auriez changé : 21,500 devient 22,500), nouvelles photos du Fresh Glow Bowl et du Tiramisu Dream. Son identifiant est alors enregistré dans le menu (`patches`) : elle ne peut plus jamais repasser, même si deux visiteurs arrivent à la même seconde (verrou), et l'admin ne peut pas l'effacer. Le menu d'avant est copié dans `plateli:state:pre-2026-12-v4`. Les commandes passées gardent leurs prix.

**Plus ancien.** À la première lecture du menu après la mise en ligne :
- un menu **V1** est remplacé par le menu actuel (copie gardée dans `plateli:state:v1-backup`) ;
- un menu **V2** est mis à jour (copie gardée dans `plateli:state:v2-backup`) : prix, recettes, suppléments, sauces, œufs pochés, jambon, fromage de la carbonara, Ruby Fresh retiré.

Sont conservés : photos, noms, mots-clés, ordre, visibilité, options de chaque plat, packs, réglages, apparence, les produits et catégories que vous avez créés (leurs ingrédients deviennent fixes ; activez des suppléments dans l'admin), et les grammes que le nouveau cahier des charges ne change pas. Les commandes ne sont jamais modifiées.
Les paniers gardés dans les navigateurs avec les anciennes règles ne sont pas repris (nouvelle clé `cart3`).

## 4. Lancer en local

**Le plus simple (Windows)** : double-cliquez sur `TESTER.bat`. Il installe ce qu'il faut la première fois, démarre le site avec une base en mémoire et les SMS / WhatsApp en mode test, puis ouvre le site et l'admin (mot de passe `admin123`). Il n'utilise jamais `.env.local`, donc jamais la vraie base.

```
npm install
npm start          → http://localhost:3000   (admin : /#admin)
```
Le mot de passe admin local est celui du fichier `.env.local` (`ADMIN_PASSWORD=…`, le vôtre). Ce fichier reste sur votre PC : il n'est ni envoyé sur GitHub (`.gitignore`) ni mis en ligne (`.vercelignore`). Sans ce fichier, le mot de passe local est `admin123`.
Sans variables Upstash, les données sont gardées en mémoire et perdues à l'arrêt. **Ne mettez pas les variables de la vraie base dans `.env.local` pour un essai** : la page locale modifierait le vrai menu.
Ouvert directement comme fichier (sans serveur), le site passe en **mode démo** (commandes gardées dans le navigateur).

## 5. Tests

```
npm test                                          → 77 tests, dont 16 V6 / V6.1 (forfaits : offre, Creamy Steak, prix serveur, accès par lien, disponibilité,
                                                     paiement, commandes de 08:00, changements, reports, 22h, annulation, alertes)
python tests/e2e_v6.py URL /tmp/plateli-clock     → V6 dans un vrai navigateur (serveur lancé avec une horloge de test :
                                                     PLATELI_TEST_CLOCK=/tmp/plateli-clock node --import ./tests/clock.mjs dev-server.mjs)
                                                     les 61 autres, prix du 30/12/2026 (dont 19 V5 : espèces, zones, prix, workflow, estimation, 3 admins) : prix de tout le menu, les 3 exemples du cahier des charges,
                                                     suppléments plat par plat, ingrédients fixes, sauces, API complète,
                                                     limites de débit, migrations V1 / V2 / V3 → V4, sauvegarde / restauration,
                                                     mot de passe admin ; V4 : +1 DT appliqué une seule fois, photos,
                                                     DISPONIBLE / ÉPUISÉ et refus serveur, notifications (faux fournisseurs :
                                                     aucun vrai message), idempotence, nouveaux essais, accusés signés, mode test
python tests/e2e_v5.py http://localhost:3000      → V5 dans un vrai navigateur : en-tête bureau/téléphone, espèces, zones, workflow vu par le client
                                                     (serveur neuf, sans clé Google)
python tests/e2e_browser.py http://localhost:3000 → client + deux admins dans un vrai navigateur (Playwright),
                                                     avec ADMIN_PASSWORD = le mot de passe du serveur
                                                     (pour la partie V4, lancer le serveur avec SMS_PROVIDER=mock
                                                     WHATSAPP_PROVIDER=mock ADMIN_PHONE_1=… ADMIN_PHONE_2=…)
```

## 6. Mise en production (Vercel + Upstash)

**Hébergement nécessaire** : un projet Vercel (fichiers statiques + fonctions Node.js 22), une base Upstash Redis reliée au projet, un nom de domaine (facultatif, HTTPS automatique). Il n'y a ni build, ni Docker, ni serveur à gérer. L'offre gratuite Vercel Hobby est réservée à un usage personnel non commercial : pour vendre, passez le projet en **Vercel Pro**.

**Variables d'environnement** (Vercel → Settings → Environment Variables, environnement Production) :

| Variable | Valeur |
|---|---|
| `ADMIN_PASSWORD` | Le mot de passe admin de départ (jamais écrit dans le code ni dans ce fichier). Il sert aussi à récupérer l'accès en cas d'oubli (voir § 8 bis). |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Ajoutées automatiquement quand la base Upstash est reliée au projet (Storage). |
| `ADMIN_PHONE_1`, `ADMIN_PHONE_2` | Les numéros des deux admins (format +216…). Privés : jamais dans le code ni sur le site client. |
| `PUBLIC_URL` | `https://plateli.vercel.app` (ou votre domaine) : liens des alertes, accusés de réception. |
| Canaux d'alerte | Facultatifs : `TELEGRAM_BOT_TOKEN`, `SMS_PROVIDER`…, `WHATSAPP_PROVIDER`… Voir `.env.example` et `docs/NOTIFICATIONS.md`. |

Réglages du projet : Framework Preset « Other », pas de commande de build, Node.js 22.x.

**Déploiement** (PowerShell). D'abord les tests, dans le dossier décompressé (qui n'a pas de `.env.local`) :
```
cd "$HOME\Downloads\PLATELI-V4\plateli"
npm install
npm test
```
Puis la copie vers le dépôt Git relié à Vercel, et l'envoi :
```
robocopy "$HOME\Downloads\PLATELI-V4\plateli" "$HOME\Downloads\PLATELI-v6\plateli" /MIR /XD .git node_modules .vercel backups /XF .env .env.local
cd "$HOME\Downloads\PLATELI-v6\plateli"
git add -A
git commit -m "PLATELI V4"
git push
```
Vercel redéploie tout seul. La mise à jour du menu se fait à la première visite. Vérifiez ensuite la liste de `docs/DEPLOIEMENT.md` (prix, photos, Disponibilité, Notifications & Alertes, une commande test puis son annulation).

**Domaine** : Vercel → Settings → Domains → ajouter le domaine, puis créer chez le registraire l'enregistrement DNS indiqué par Vercel. Le certificat HTTPS est automatique.

**Sécurité en place** : prix recalculés par le serveur ; menu de l'admin validé et nettoyé côté serveur ; mot de passe changé depuis l'admin gardé chiffré (scrypt salé) ; routes admin protégées par jeton signé (HMAC, 12 h) envoyé dans un en-tête (pas de cookie, donc pas de faille CSRF) ; comparaisons de mot de passe et de jeton en temps constant ; limites de débit (8 essais de mot de passe et 30 commandes par adresse et par 10 minutes, 20 recherches de suivi, 12 tests d'alerte par canal et par 10 minutes) ; textes affichés échappés (XSS) ; images limitées à WebP/JPEG/PNG ; pas de SQL (pas d'injection SQL possible) ; aucune origine tierce autorisée (pas de CORS) ; en-têtes de sécurité (Content-Security-Policy, X-Frame-Options, HSTS, nosniff, Referrer-Policy, Permissions-Policy) ; les fichiers de développement (`tests/`, `tools/`, `dev-server.mjs`, `README.md`) ne sont pas mis en ligne (`.vercelignore`) ; aucun secret dans le code ; V4 : identifiants des fournisseurs (Telegram, SMS, WhatsApp) uniquement dans les variables Vercel, jamais affichés ni renvoyés par l'API ; numéros des admins masqués dans l'admin et absents de la page publique ; accusés de réception vérifiés par signature (HMAC) ; verrou sur les enregistrements du menu.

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
- **Alertes des nouvelles commandes** : voir § 8 ter.

## 8 ter. Notifications & Alertes (V4)

Chaque commande, **une fois enregistrée**, déclenche un seul événement `NEW_ORDER_CREATED`. Chaque canal travaille ensuite de son côté : une panne n'en bloque aucun autre, et jamais la commande.

| Canal | Quand l'admin est… | Coût | À faire |
|---|---|---|---|
| Admin en direct (carte, compteur, titre qui clignote) | ouvert, n'importe quelle section | gratuit | rien |
| Son | ouvert ; un premier geste par ouverture (règle des navigateurs) | gratuit | « Activer les notifications sonores » |
| Notification du navigateur | ouvert (même en arrière-plan) | gratuit | « Autoriser » |
| **Push** | **fermé**, téléphone verrouillé compris | gratuit | « Activer les notifications push » sur chaque appareil ; sur iPhone, d'abord « Sur l'écran d'accueil » |
| **Telegram** | fermé | gratuit | créer un bot, `TELEGRAM_BOT_TOKEN`, lier les deux chats |
| SMS | fermé | payant (fournisseur) | compte chez un fournisseur, variables `SMS_*` |
| WhatsApp | fermé | payant par message (Meta) | compte WhatsApp Business, modèle approuvé, variables `WHATSAPP_*` |

- Section **admin → Notifications & Alertes** : état de chaque canal (Actif, Désactivé, Non configuré, Mode test), interrupteur par canal, boutons « Tester » par admin, destinataires (numéros masqués, Telegram lié ou non), appareils push, **historique** des 30 dernières alertes avec le statut de chaque envoi et « Réessayer ».
- **Statuts honnêtes** : « Accepté par le fournisseur » = remis au fournisseur ; « Envoyé · confirmé » = confirmé par Telegram ; « Délivré » / « Lu » seulement avec l'accusé de réception du fournisseur ; « Simulé (test) » = mode test, rien n'est envoyé.
- **Jamais deux fois** : une commande ne peut créer qu'une alerte, et un envoi réussi n'est jamais refait. Échec : 2 essais tout de suite, puis nouveaux essais après 15 s, 1 min, 5 min (4 au total) tant qu'un admin est ouvert ; une erreur définitive (numéro, modèle refusé) n'est pas réessayée en boucle.
- **Pas de doublon sur un appareil** : la notification de la page et la notification push d'une même commande portent la même étiquette, le système n'en garde qu'une ; le son ne joue qu'une fois par commande (puis le rappel toutes les 20 s tant que personne ne l'a ouverte).
- Réglages pas à pas, coûts et choix SMPP / HTTP : `docs/NOTIFICATIONS.md`.

## 9. Synchronisation « temps réel »

Pas de WebSocket sur Vercel : chaque page interroge `/api/pulse` (admin toutes les 3 s, client qui suit une commande ou un forfait toutes les 4 s, autres pages toutes les 15 s ; plus espacé quand l'onglet est caché). Seul ce qui a changé est rechargé. Délai : quelques secondes.
V6 : ce même signal crée aussi, au plus une fois par minute, les commandes du jour des forfaits payés (à partir de 08:00, heure de Tunis) ; la tâche quotidienne de Vercel (`vercel.json`, `crons`) le fait aussi quand personne n'a ouvert le site.

## 10. Limites connues

- **Comptes clients** : il n'y en a pas (commande sans inscription, suivi par lien ou par numéro + téléphone). Seul l'admin se connecte.
- **Sauces Chili et Motard** : pas encore de photo (image commune) ; quantité de départ 20 g et valeurs nutritionnelles estimées, à corriger dans l'admin. Quantité de jambon de l'Avocado Sunrise : 50 g de départ.
- **Photos** sans image dédiée : Sauce Chili, Sauce Motard, sauce rosée, cacahuètes, houmous, mozzarella.
- **Fiches nutritionnelles PDF** : faites avec les recettes V2, à refaire (œufs, fromage, jambon, sauces ont changé).
- **Session admin** : par onglet (fermer l'onglet déconnecte) ; 12 h au maximum.
- **Alertes admin fermé** : par push (iPhone : iOS 16.4 ou plus et app ajoutée à l'écran d'accueil), Telegram, SMS ou WhatsApp, selon les canaux configurés. Les nouveaux essais automatiques ont lieu quand une nouvelle commande arrive ou qu'un admin est ouvert (pas de tâche planifiée sur l'offre Vercel gratuite).
- **Photo du Tiramisu** : la boîte porte le texte imprimé « Taste the Lagers » et une rondelle de citron vert ; l'image a été gardée telle quelle comme demandé.
- **Historique** : l'admin charge les 300 commandes les plus récentes.

# PLATELI V2

Site de commande de plats protéinés (site client + espace admin + API), hébergé sur Vercel avec une base Upstash Redis.
La V2 garde le design de la V1 et ajoute : le nouveau menu, les choix obligatoires (cuisson, pain, sauce), la personnalisation au gramme avec prix calculé par le serveur, l'admin complet (CRUD), la synchronisation quasi temps réel et les notifications de commande.

## 1. Ce qui est fait

**Menu (site client)**: sections dans l'ordre du site, de Bowlita à Drinks :
- **Bowlita** : 6 bowls (Oriental Green, Golden Chicken, Triple Egg Power, Beef Melt, Earthy Balance, Creamy Steak Signature), avec leurs mots-clés (ex. « Fresh • Oriental • Protein ») ;
- **Slayta** : 3 salades (The Classic Caesar, Mediterranean Pasta Bowl, Plateli Signature Salade) ;
- **Toasty Toast**, **Pâtes & Pasta**, **Sweet Moments** ;
- « Personnalise ton plat », Packs (visible quand un pack existe), puis **Nos drinks**.

27 produits au total, avec leurs ingrédients, sans ajout ni changement de recette.

**Choix obligatoires, plat par plat**
- Cuisson huile d'olive / beurre : toasts, Classic Caesar, Plateli Signature Bowl, les 3 pâtes. Ce réglage se fait produit par produit dans l'admin.
- Pain céréales / pain tourte : les 4 toasts.
- Sauce blanche / rosée : Mushroom Velvet Pasta.
- Riz blanc parfumé / riz jaune oriental, avec leur photo : Triple Egg Power Bowl et Earthy Balance Bowl (les bowls aux œufs), ainsi que Beef Melt Bowl (« riz au choix »).
- Maïs / houmous : Oriental Green Bowl. Mozzarella / gruyère : Beef Melt Bowl.
- Cuisson huile d'olive / beurre : aussi les 6 bowls.
- Sans le choix, le bouton « Ajouter » refuse et indique ce qu'il manque (le serveur refuse aussi).
- Chaque ligne du panier garde ses propres choix : 3 plats peuvent avoir 3 cuissons différentes.

**« Personnalise ton plat » en 3 étapes** : 1. choisir sa base parmi nos sections (Bowls, Salades, Toasts, Pâtes, Desserts) ; 2. choisir le plat ; 3. le faire à sa façon (choix obligatoires et grammes). Le bouton de chaque affiche (« Personnalise ton toast »…) ouvre directement la bonne catégorie. Le « type de plat » affiché sur l'étape 1 se règle dans chaque catégorie de l'admin.

**Personnalisation au gramme**: composition fixe définie par le restaurant. Pour chaque ingrédient, le client peut :
- le retirer, sans baisse du prix ;
- l'augmenter par pas, chaque pas ajoutant son prix ;
- dans la limite d'un maximum.

Il voit la quantité de base, la quantité ajoutée et le prix final avant d'ajouter au panier. On peut l'activer ou la désactiver produit par produit.

**Commande** : le serveur recalcule chaque ligne à partir du menu en vigueur (prix envoyés par le navigateur ignorés) et enregistre une **photo** de la ligne : nom, catégorie, prix de base, options choisies, ingrédients retirés, grammes ajoutés et leur prix, prix final, quantité.

**Suivi client** : 5 statuts (Reçue, En préparation, En route, Livrée, Annulée), barre de progression, description de l'étape. La page se met à jour seule. Un bandeau prévient le client à chaque changement, même s'il est sur une autre page du site. En option, une notification du navigateur s'affiche si le client l'autorise.

**Admin**
- **Vue d'ensemble** : commandes du jour, chiffre d'affaires, panier moyen, en cours, annulées. Les commandes annulées ne sont pas comptées.
- **Commandes** : tableau Reçue → En préparation → En route → Livrée, détail complet (pain, cuisson, sauce, grammes ajoutés et leur prix, ingrédients retirés), changement de statut, annulation (avec confirmation), archivage, onglet Annulées, historique avec recherche.
- **Notification de nouvelle commande** :
  - une carte qui reste affichée jusqu'à « OK » ou « Voir » (numéro, montant, client, articles), un compteur sur « Commandes » et un son si le navigateur l'autorise ;
  - en option, une notification du navigateur ;
  - une seule alerte par commande sur chaque appareil ; la carte disparaît sur tous les appareils une fois la commande vue.
- **Menu** : CRUD de tout le menu, sans toucher au code.
  - Catégories : nom, image, ordre, présentation, visible/masquée.
  - Produits : nom, description, prix, photo, catégorie, dispo, options demandées, recette en grammes, valeurs nutritionnelles.
  - Ingrédients : bibliothèque d'images, pas, prix par pas, maximum, dispo/épuisé.
  - Options : groupes obligatoires ou facultatifs et leurs choix.
  - Packs.
- **Apparence** et **Paramètres** : inchangés par rapport à la V1.

**Bibliothèque d'images d'ingrédients** : une pastille ronde par ingrédient, stockée une seule fois et réutilisée dans toutes les recettes et options. 70 pastilles viennent des photos fournies (riz blanc et riz jaune, whey, vanille et tiramisu compris). Le gruyère reprend la photo du fromage râpé. Sauce rosée, Cacahuètes, Houmous et Mozzarella affichent l'image de remplacement commune en attendant une photo. Depuis l'admin, la photo d'un ingrédient s'ajoute, se remplace ou se retire ; une photo envoyée est mise automatiquement au format pastille. Les photos des produits sont distinctes de celles des ingrédients.

**Suppressions sans perte** : supprimer une catégorie, un produit, un ingrédient, un groupe ou un pack les cache (suppression douce, restaurable via « Voir les éléments supprimés »). Les commandes ne sont jamais effacées : annuler garde la commande avec le statut Annulée, archiver la retire seulement du tableau.
- Catégorie masquée ou supprimée → ses produits disparaissent du site.
- Produit masqué → il disparaît.
- Ingrédient épuisé → il n'est plus proposé (et le produit devient indisponible s'il est fixe dans la recette).
- Choix d'option épuisé → il est grisé.

## 2. Fichiers

| Fichier | Statut |
|---|---|
| `index.html` | modifié : même CSS et même mise en page, nouvelles sections générées depuis les catégories, panneau de personnalisation (même composant que le panier), admin étendu |
| `api/_core.js` | **nouveau** : menu par défaut, règles du menu, calcul des prix, photo des lignes de commande. Une copie identique est dans `index.html` |
| `api/_lib.js` | modifié : chargement du menu V2 et migration, numéros de version (menu / commandes) |
| `api/state.js` | modifié : menu V2, validation et nettoyage côté serveur, contrôle des modifications simultanées |
| `api/orders.js` | modifié : prix calculés par le serveur, statut Annulée, archivage, « vue » par l'admin, historique des statuts |
| `api/track.js` | modifié : renvoie l'historique des statuts |
| `api/image.js` | modifié : suppression d'une photo envoyée |
| `api/pulse.js` | **nouveau** : signal de synchronisation (voir § 6) |
| `api/_defaults.js` | supprimé (remplacé par `api/_core.js`) |
| `img/i/` | **nouveau** : bibliothèque d'images d'ingrédients |
| `img/p/` | **nouveau** : photos des produits (assiettes détourées en entier + photos de couverture des toasts) |
| `img/*.webp`, `img/*.jpg` | anciennes images V1 retirées (seule `img/hero.jpg` reste) |
| `tools/sync-core.mjs` | **nouveau** : recopie `api/_core.js` dans `index.html` |
| `tests/*.test.mjs`, `tests/e2e_browser.py` | **nouveaux** : tests |
| `package.json` | version 2.0.0, Node 22.x, scripts `test` et `sync-core` |

## 3. Migration des données

Il n'y a rien à lancer. À la première lecture, l'ancien menu V1 enregistré dans Redis (`plateli:state`) est remplacé par le menu V2. L'ancien est gardé tel quel dans `plateli:state:v1-backup`, une seule fois. Les frais de livraison, les horaires et l'apparence sont conservés.
Les commandes V1 (`plateli:order:*`) ne sont pas modifiées. Elles restent lisibles dans l'admin et le suivi avec leur nom, leurs quantités et leurs prix d'origine.
Nouvelles clés Redis : `plateli:rev:menu` et `plateli:rev:orders`, deux compteurs utilisés par la synchronisation.

## 4. Lancer en local

```
npm install
npm start          → http://localhost:3000   (admin : /#admin, mot de passe local admin123)
```
Sans variables Upstash, les données sont gardées en mémoire et perdues à l'arrêt. Pour utiliser votre vraie base, mettez ses variables dans `.env.local`.
Ouvert directement comme fichier (sans serveur), le site passe en **mode démo** : les commandes restent dans le navigateur et les onglets ouverts se synchronisent entre eux.

## 5. Variables d'environnement

Aucune nouvelle variable. Les mêmes qu'en V1 :
- `ADMIN_PASSWORD` : mot de passe de l'espace admin ;
- `KV_REST_API_URL` et `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_URL` / `_TOKEN`) : ajoutées par l'intégration Upstash.

## 6. Synchronisation « temps réel »

Vercel n'héberge pas de serveur WebSocket / Socket.IO permanent. La V2 utilise donc un **signal léger** :
- `GET /api/pulse` renvoie deux numéros de version : `m` pour le menu, `o` pour les commandes.
- La réponse est mise en cache 3 secondes par le CDN de Vercel : même avec beaucoup de visiteurs, la base est lue au plus une fois toutes les 3 s.

Chaque page interroge ce signal régulièrement :

| Page | Onglet visible | Onglet caché |
|---|---|---|
| Admin | toutes les 3 s | 15 s |
| Client qui suit une commande | toutes les 4 s | 30 s |
| Autres pages client | toutes les 15 s | 30 s |

Seul ce qui a changé est rechargé : le menu (les sections se redessinent, le panier se revérifie) ou les commandes (tableau, compteurs, chiffre d'affaires, suivi). Il n'y a jamais de rechargement complet de la page.
En cas de coupure, la page réessaie de plus en plus espacé (2 s, 4 s, 8 s… jusqu'à 30 s). L'admin affiche « Reconnexion… » puis tout se resynchronise au retour du réseau.
Le délai est donc de quelques secondes, pas instantané. Pour de l'instantané, on peut brancher plus tard un service de diffusion (Ably, Pusher) sur ce même signal.

**Coût estimé** : avec l'admin ouvert 12 h par jour, environ 260 000 lectures Redis et autant d'appels de fonction par mois (équivalent à la V1). C'est dans le gratuit Upstash (500 000 commandes/mois) et Vercel Hobby (1 000 000 d'appels). Si le trafic grandit, Upstash coûte 0,20 $ les 100 000 commandes. Rappel : l'offre Vercel Hobby est réservée à un usage non commercial.

## 7. Gérer le menu (admin → Menu)

- **Catégories** : l'ordre (↑ ↓) est l'ordre des sections et du menu du site. « Modifier » permet de changer le nom, le nom court, le type de plat (étape 1 de « Personnalise ton plat »), le sous-titre, le texte et la présentation (affiche Bowlita / Slayta / Toasty / Menu Pâtes / Sweet / Drinks / grille simple). Pour changer l'image, touchez la vignette.
- **Produits** : le prix se modifie directement dans la liste. « Modifier » ouvre :
  - la photo, la photo de couverture et les mots-clés affichés sous le nom ;
  - les choix demandés (cocher Cuisson, Pain, Sauce…) ;
  - « Le client peut retirer ou ajouter des grammes » ;
  - la recette en grammes : ingrédient, grammes de base, pas, prix par pas, maximum, Retirable / Fixe. Grammes = 0 : l'ingrédient est proposé seulement en supplément.

  Un produit sans prix ne peut pas être commandé.
- **Ingrédients** : photo (pastille), pas par défaut, prix par pas, maximum, protéines et kcal pour 100 g, Dispo / Épuisé, nombre d'utilisations.
- **Options** : groupes (Cuisson, Pain, Sauce…) Obligatoire / Facultatif, et leurs choix. Pour chaque choix : nom, ingrédient lié (photo et stock), grammes, supplément éventuel.
- **Packs** : nom, prix, couleur et plats du pack. Les choix obligatoires de chaque plat sont demandés au client.

## 8. Prix des ingrédients

```
prix d'une ligne = prix de base du produit
                 + Σ (portions ajoutées × prix par portion)
                 + Σ (supplément des options choisies)
total = Σ (prix d'une ligne × quantité) + frais de livraison
```
- Pas, prix par pas et maximum viennent de l'ingrédient. La recette d'un produit peut les remplacer.
- Retirer un ingrédient ne fait jamais baisser le prix. Un ingrédient épuisé et retirable est retiré d'office, sans remise.
- Exemple, Golden Granola Bowl (10 DT) : granola 40 g, pas de 20 g à 2 DT, max 100 g. Avec +20 g de granola, le bol passe à 12 DT ; retirer le miel le laisse à 12 DT.
- Le navigateur affiche le même calcul (même code), mais **seul le calcul du serveur compte** à la commande.

## 9. Tests

```
npm test                                         → 17 tests (règles de prix, API complète, migration V1 → V2)
npm start   puis   python tests/e2e_browser.py http://localhost:3000
                                                 → parcours navigateur client + admin dans deux fenêtres
```
Le test navigateur demande Python et Playwright (`pip install playwright` puis `playwright install chromium`). Il vérifie :
- choix obligatoires (pain, cuisson, sauce, riz avec ses deux photos) et prix au gramme ;
- « Personnalise ton plat » par catégorie puis par plat ;
- panier, commande et notification admin ;
- détail de la commande et changement de statut reçu par le client sans recharger ;
- annulation ;
- catégorie masquée qui disparaît du site ouvert ;
- ingrédient épuisé et création d'une catégorie et d'un produit.

Tous ces tests passent sur cette version.

## 10. Limites connues

- **Prix et grammes provisoires** : seul le Golden Granola Bowl (10 DT) avait un prix. Les autres prix (dont les 6 bowls), les grammes de base, les pas et les prix des portions sont des valeurs de départ, à ajuster dans l'admin. Les protéines et calories affichées en dépendent (valeurs indicatives).
- **Choix ajoutés à valider** : riz, fromage et maïs/houmous sont obligatoires ; la cuisson huile/beurre est demandée pour les 6 bowls. La description du Triple Egg Power Bowl dit « riz au choix (blanc parfumé ou jaune oriental) » au lieu de « riz blanc parfumé », pour coller au choix du riz. Tout se change dans l'admin.
- **Photos** :
  - pas de photo pour sauce rosée, cacahuètes, houmous et mozzarella (image commune en attendant) ;
  - les photos de toasts montrent des œufs pochés alors que la recette dit « brouillés » ;
  - le Pancake Paradise montre de la sauce chocolat et des pistaches, qui ne font pas partie de la recette ;
  - certaines photos de bowls montrent des éléments absents de la description (pignons, pois chiches, champignons dans la sauce du steak…).
- **Synchronisation** : quelques secondes de délai (voir § 6), pas de WebSocket.
- **Son** : il ne se joue qu'après un premier geste dans l'espace admin (règle des navigateurs). Le test automatique vérifie la notification visuelle, pas le son.
- **Historique** : l'admin charge les 300 commandes les plus récentes.
- **Prise en compte** : les modifications du menu et les commandes de deux admins en même temps sont protégées (un enregistrement fait sur une version périmée du menu est refusé, puis la page se recharge).

## Mise en ligne (PowerShell, dossier du dépôt GitHub)

```
robocopy "$HOME\Downloads\PLATELI-V2\plateli" "$HOME\Downloads\PLATELI-v6\plateli" /MIR /XD .git node_modules .vercel /XF .env .env.local
cd "$HOME\Downloads\PLATELI-v6\plateli"
git add -A
git commit -m "PLATELI V2"
git push
```
Vercel redéploie tout seul après le push. Il n'y a ni variable à ajouter ni migration à lancer.

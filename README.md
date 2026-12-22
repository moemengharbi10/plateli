# PLATELI — site de commande

Site client (Bowlita, Toasty Toast, Pâtes & Pasta, Compose ton plat, Packs, Drinks, panier, suivi de livraison) et espace admin (commandes, menu, apparence, paramètres), dans un seul fichier `index.html` avec ses images dans `img/`.

## Lancer le site

### Option 1 : le plus simple
Double-cliquez sur `index.html`. Le site s'ouvre dans votre navigateur (Chrome ou Edge conseillé).
Les polices viennent de Google Fonts : gardez une connexion internet pour avoir le bon style.

### Option 2 : avec un petit serveur local (conseillé)
Ouvrez un terminal dans ce dossier, puis :

- **Avec Node.js** (comme pour QOFFI) :
  ```
  npm start
  ```
  puis ouvrez http://localhost:3000

- **Avec Python** :
  ```
  python -m http.server 3000
  ```
  puis ouvrez http://localhost:3000

## Les pages
- Site client : http://localhost:3000
- Suivi de commande : http://localhost:3000/#suivi
- Espace admin : http://localhost:3000/#admin (lien « Espace admin » en bas du site)

## Bon à savoir
- C'est une maquette : le menu, l'apparence et les commandes sont enregistrés dans le navigateur (localStorage).
  Une commande passée sur un téléphone n'apparaît pas dans l'admin d'un autre ordinateur.
  Pour un vrai lancement, il faut un serveur et une base de données (comme QOFFI en Next.js).
- Remettre le site à zéro : Admin → Menu → « Revenir au menu de départ », et Admin → Paramètres → « Effacer toutes les commandes ».
- Nutrition : chaque ingrédient a une portion en grammes (poids cuit) et ses protéines pour 100 g
  (valeurs usuelles des tables USDA et Ciqual). Les protéines et calories des plats se calculent toutes seules.
  Vous pouvez ajuster portion et protéines dans Admin → Menu → Ingrédients et sauces.
- Photos : riz, maïs, mozzarella, gruyère et parmesan sont des illustrations, et les photos de bowls, toasts et pâtes viennent d'affiches d'inspiration ; remplacez-les par vos propres photos
  dans Admin → Menu (touchez l'image). Les photos de concombre, champignons et oignon vert ont des filigranes :
  à remplacer avant le lancement.

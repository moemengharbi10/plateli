# PLATELI — site de commande (Vercel)

Site client (Bowlita, Toasty Toast, Pâtes & Pasta, Compose ton plat, Packs, Drinks, panier, suivi de livraison),
espace admin protégé par mot de passe, et API qui enregistre les commandes dans une base de données.

```
index.html        le site (client + admin)
img/              les photos
api/              le serveur (fonctions Vercel)
  state.js        menu, apparence et paramètres
  orders.js       passer une commande / liste et statut des commandes (admin)
  track.js        suivi d'une commande par le client
  login.js        connexion admin
  image.js        photos envoyées depuis l'admin
  _lib.js         code commun (base de données, prix, sécurité)
  _defaults.js    menu de départ (le même que dans index.html)
dev-server.mjs    serveur pour tester sur ton ordinateur
```

## Ce que fait le serveur
- Les commandes de tous les clients arrivent dans **Admin → Commandes**, mises à jour toutes les 10 secondes.
- Les **prix sont recalculés par le serveur** : un client ne peut pas modifier le prix dans son navigateur.
- Le client suit sa commande en direct ; depuis un autre appareil, il la retrouve avec son numéro + son téléphone.
  Le suivi n'affiche jamais le nom, le téléphone ni l'adresse.
- L'admin est protégé par le mot de passe `ADMIN_PASSWORD` (session de 12 h).
- Anti-abus : 8 commandes max par 10 min et par connexion, 8 essais de mot de passe max par 10 min.
- Menu, prix, apparence, frais de livraison et photos modifiés dans l'admin sont visibles par tous les visiteurs.

---

## Déployer sur Vercel (environ 10 minutes)

### 1. Mettre le code sur GitHub
Copie ce dossier dans ton dépôt `plateli` puis, dans PowerShell, depuis ce dossier :
```powershell
git add -A
git commit -m "PLATELI v8 : serveur, commandes en ligne, admin protégé"
git push
```

### 2. Créer le projet Vercel
1. Va sur https://vercel.com et connecte-toi avec ton compte GitHub.
2. **Add New… → Project**, choisis le dépôt **plateli** → **Import**.
3. **Framework Preset : Other**. Ne change rien d'autre → **Deploy**.

### 3. Ajouter la base de données (Upstash Redis)
1. Dans le projet Vercel : onglet **Storage** (ou **Integrations → Marketplace**) → **Upstash** → **Redis** → **Create**.
2. Choisis une région proche (Europe, par ex. Francfort) et l'offre gratuite pour commencer.
3. **Connect Project** → sélectionne `plateli` et coche tous les environnements.
   Vercel ajoute tout seul les variables `KV_REST_API_URL` et `KV_REST_API_TOKEN`.

### 4. Choisir le mot de passe admin
**Settings → Environment Variables → Add** :
- Key : `ADMIN_PASSWORD`
- Value : un mot de passe long, que toi seul connais (12 caractères ou plus)
- Environnements : Production et Preview → **Save**

### 5. Redéployer
Onglet **Deployments** → sur le dernier déploiement : **⋯ → Redeploy**.
(Les variables ne sont prises en compte qu'après un nouveau déploiement.)

### 6. Vérifier
1. Ouvre l'adresse du site (`https://plateli-xxxx.vercel.app`). Le bandeau « Mode démo » ne doit **pas** apparaître.
2. Passe une commande test.
3. Ouvre `/#admin`, connecte-toi : la commande est dans **Commandes**. Fais-la avancer jusqu'à « Livrée ».
4. Sur le téléphone, la page de suivi suit les étapes.

Un bandeau rouge « Service momentanément indisponible » veut dire que la base Upstash n'est pas connectée
ou que le projet n'a pas été redéployé après l'avoir connectée (étapes 3 et 5).

### 7. Ton propre nom de domaine (facultatif)
**Settings → Domains → Add** (par ex. `plateli.tn`), puis suis les instructions DNS de Vercel.

Chaque `git push` sur GitHub redéploie automatiquement le site.

---

## Tester sur ton ordinateur
```powershell
npm install
npm start
```
Ouvre http://localhost:3000 — admin : http://localhost:3000/#admin, mot de passe local `admin123`.
Sans base configurée, les commandes sont gardées en mémoire et effacées quand tu arrêtes le serveur.
Pour tester avec ta vraie base : `npx vercel env pull .env.local` puis `npm start`.

En ouvrant `index.html` directement (double-clic), le site passe en **mode démo** : tout fonctionne,
mais les commandes restent dans le navigateur.

## Avant d'ouvrir au public
- **Offre Vercel** : l'offre gratuite Hobby est réservée à un usage personnel et non commercial.
  Un site qui vend des repas doit passer à l'offre **Pro** avant de prendre de vraies commandes.
- **Photos** : celles des bowls, toasts et pâtes viennent d'affiches d'inspiration, et les photos de concombre,
  champignons et oignon vert portent des filigranes de banques d'images. Remplace-les par tes propres photos
  (Admin → Menu, touche la photo) avant le lancement.
- **Données des clients** : le site enregistre nom, téléphone et adresse pour la livraison.
  Ajoute une courte mention de confidentialité et ne garde que ce qui est utile.
- **Nutrition** : protéines et calories sont calculées d'après les tables USDA / Ciqual ; pèse tes vraies portions
  et ajuste-les dans Admin → Menu → Ingrédients.
- Si tu changes le menu de départ dans `index.html`, mets aussi à jour `api/_defaults.js`
  (ou modifie simplement le menu depuis l'admin, c'est enregistré dans la base).

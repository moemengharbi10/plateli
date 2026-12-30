# Déployer PLATELI V6.1 (forfaits) — pas à pas

Rien n'est déployé tant que vous ne poussez pas le code. Tester d'abord en local (§ 1 à 4), puis déployer (§ 5 à 7).
**Aucune variable Vercel n'est obligatoire** pour la V6 : vos variables actuelles (mot de passe, base Upstash, Telegram, numéros des 3 admins, `PUBLIC_URL`) restent telles quelles.

## 1. Extraire le ZIP
Clic droit sur `PLATELI V6.1.zip` → « Extraire tout… ». Vous obtenez un dossier `plateli`.

## 2. Lancer en local
Double-cliquez sur `TESTER.bat` (base en mémoire, SMS / WhatsApp simulés, jamais la vraie base). Il ouvre :
- site : http://localhost:3000
- admin : http://localhost:3000/#admin — mot de passe `admin123`

Les prix du test local sont ceux du site en ligne au 30/12/2026 ; en ligne, le site garde toujours les prix de votre admin.

## 3. Tester (10 minutes)
1. Site → lien **Forfaits** : 6 cartes (design des packs), pastilles « Une seule livraison par jour, même avec 3 plats » et « Paiement avant le début du forfait ».
2. **SOLO Semaine** → « Composer mon forfait » : le Creamy Steak Signature est dans la liste. Fermez. **DUO Semaine** : il n'y est pas.
3. DUO Semaine : choisissez 2 plats pour le jour 1 → « Copier ce jour sur les 6 jours » → le total s'affiche (« À payer avant le début », « Tu économises »). Remplissez nom, téléphone, zone, adresse → **Envoyer**.
4. Page « Mon forfait » : « En attente de paiement ». Essayez « Changer » sur un jour (le total suit) et « Reporter ».
5. Admin → **Forfaits** (badge 1) → « Détails » → **« Paiement reçu »** → le forfait passe « En cours » ; la page du client change seule.
6. Le premier jour, à partir de 08:00, la commande arrive dans **Commandes** avec « Forfait F-1001 · jour 1/6 » et « Payé (forfait) » (en local, il faudrait attendre demain 08:00 ; le test automatique `tests/e2e_v6.py` avance l'horloge pour le vérifier).
7. Paramètres → « Forfaits affichés sur le site » : décochez → Enregistrer → la section disparaît du site ; recochez.
8. **V6.1** — Admin → **Disponibilité** : en haut, la cascade des forfaits. Passez « DUO Semaine » en INDISPONIBLE → sur le site, la carte est grisée avec « Pas disponible pour le moment ». « AFFICHÉS » → « MASQUÉS » cache toute la section. Remettez tout comme avant.
9. **V6.1** — En haut du site, il n'y a plus de lien « Personnalise » ; le bouton « Personnalise ton plat » de l'accueil est toujours là.

Tests automatiques : `npm test` (77 tests). Tests navigateur : voir `README.md` § 5.

## 4. Sauvegarde (conseillée)
Avant de déployer : `npm run backup` dans votre dossier git (copie de la base dans `backups/`, jamais envoyée sur GitHub). La V6 ne modifie ni le menu ni les commandes existantes ; elle ajoute seulement des clés.

## 5. Déployer
Dans votre dossier git (`Downloads\PLATELI-v6\plateli`), PowerShell :
```
git pull
```
Copiez le contenu du dossier `plateli` du ZIP **par-dessus** (gardez votre `.env.local`, `node_modules` et le dossier `.git`), puis :
```
git add -A
git commit -m "PLATELI V6.1 : forfaits semaine / mois, disponibilité des forfaits dans l'admin"
git push
```
Vercel construit tout seul (1 à 2 minutes) : Deployments → la ligne doit passer à **Ready**.
Vercel lit la tâche quotidienne de `vercel.json` (Settings → Cron Jobs : `/api/forfaits?op=tick`, `5 7 * * *`). Elle est autorisée sur l'offre Hobby (une fois par jour).

## 6. Facultatif : `CRON_SECRET`
Sans lui, tout fonctionne (la tâche est limitée comme un visiteur, sans risque). Avec lui, l'appel de Vercel passe en priorité.
Vercel → projet **plateli** → Settings → Environment Variables → Production → `CRON_SECRET` = une longue suite aléatoire (type Sensitive) → Redeploy. Ne l'écrivez dans aucun fichier du projet (le dépôt GitHub est public).

## 7. Vérifier en ligne
1. https://plateli.vercel.app → Forfaits : les prix par jour sont calculés avec vos prix actuels ; les plats ÉPUISÉS sont grisés dans la composition.
2. Si vous voulez un essai réel : envoyez un forfait marqué TEST (nom « TEST »), vérifiez l'alerte « 🧾 Nouveau forfait » dans le groupe Telegram, puis **Admin → Forfaits → Annuler** (ne cliquez pas « Paiement reçu » : il créerait de vraies commandes à 08:00).
3. Pour cacher les forfaits le temps de préparer vos affiches : Paramètres → décocher « Forfaits affichés sur le site ».

## 8. Retour arrière
Vercel → Deployments → le déploiement V5 → « Instant Rollback ». Les commandes ne sont pas touchées. Les forfaits payés ne créeraient plus leurs commandes du jour : à reprendre à la main (ou redéployer la V6).

# Déployer PLATELI V5 — pas à pas

Rien n'est déployé tant que vous ne poussez pas le code. Tester d'abord en local (§ 1 à 6), puis déployer (§ 7 à 10).

## 1. Extraire le ZIP
Clic droit sur `PLATELI V5.zip` → « Extraire tout… ». Vous obtenez un dossier `plateli`.

## 2. Installer
Il faut Node.js 22. Le plus simple sous Windows : double-cliquez sur `TESTER.bat` (il installe tout la première fois).
En ligne de commande, dans le dossier `plateli` :
```
npm install
```

## 3. Variables d'environnement
- **Pour le test local : rien à faire.** `TESTER.bat` utilise une base en mémoire, des SMS / WhatsApp simulés, 3 numéros d'admin de test et pas de clé Google ; il ne lit jamais `.env.local`, donc ne touche jamais la vraie base.
- La liste complète, sans aucune vraie valeur, est dans `.env.example`.

## 4. Base de données
Aucune commande à lancer : la mise à jour `2026-12-v5` s'applique toute seule, une seule fois, au premier chargement du menu (prix du Beef Melt Bowl fixé à 17,000 DT, horaires, zones). Le menu d'avant est copié dans `plateli:state:pre-2026-12-v5`. Les commandes ne sont pas modifiées.
Conseillé avant le déploiement : `npm run backup` (copie de la base dans `backups/`, jamais envoyée sur GitHub).

## 5. Lancer en local
`TESTER.bat` (ou `npm start`) puis :
- site : http://localhost:3000
- admin : http://localhost:3000/#admin — mot de passe `admin123`

## 6. Tester (10 minutes)
1. En haut du site : « 09:00 – 00:00 | Ouvert tous les jours » au-dessus du logo. Rétrécissez la fenêtre (ou ouvrez sur le téléphone, même Wi-Fi : `http://<ip-du-pc>:3000`).
2. Ajoutez un Beef Melt Bowl : 17,000 DT ; panier : 19,000 DT avec la livraison ; plus de choix « Carte » ; zone obligatoire.
3. Commandez. Gardez la page de suivi ouverte.
4. Dans l'admin, onglet Commandes : « Passer à : En préparation » → la page client change seule.
5. « Commande prête — Envoyer le livreur » → la fenêtre s'ouvre (« Pas d'estimation Google Maps » en local : normal) → choisissez « 15–20 min » → « Confirmer le départ du livreur » → le client voit « En route », « ~18 min », l'heure d'arrivée, départ et destination.
6. « Marquer comme livrée » → « Livrée », toutes les étapes cochées.
7. Paramètres : horaires et zones ; Notifications & Alertes : 3 destinataires, dont Nada.
Tests automatiques : `npm test` (61 tests). Tests navigateur : voir `README.md`.

## 7. Variables à ajouter dans Vercel (avec votre accord)
Vercel → projet **plateli** → Settings → Environment Variables → Production :

| Variable | Valeur | Type |
|---|---|---|
| `ADMIN_PHONE_3` | le numéro de Nada, format `+216XXXXXXXX` | Sensitive / Secret |
| `GOOGLE_MAPS_API_KEY` | (facultatif) la clé créée au § 9 | Sensitive / Secret |

Ne mettez jamais ces valeurs dans un fichier du projet : le dépôt GitHub est public. Les autres variables (mot de passe, Telegram, `ADMIN_PHONE_1`, `ADMIN_PHONE_2`, `PUBLIC_URL`, base Upstash) restent comme elles sont.

## 8. Déployer
Dans votre dossier git (`Downloads\PLATELI-v6\plateli`), PowerShell :
```
git pull
```
Copiez le contenu du dossier `plateli` du ZIP **par-dessus** (gardez votre `.env.local` et `node_modules`), puis :
```
git add -A
git commit -m "PLATELI V5 : espèces, zones, horaires, suivi de livraison, 3e admin"
git push
```
Vercel construit tout seul (1 à 2 minutes) : Deployments → la ligne doit passer à **Ready**.
Puis ouvrez https://plateli.vercel.app : vérifiez l'en-tête, le panier (espèces, zones) et l'admin.

**Avec le groupe Telegram « PLATELI Alertes »** (vous, Fk Nour, Nada et le bot) : Admin → Notifications & Alertes → « Rechercher les chats » → « Utiliser ce groupe pour les alertes » → « Tester · groupe ». Chaque commande est alors postée une fois dans le groupe.

**Ou, sans groupe, Nada en chat privé une fois la V5 en ligne :**
1. Sur son téléphone : ouvrir https://t.me/plateli_alertes_bot → « Démarrer ».
2. Admin → Notifications & Alertes → « Rechercher les chats » → sur sa ligne : « C'est Nada ».
3. « Tester · Nada » sur la carte Telegram : le résultat doit être « Envoyé · confirmé ».

## 9. Google Maps (facultatif, pour l'estimation automatique)
1. https://console.cloud.google.com → nouveau projet « PLATELI ».
2. Facturation : associer un compte de facturation (Google l'exige ; les volumes de PLATELI restent en général dans les quotas gratuits mensuels, voir RAPPORT-V5.md § 2).
3. APIs & Services → Library : activer **Routes API** et **Geocoding API** (rien d'autre).
4. APIs & Services → Credentials → Create credentials → API key.
5. Restreindre la clé : *API restrictions* → seulement Routes API et Geocoding API. (La restriction par adresse IP, recommandée par Google pour un serveur, n'est pas possible sur l'offre Hobby de Vercel : ses fonctions n'ont pas d'adresse IP fixe.)
6. Quotas (APIs & Services → chaque API → Quotas) : plafonner par jour (par exemple 300 requêtes), et créer une alerte de budget dans Billing.
7. Copier la clé dans Vercel (`GOOGLE_MAPS_API_KEY`, secret) → Redeploy.
8. Test : dans l'admin, « Envoyer le livreur » sur une commande : l'encadré doit afficher « Google Maps · itinéraire deux-roues (bêta) · trafic actuel ».

## 10. Retour arrière
- Code : Vercel → Deployments → le déploiement V4 → « Instant Rollback ». Sans risque : la V4 ignore les nouveaux champs (statuts inchangés).
- Données : rien à faire en général (le prix était déjà 17,000 DT ; horaires et zones se changent dans Paramètres). Pour remettre exactement le menu d'avant : `npm run restore -- backups\<fichier>.json --yes` avec la sauvegarde faite au § 4 (le menu juste avant la mise à jour est aussi gardé dans la base sous `plateli:state:pre-2026-12-v5`).

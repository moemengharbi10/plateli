# Déployer PLATELI V4 (Vercel + Upstash)

Même hébergement que la V3 : projet Vercel « plateli » relié au dépôt GitHub, base Upstash Redis reliée au projet. Pas de build, Node.js 22.x.

## 1. Avant : une sauvegarde

Dans votre dossier Git habituel, avec les variables Upstash dans `.env.local` (à supprimer après) :

```
cd "$HOME\Downloads\PLATELI-v6\plateli"
npm run backup
```

Le fichier `backups\plateli-AAAA-MM-JJ-HHMM.json` contient le menu, les commandes et les photos (gardez-le privé : il contient les noms et téléphones des clients).

## 2. Tester la V4 sur votre PC

Décompressez `PLATELI V4.zip` dans `Téléchargements\PLATELI-V4`, puis :

```
cd "$HOME\Downloads\PLATELI-V4\plateli"
npm install
npm test
```

Attendu : `pass 42`, `fail 0`. (Ce dossier n'a pas de `.env.local` : les tests utilisent une base en mémoire et de faux fournisseurs, aucun vrai message n'est envoyé.)

## 3. Variables d'environnement (Vercel → Settings → Environment Variables → Production)

Déjà là : `ADMIN_PASSWORD`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`.

À ajouter :

| Variable | Valeur |
|---|---|
| `ADMIN_PHONE_1` | numéro de l'admin 1, format `+216XXXXXXXX` |
| `ADMIN_PHONE_2` | numéro de l'admin 2 |
| `PUBLIC_URL` | `https://plateli.vercel.app` |
| `TELEGRAM_BOT_TOKEN` | (recommandé, gratuit) voir NOTIFICATIONS.md § 3 |

Facultatif, payant : variables `SMS_*` et `WHATSAPP_*` (NOTIFICATIONS.md § 4 et § 5). Pour essayer d'abord sans rien payer : `SMS_PROVIDER=mock` et `WHATSAPP_PROVIDER=mock`.

Les codes à 6 chiffres que Vercel envoie par e-mail pour confirmer ces changements se tapent par vous-même.

## 4. Envoyer le code

```
robocopy "$HOME\Downloads\PLATELI-V4\plateli" "$HOME\Downloads\PLATELI-v6\plateli" /MIR /XD .git node_modules .vercel backups /XF .env .env.local
cd "$HOME\Downloads\PLATELI-v6\plateli"
git add -A
git commit -m "PLATELI V4 : prix, photos, disponibilité, alertes"
git push
```

`/MIR` garde votre `.git`, `.env.local` et `backups` (exclus). Vercel redéploie tout seul après le `git push`. Si vous avez ajouté des variables après ce déploiement : Deployments → dernier déploiement → « … » → **Redeploy**.

Fichiers non mis en ligne (`.vercelignore`) : `tests/`, `tools/`, `docs/`, `dev-server.mjs`, `README.md`, `.env*`.

## 5. Vérifier en ligne (5 minutes)

1. **Site** : Bowlita 16,000 / 15,700 / 14,500 / 17,000 / 14,000 / 23,000 ; Slayta 13,000 / 14,000 / 15,200 ; Toasty 16,000 / 18,000 / 13,000 / 15,000. Pâtes, Sweet, Drinks inchangés. Sweet Moments : nouvelles photos du Fresh Glow Bowl et du Tiramisu.
2. **Admin → Disponibilité** : passer un plat en ÉPUISÉ → sur le site (autre téléphone) il devient grisé avec « ÉPUISÉ » en quelques secondes → le remettre DISPONIBLE.
3. **Admin → Notifications & Alertes** : « Activer les notifications sonores », « Tester le son » ; « Activer les notifications push » sur chaque téléphone admin (iPhone : d'abord « Sur l'écran d'accueil ») puis « Tester » ; Telegram : lier les 2 chats puis « Tester ».
4. **Une commande test** depuis le site : les deux admins reçoivent l'alerte (push / Telegram, et dans l'admin ouvert : carte + son). L'historique montre chaque envoi. Puis **annulez** la commande test dans l'admin.

## 6. En cas de problème

Retour arrière : `docs/MIGRATION-ET-RETOUR-ARRIERE.md` (annuler seulement le +1 DT avec `npm run rollback-v4`, ou revenir au déploiement V3 en un clic dans Vercel → Deployments → Instant Rollback).

Journaux : Vercel → Logs (les erreurs d'envoi d'alertes y sont écrites sans jamais bloquer une commande).

Rappel : l'offre Vercel Hobby est réservée à un usage non commercial ; pour vendre, passez le projet en Pro.

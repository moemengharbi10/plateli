# Notifications & Alertes : réglage de chaque canal

Chaque nouvelle commande, **une fois enregistrée dans la base**, déclenche un événement unique `NEW_ORDER_CREATED`. Le service (`api/_notify.js`) prévient alors les deux admins par chaque canal actif, chacun de son côté : un canal en panne ne bloque ni les autres ni la commande (le client a sa confirmation avant même l'envoi des alertes).

| Canal | Admin fermé ? | Coût | Ce qu'il faut |
|---|---|---|---|
| Admin en direct, son, notification du navigateur | non (admin ouvert, n'importe quelle section) | gratuit | rien (un geste pour le son) |
| Notifications push | **oui** | gratuit | activer sur chaque appareil |
| Telegram | **oui** | gratuit | un bot + lier 2 chats (10 minutes) |
| SMS | **oui** | payant à chaque SMS | un compte fournisseur |
| WhatsApp | **oui** | payant à chaque message | compte WhatsApp Business + modèle approuvé |

**Conseil** : push + Telegram couvrent l'essentiel gratuitement. Ajoutez SMS ou WhatsApp seulement si vous voulez une alerte sans Internet sur le téléphone (SMS) ou dans WhatsApp, en connaissant le coût (voir plus bas).

Tout se règle dans **admin → Notifications & Alertes** une fois les variables posées dans Vercel (Settings → Environment Variables → Production, puis Deployments → Redeploy). Les identifiants ne sont jamais affichés dans l'admin ; seuls les noms des variables manquantes le sont.

---

## 1. Les deux admins

Dans Vercel :

```
ADMIN_PHONE_1 = +216XXXXXXXX     (admin 1)
ADMIN_PHONE_2 = +216XXXXXXXX     (admin 2)
PUBLIC_URL    = https://plateli.vercel.app
```

Ces numéros ne sont écrits nulle part dans le code ; l'admin les montre masqués (`+216 •• ••• 609`) et ils ne vont jamais au site client. Un numéro peut aussi être remplacé depuis l'admin (Destinataires → « Remplacer le numéro ») ; il est alors gardé dans la base, côté serveur. « Revenir au numéro de Vercel » efface ce remplacement.

## 2. Sur chaque appareil : son, notification, push

Admin → Notifications & Alertes → **Cet appareil** :

- **Son** : « Activer les notifications sonores » après chaque ouverture (règle des navigateurs), « Tester le son ». Carillon à chaque nouvelle commande, puis toutes les 20 s tant que personne ne l'a ouverte (10 min au plus). Jamais pour les commandes déjà là à l'ouverture.
- **Notification du navigateur** : « Autoriser ».
- **Notifications push** : « Activer les notifications push ». Elles arrivent même admin fermé, écran verrouillé.
  - **Android / ordinateur** (Chrome, Edge, Firefox) : directement.
  - **iPhone / iPad** (iOS 16.4 ou plus) : dans Safari, ouvrir le site → Partager → **« Sur l'écran d'accueil »** → ouvrir PLATELI depuis cette icône → se connecter à l'admin → Notifications & Alertes → Activer. Apple n'autorise le push web que pour une app ajoutée à l'écran d'accueil.
  - Chaque appareil activé apparaît dans la carte « Notifications push » (avec « Retirer »). Un abonnement expiré est retiré tout seul.

Clés VAPID du push : générées une fois et gardées dans la base. Pour fournir les vôtres : `npx web-push generate-vapid-keys`, puis `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:vous@domaine.tn` (les appareils doivent alors réactiver le push).

## 3. Telegram (gratuit, recommandé)

1. Dans Telegram, ouvrir **@BotFather** → `/newbot` → nom « PLATELI Alertes » → identifiant se terminant par `bot`. BotFather donne un **jeton** (`123456:ABC…`).
2. Vercel → `TELEGRAM_BOT_TOKEN` = ce jeton → Redeploy.
3. Chaque admin ouvre le bot dans Telegram et lui envoie **/start** (un bot ne peut pas écrire à quelqu'un qui ne lui a jamais parlé).
4. Admin → Notifications & Alertes → Destinataires → **Lier Telegram** → « Rechercher les chats » → « C'est Admin 1 » / « C'est Admin 2 ».
5. « Tester · Admin 1 » et « Tester · Admin 2 » dans la carte Telegram.

(Variante : `TELEGRAM_CHAT_ID_ADMIN_1` et `TELEGRAM_CHAT_ID_ADMIN_2` dans Vercel.) Le jeton ne quitte jamais le serveur. Statut affiché : « Envoyé · confirmé » quand Telegram confirme que le message est dans le chat.

## 4. SMS (payant)

### SMPP ou API HTTP ?

| | SMPP | API HTTP (REST) |
|---|---|---|
| Principe | connexion TCP **permanente** ouverte chez l'opérateur ou l'agrégateur (bind, maintien en vie) | une requête HTTPS par SMS, authentifiée par clé |
| Débit | très élevé (centaines de SMS par seconde) | largement suffisant pour quelques alertes par commande |
| Accusés de réception | sur la même connexion | par webhook (adresse appelée par le fournisseur) |
| Mise en place | lourde : compte SMPP, IP autorisées, gestion de session | légère : clé d'API |
| Compatible Vercel | **non** : les fonctions Vercel s'arrêtent après chaque requête et ne peuvent pas garder une connexion ouverte | **oui** |

**Choix retenu : API HTTP.** SMPP sert aux gros volumes (opérateurs, campagnes de masse) et demanderait un serveur allumé en permanence. Pour 2 SMS par commande, l'API HTTP est la bonne solution. MAP/SS7 (accès direct au réseau des opérateurs) n'est pas utilisé : c'est réservé aux opérateurs.

**Pas de SMS gratuit et illimité.** Chaque SMS est facturé par un opérateur ; les offres « gratuites » sont des crédits d'essai limités ou des passerelles non officielles (non fiables, souvent contraires aux conditions des opérateurs). Le site n'en promet pas et n'en utilise pas.

### Ordre de grandeur des coûts (à vérifier chez le fournisseur au moment de l'achat)

| Source | Prix indicatif par SMS vers la Tunisie |
|---|---|
| Twilio (tarif public, relevé fin 2026) | ≈ 0,54 USD |
| Plivo (tarif public) | à partir de ≈ 0,27 USD |
| Opérateurs tunisiens (offres entreprise, via leur API ou un agrégateur local) | ≈ 0,100 à 0,200 TND |

Exemple : 30 commandes par jour × 2 admins = 60 SMS/jour ≈ 1 800 SMS/mois, soit ≈ 480 à 970 USD/mois chez Twilio ou Plivo, ou ≈ 180 à 360 TND/mois au tarif opérateur. C'est pourquoi push et Telegram (gratuits) sont recommandés en premier.

Un SMS d'alerte fait moins de 160 caractères (un seul SMS) : `PLATELI: nouvelle commande PL-1045. Client: Sami. Total: 32,500 DT. Livraison. 14:05. Admin: plateli.vercel.app/#admin`.

### Option A : Twilio

1. Créer un compte Twilio, ajouter du crédit, obtenir un numéro ou un expéditeur autorisé vers la Tunisie (selon les règles en vigueur, l'expéditeur peut demander une inscription : demandez au support Twilio).
2. Vercel :
   ```
   SMS_PROVIDER   = twilio
   SMS_API_KEY    = ACxxxxxxxx (Account SID)
   SMS_API_SECRET = (Auth Token)
   SMS_FROM       = +1… ou le nom d'expéditeur autorisé     (ou SMS_MESSAGING_SERVICE_SID = MG…)
   PUBLIC_URL     = https://plateli.vercel.app
   ```
3. Redeploy → carte SMS → « Tester · Admin 1 ». Statut : « Accepté par le fournisseur », puis **« Délivré »** quand Twilio envoie l'accusé de réception à `https://plateli.vercel.app/api/notify-hook?p=twilio` (adresse envoyée automatiquement avec chaque SMS ; signature Twilio vérifiée).

### Option B : n'importe quel fournisseur avec une API HTTP (opérateur, agrégateur tunisien…)

```
SMS_PROVIDER   = http
SMS_HTTP_URL   = https://api.fournisseur.tn/send?user={key}&pass={secret}&to={to_digits}&from={from}&text={text}
SMS_API_KEY    = (identifiant)
SMS_API_SECRET = (mot de passe ou clé)
SMS_FROM       = PLATELI
SMS_HTTP_OK    = ^OK          (réponse attendue en cas de succès, expression régulière ; facultatif)
```

Variables à remplacer : `{to}` (+216…), `{to_digits}` (216…), `{text}`, `{from}`, `{key}`, `{secret}`, `{ref}`. Pour un envoi en POST : `SMS_HTTP_METHOD=POST`, `SMS_HTTP_BODY={"to":"{to}","message":"{text}"}` (JSON) ou `to={to}&msg={text}` (formulaire), `SMS_HTTP_HEADERS={"Authorization":"Bearer {key}"}`. Statut : « Accepté par le fournisseur (sans accusé de réception) ».

### Tester sans payer : mode test

`SMS_PROVIDER=mock` (et `WHATSAPP_PROVIDER=mock`) : tout le parcours fonctionne mais **rien n'est envoyé** ; les envois apparaissent « Simulé (test) », jamais « Délivré ».

## 5. WhatsApp (API officielle Meta, payant par message)

Seule l'API officielle WhatsApp Business Cloud est utilisée (pas de WhatsApp Web automatisé ni d'outil non officiel).

1. **Meta Business** : créer ou utiliser un compte Business Manager, vérifier l'entreprise si demandé.
2. **developers.facebook.com** → Créer une app (type Business) → ajouter le produit **WhatsApp**.
3. Ajouter un **numéro d'envoi** (un numéro qui n'est pas déjà utilisé dans l'application WhatsApp) et noter son **Phone number ID**.
4. **Jeton permanent** : Business Settings → Utilisateurs système → créer un utilisateur système, lui donner l'app et le compte WhatsApp, générer un jeton avec `whatsapp_business_messaging` et `whatsapp_business_management`.
5. **Modèle** (WhatsApp Manager → Modèles de messages) : catégorie **Utility**, langue **Français**, nom `nouvelle_commande`, corps par exemple :
   `Nouvelle commande PLATELI {{1}}. Client : {{2}}. Total : {{3}}. Heure : {{4}}. Ouvrez l'admin pour la préparer.`
   Attendre l'approbation de Meta.
6. Meta exige l'accord des destinataires (opt-in) : ce sont vos deux numéros d'admins, gardez simplement une trace de leur accord.
7. Vercel :
   ```
   WHATSAPP_PROVIDER        = meta
   WHATSAPP_ACCESS_TOKEN    = (jeton permanent)
   WHATSAPP_PHONE_NUMBER_ID = (Phone number ID)
   WHATSAPP_TEMPLATE        = nouvelle_commande
   WHATSAPP_TEMPLATE_LANG   = fr
   WHATSAPP_APP_SECRET      = (App secret : app → Paramètres → Général)
   WHATSAPP_VERIFY_TOKEN    = (un mot de passe que vous inventez)
   ```
8. **Accusés de réception** : app → WhatsApp → Configuration → Webhook : URL `https://plateli.vercel.app/api/notify-hook?p=whatsapp`, jeton de vérification = `WHATSAPP_VERIFY_TOKEN`, s'abonner au champ `messages`. Chaque appel est vérifié avec `WHATSAPP_APP_SECRET` (signature `X-Hub-Signature-256`) ; un appel non signé est refusé.
9. Redeploy → carte WhatsApp → « Tester ». Statuts : « Accepté par le fournisseur » → « Délivré » → « Lu », ou « Échec » avec la raison donnée par Meta (modèle non approuvé, numéro…). Rien n'est jamais affiché comme envoyé sans réponse de l'API.

**Coût** : Meta facture chaque message de modèle délivré, à un tarif qui dépend du pays et de la catégorie. Depuis le 1er octobre 2026, les modèles « utility » sont facturés même à l'intérieur de la fenêtre de 24 h. Consultez la grille de Meta (developers.facebook.com → WhatsApp → Pricing) pour la Tunisie avant d'activer.

## 6. Ce que fait le service

- **Jamais deux fois** : l'alerte d'une commande est créée une seule fois (`SET NX`), chaque envoi a son verrou, et un envoi réussi n'est jamais refait, même sur « Réessayer ».
- **Nouveaux essais** : 2 essais tout de suite (1,5 s d'écart), puis après 15 s, 1 min, 5 min (4 au total). Une erreur définitive (numéro invalide, jeton refusé, modèle inexistant) passe en « Échec » sans boucle. Les essais en attente sont relancés à chaque nouvelle commande et environ chaque minute par toute page admin ouverte ; « Réessayer » relance tout de suite (2 essais de plus).
- **Statuts** : En attente · Envoi en cours · Nouvel essai prévu · Accepté par le fournisseur · Envoyé · confirmé (Telegram) · Délivré · Lu · Échec · Simulé (test) · Ignoré (pas de numéro ou de chat pour cet admin).
- **Historique** : les 30 dernières alertes dans l'admin (filtres Toutes, Réussies, Échecs, En attente, Simulées) ; les 300 dernières gardées dans la base.
- **Contenu** : numéro de commande, prénom/nom du client, total, heure (Tunis), lien vers l'admin. Pas d'adresse ni de téléphone client dans les alertes.
- **Sécurité** : abonnements push acceptés seulement vers les services push des navigateurs (Google, Mozilla, Apple, Microsoft) ; API réservée à l'admin connecté (`/api/notify`), limitée en débit (90 appels/min, 12 tests par canal et par 10 min) ; identifiants uniquement dans Vercel ; accusés vérifiés par signature ; les erreurs affichées masquent les numéros.

## 7. Dépannage

| Symptôme | Cause probable |
|---|---|
| Carte « Non configuré » | variable manquante (son nom est affiché) ou pas de Redeploy après l'avoir ajoutée |
| Push « Bloquées dans le navigateur » | notifications refusées : cadenas à gauche de l'adresse → Notifications → Autoriser ; iPhone : Réglages → Notifications → PLATELI |
| Push indisponible sur iPhone | ouvrir PLATELI depuis l'icône de l'écran d'accueil (iOS 16.4 ou plus) |
| Telegram « chat not found » | l'admin n'a pas envoyé /start au bot, ou mauvais chat lié |
| SMS « Échec » avec code fournisseur | numéro, expéditeur non autorisé ou crédit épuisé chez le fournisseur |
| WhatsApp « Template name does not exist » | nom ou langue du modèle différents de `WHATSAPP_TEMPLATE` / `WHATSAPP_TEMPLATE_LANG`, ou modèle pas encore approuvé |
| « Accepté » sans jamais « Délivré » | accusés non configurés (webhook WhatsApp, `PUBLIC_URL` pour Twilio) ou fournisseur HTTP sans accusés |

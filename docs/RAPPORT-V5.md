# Rapport V5 — PLATELI

Date : 28 décembre 2026. Base de travail : le ZIP fourni (`PLATELI_V4_1.zip`), dont le code est identique à la V4 en ligne (GitHub `main`). L'original n'a pas été modifié. **Rien n'a été déployé** et aucune variable de Vercel n'a été changée : la V5 attend votre test et votre accord.

## 1. Ce qui a été fait

### Paiement : espèces à la livraison uniquement
- Le choix « Espèces / Carte » du panier est remplacé par un encadré « Paiement en espèces à la livraison — Tu paies le livreur en espèces quand il te remet ta commande ». Le total s'appelle « Total à payer en espèces ».
- Le serveur enregistre toujours `pay: "Espèces à la livraison"`. Une page ouverte avant la mise à jour qui enverrait « Carte à la livraison » est **refusée** avec un message clair (recharger la page), jamais changée en douce.
- Les anciennes commandes gardent leur mode de paiement (une commande « Carte à la livraison » reste lisible). Aucune dépendance de paiement par carte n'existait : rien à désinstaller.

### Prix : Beef Melt Bowl à 17,000 DT
- **Constat** : sur le site en ligne (lu le 28/12/2026), le Beef Melt Bowl est **déjà à 17,000 DT** depuis la V4 (16 + 1 DT).
- La mise à jour unique `2026-12-v5` **fixe** le prix à 17,000 DT (elle n'ajoute rien) : s'il est déjà à 17,000 DT, rien ne change ; s'il avait été changé dans l'admin, il revient à 17,000 DT. Aucun autre prix n'est touché (vérifié par un test sur tout le menu).
- Le prix est recalculé par le serveur à chaque commande : panier, total, commande enregistrée et admin affichent 17,000 DT.

### Horaires dans l'en-tête
- Badge « 🕘 09:00 – 00:00 | Ouvert tous les jours » dans les carreaux bleus, juste au-dessus du grand logo PLATELI (votre capture), sans couvrir le logo, la navigation ni le contenu. Même typographie et couleurs que le site (crème, bleu marine), icône horloge.
- Sur téléphone : le badge tient dans l'écran, sans défilement horizontal (vérifié à 390 px de large).
- Réglable dans Admin → Paramètres (ouverture, fermeture, texte des jours). Le bas de page affiche aussi les horaires. C'est une information : les commandes ne sont pas bloquées en dehors des horaires.

### Zones de livraison
- Les 8 zones (Aouina, Le Kram, Hay El Wahat, Ain Zaghouan, Jardins de Carthage / Grand Jardin Carthage, La Marsa, Bhar Lazrag, Gammarth) sont proposées au client dans une liste obligatoire, rappelées sous la liste et en bas de page.
- Le serveur refuse une commande sans zone, d'une zone inconnue ou d'une zone désactivée, avec la liste des zones desservies. Aucun frais ni minimum n'a été ajouté (les frais de livraison existants, 2,000 DT, sont inchangés).
- Extensible : Admin → Paramètres → « Zones de livraison » (ajouter, renommer, désactiver, retirer ; option « estimation de secours » par zone).
- Facultatif pour le client : « Je suis à l'adresse de livraison : partager ma position » (aide le livreur avec un lien Google Maps dans l'admin, et précise l'estimation). Une position à plus de 25 km du départ est ignorée.

### Troisième admin : Nada
- Le système passe de 2 à 3 destinataires (`ADMIN_COUNT = 3`) : Nada reçoit exactement les mêmes alertes que les deux autres (Telegram, push, SMS, WhatsApp selon les canaux actifs), sans toucher aux deux admins existants.
- **Aucun doublon** : si le même chat Telegram (ou le même numéro) est lié à deux admins, un seul message part ; la ligne de l'autre admin indique « message non doublé ».
- Son numéro est une **donnée privée** : il n'est écrit dans aucun fichier du projet (le dépôt GitHub est public). Il va dans Vercel, variable secrète `ADMIN_PHONE_3`, ou dans Admin → Notifications & Alertes (masqué à l'affichage). Il ne sert qu'aux SMS / WhatsApp.
- **Telegram** : il n'existe pas de groupe « Plateli Alertes » : les alertes partent du **bot** « PLATELI Alertes » (@plateli_alertes_bot), dans le chat privé de chaque admin. Un numéro de téléphone ne permet pas à un bot d'écrire à quelqu'un : Telegram exige que la personne démarre le bot. Il manque donc une action de Nada (voir § 5) ; tant qu'elle n'est pas faite, sa ligne Telegram affiche « Aucun chat Telegram lié pour Nada » dans l'historique (jamais un faux succès).
- **Groupe Telegram (ajouté à votre demande)** : un groupe « PLATELI Alertes » (vous, Fk Nour, Nada et le bot) peut être relié dans Admin → Notifications & Alertes (« Rechercher les chats » → « Utiliser ce groupe pour les alertes »). Le bot poste alors chaque commande **une seule fois** dans le groupe. Pour éviter les doublons, un admin qui est membre du groupe ne reçoit pas en plus le message privé (vérifié auprès de Telegram, gardé 10 min) ; un admin lié mais absent du groupe reçoit toujours son message privé. En cas de doute (Telegram ne répond pas), le message privé part : mieux vaut un doublon qu'une commande manquée. Si le groupe devient un « supergroupe » (nouvel identifiant chez Telegram), le lien suit tout seul. Avec le groupe, Nada n'a pas besoin de démarrer le bot : il suffit qu'elle soit dans le groupe.
- **Droits** : l'espace admin a un seul mot de passe partagé (pas de comptes individuels dans PLATELI). Si Nada doit gérer les commandes, donnez-lui ce mot de passe ; pour recevoir les alertes Telegram, elle n'en a pas besoin.

### Workflow des commandes (tableau Reçue / En préparation / En route / Livrée conservé)
| Étape | Action de l'admin | Ce que voit le client (en direct, sans recharger) |
|---|---|---|
| Reçue | (commande passée ; alertes aux 3 admins) | « Commande reçue » |
| En préparation | « Passer à : En préparation » | « Ta commande est en cours de préparation. » |
| Prête | « Commande prête — Envoyer le livreur » : la commande est marquée prête et la fenêtre « Envoyer le livreur » s'ouvre | « Commande prête : le livreur part dans un instant. » |
| En route | « Confirmer le départ du livreur » (dans la fenêtre, avec le temps estimé) | « Ta commande arrive dans environ 18 minutes », « Arrivée estimée entre 21:40 et 21:45 », départ Jardins de Carthage, destination |
| Livrée | « Marquer comme livrée » | « Ta commande a été livrée. Bon appétit ! », toutes les étapes cochées avec leur heure |

- L'admin garde la main : rien ne passe en route tout seul. « Plus tard » laisse la commande « Prête » (bouton « Confirmer le départ du livreur » sur la carte).
- « Prête » est une étape à l'intérieur de « En préparation » (même colonne, badge jaune « Prête · 21:30 ») : la numérotation des statuts ne change pas, donc les commandes existantes et l'historique restent compatibles.
- **Sûreté** : chaque changement passe par un verrou par commande et indique l'étape que l'écran de l'admin affichait. Deux admins qui cliquent en même temps, un double clic ou un écran en retard ne peuvent pas appliquer une étape deux fois : la seconde action répond « déjà fait » ou « déjà mise à jour sur un autre appareil » et l'écran se met à jour. Une commande livrée ne peut plus être annulée par un clic en retard. Seul un admin connecté peut changer une commande.
- Temps réel : le système existant (signal `pulse` toutes les 3–4 s, mis en cache par le CDN) est réutilisé ; aucun deuxième système. Les rechargements et reconnexions sont gérés par ce signal.
- La correction manuelle du statut reste possible dans le détail d'une commande (« Corriger le statut à la main ») ; elle efface les heures des étapes suivantes.

### Suivi client
- 4 étapes : Commande reçue → Préparation → En route → Livrée, étape en cours mise en avant, étapes faites cochées avec leur heure (heure de Tunis).
- **Plus de durée fixe** (« ~35 min » de la V4 a disparu) : une estimation n'apparaît **qu'une fois le livreur parti**, calculée pour cette commande, avec un compte à rebours mis à jour toutes les 30 s (horloge du serveur, pas celle du téléphone).
- Source affichée : « Estimation Google Maps pour un deux-roues, avec le trafic actuel. Itinéraires deux-roues en version bêta chez Google : le trajet réel peut différer. » (exigence de Google pour les itinéraires deux-roues) ou « Estimation de l'équipe PLATELI. ».
- Confidentialité : le suivi ne renvoie jamais le nom, le téléphone ni la position du client ; l'adresse n'est affichée que sur l'appareil qui a passé la commande (pas lors d'une recherche par numéro + téléphone).

## 2. Estimation d'arrivée et Google Maps

- **Départ** : Barista's • Les Jardins de Carthage, coordonnées 36.857937, 10.2996471 (fiche Google Maps `ChIJ--klJOO14hIRkGS1Ua5Qy_A`, vérifiée le 28/12/2026). Modifiable par `DELIVERY_ORIGIN_LAT` / `DELIVERY_ORIGIN_LNG`.
- **Moto** : la Routes API de Google propose un mode `TWO_WHEELER` (motos) et **la Tunisie fait partie des pays couverts**. Google le présente comme une version bêta : d'où la mention au client. Si Google ne renvoie pas d'itinéraire deux-roues, le calcul passe en voiture (`DRIVE`) et l'admin comme le client le voient écrit.
- **Calcul** (côté serveur, quand l'admin ouvre « Envoyer le livreur ») : destination = position partagée par le client si elle est précise (≤ 250 m), sinon l'adresse + la zone géocodées (Geocoding API, limitée à la Tunisie), sinon la zone seule ; puis `computeRoutes` avec le trafic (`TRAFFIC_AWARE`). Fenêtre = durée du trajet + 3 min de remise, sur 5 min (10 min si l'adresse est approximative, 15 si seule la zone est trouvée). Réglable : `ETA_HANDOFF_MIN`, `ETA_WINDOW_MIN`, `ETA_TRAVEL_MODE`, `ETA_TRAFFIC`.
- L'admin voit le détail (minutes de trajet, km, précision de l'adresse) et peut garder la fenêtre ou en choisir une autre ; une fenêtre modifiée est présentée au client comme « estimation de l'équipe », jamais comme Google.
- **Sans clé, ou si Google ne répond pas** : aucune estimation inventée. L'admin choisit la fenêtre (10–15, 15–20 … ou libre), préremplie avec l'« estimation de secours » de la zone si vous en avez réglé une.
- **Sécurité et coût** : la clé reste dans Vercel (variable serveur), jamais dans la page ; un calcul par commande (réutilisé 10 min), limite de 40 calculs par 10 min et par appareil admin. Au tarif public de Google, une requête deux-roues est facturée « Enterprise » (1 000 gratuites par mois, puis environ 15 $ les 1 000), un géocodage « Essentials » (10 000 gratuits par mois). Restreindre la clé aux deux API et plafonner le quota (voir DEPLOIEMENT-V5.md).
- **État** : intégration écrite et testée contre un faux serveur Google ; **non testée contre le vrai Google** (aucune clé fournie). Elle s'active dès que `GOOGLE_MAPS_API_KEY` est ajoutée dans Vercel.

## 3. Fichiers modifiés et ajoutés

| Fichier | Changement |
|---|---|
| `api/_core.js` (+ copie dans `index.html`) | Textes des étapes, étape « Prête » (`READY`, `statusOf`), `PAY_CASH`, zones par défaut, horaires structurés (`open`, `close`, `days`), validation des zones, mise à jour unique `2026-12-v5`. |
| `api/orders.js` | Espèces uniquement, zone obligatoire, position facultative ; `PATCH` par actions (`prepare`, `ready`, `dispatch`, `deliver`, `cancel`, `eta`) sous verrou, contrôle `from`, idempotence. |
| `api/_eta.js` (nouveau) | Estimation : Geocoding + Routes API, repli, vue publique. |
| `api/track.js` | Étape prête, heures des étapes, zone, adresse (appareil du client seulement), estimation. |
| `api/_notify.js`, `api/notify.js` | 3 admins, Nada par défaut, anti-doublon, zone et « espèces » dans les alertes. |
| `api/state.js` | Un enregistrement venant d'une ancienne page garde les zones et les horaires. |
| `index.html` | Badge des horaires, zones et espèces au panier, suivi client, tableau admin (boutons du workflow, badges, fenêtre « Envoyer le livreur »), Paramètres (horaires, zones), Notifications (3 admins), démo corrigée. |
| `vercel.json` | `geolocation=(self)` pour le partage de position facultatif. |
| `.env.example`, `TESTER.bat`, `package.json`, `README.md` | Nouvelles variables, 3e admin de test, version 5.0.0. |
| `tests/v5.test.mjs`, `tests/e2e_v5.py` (nouveaux), `tests/api.test.mjs`, `tests/v4.test.mjs`, `tests/e2e_browser.py` | Tests V5 ; tests existants mis à jour (zone dans les commandes, 3 admins, prix V5). |
| `docs/RAPPORT-V5.md`, `docs/DEPLOIEMENT-V5.md` (nouveaux) | Ce rapport et le guide de déploiement. |

## 4. Base de données

- Pas de nouvelle base, pas de SQL : Upstash Redis comme avant. **Migration automatique** au premier chargement du menu après déploiement (`2026-12-v5`), appliquée une seule fois sous verrou ; le menu d'avant est copié dans `plateli:state:pre-2026-12-v5`.
- Nouveaux champs : menu `settings.open`, `settings.close`, `settings.days`, `settings.zones` ; commande `zone`, `geo` (facultatif), `readyAt`, `dispatchedAt`, `deliveredAt`, `eta`, `etaCalc` (calcul Google, réservé à l'admin).
- Commandes existantes : non modifiées. Statuts 0 à 4 inchangés. Revenir au code V4 est sans risque (il ignore les nouveaux champs).
- Nouvelles dépendances : **aucune**.

## 5. Ce qui vous reste à faire (comptes et accords)

1. **Tester le ZIP** en local (DEPLOIEMENT-V5.md § 1 à 6).
2. **Vercel** (avec votre accord) : ajouter `ADMIN_PHONE_3` (secret) ; facultatif : `GOOGLE_MAPS_API_KEY` (secret).
3. **Déployer** (push GitHub → Vercel).
4. **Nada, sur son téléphone** : ouvrir https://t.me/plateli_alertes_bot et appuyer sur « Démarrer » (/start).
5. **Admin → Notifications & Alertes** : « Rechercher les chats » → « C'est Nada » → « Tester · Nada ». Le statut doit indiquer « Envoyé · confirmé ».
6. **Google Maps (facultatif)** : projet Google Cloud, facturation activée, Routes API + Geocoding API, clé restreinte (DEPLOIEMENT-V5.md § 9).

## 6. Résultats des tests

| Suite | Commande | Résultat |
|---|---|---|
| Tests automatiques (règles, API, migrations, sauvegarde, mot de passe, V4, V5) | `npm test` | **61 / 61 réussis** (42 existants, mis à jour pour la zone et les 3 admins, + 19 nouveaux V5 dont 2 pour le groupe Telegram) |
| Navigateur, parcours V5 (en-tête bureau et téléphone, espèces, zones, workflow complet vu par le client, Paramètres, 3 admins) | `python tests/e2e_v5.py` | **13 / 13 vérifications réussies**, aucune erreur de page, aucun blocage CSP |
| Navigateur, non-régression V4 (catalogue, choix obligatoires, sauces, suppléments, panier, commande, alertes, statut en direct, annulation, menu, catégories, produits, ingrédients, mot de passe, photos, disponibilité, notifications) | `python tests/e2e_browser.py` | **37 / 37 vérifications réussies** |
| Copie des règles page / serveur | `node tools/sync-core.mjs --check` | identiques |

Remarque honnête : lors d'un premier passage, le test V4 a échoué une fois à l'étape « ingrédient créé puis utilisé » parce qu'il rechargeait la page client avant l'envoi (différé d'une demi-seconde) de l'enregistrement du menu. Ce n'était pas une erreur du site ; le test attend maintenant le message « Enregistré en ligne », et il passe.

Nouveaux tests V5 (`tests/v5.test.mjs`) : mise à jour unique (prix fixé, une seule fois, autres prix intacts, sauvegarde du menu d'avant) ; page ancienne qui garde zones et horaires ; carte refusée, espèces enregistrées ; Beef Melt Bowl facturé 17,000 DT et totaux ; 8 zones acceptées, sans zone / inconnue / désactivée refusées ; position proche gardée, lointaine ignorée ; workflow complet et vue client à chaque étape ; deux admins simultanés, double clic, écran en retard, livrée non annulable ; annulation et correction manuelle ; sécurité (admin seul, suivi sans données personnelles) ; estimation sans clé (rien d'inventé, estimation de zone proposée) ; Google deux-roues + trafic (requêtes, départ, clé jamais renvoyée, cache, étiquette Google seulement si la fenêtre est gardée) ; repli voiture, position GPS prioritaire, adresse approximative ; erreurs Google et résultat trop loin ; 3 admins, test vers Nada, anti-doublon, chat manquant signalé ; groupe Telegram (recherche du groupe, une publication dans le groupe, pas de message privé pour les membres, message privé pour un admin absent du groupe, test du groupe, appartenance gardée 10 min, doute → message privé, supergroupe suivi, retour aux chats privés quand le groupe est délié).

Ce qui n'a **pas** été testé pour de vrai : l'appel au vrai Google Maps (pas de clé), l'envoi Telegram réel à Nada (elle doit d'abord démarrer le bot), et la V5 sur le site en ligne (pas encore déployée).

## 7. Limites connues

- L'estimation Google est une estimation : itinéraire deux-roues en bêta chez Google ; la précision dépend de l'adresse saisie (d'où le partage de position facultatif et la fenêtre plus large pour une adresse approximative).
- Le compte à rebours suppose un départ direct vers le client ; si le livreur fait plusieurs livraisons, choisissez une fenêtre plus large au départ.
- Les horaires sont informatifs : le site accepte les commandes à toute heure (comme demandé, ce n'est pas une fonction de réservation).
- Un seul mot de passe admin partagé (comme en V4).
- SMS et WhatsApp restent non configurés (fournisseurs payants, inchangé depuis la V4).

## 8. Vérification finale

| Catégorie | Éléments |
|---|---|
| **Fait et testé** | Espèces uniquement ; Beef Melt Bowl 17,000 DT ; horaires dans l'en-tête (bureau + téléphone) ; zones (client, serveur, admin) ; workflow Reçue → En préparation → Prête → En route → Livrée en direct ; anti-doublon et concurrence ; suivi client avec étapes, heures, départ, destination ; repli sans Google ; 3e admin dans le système d'alertes (tests avec faux Telegram) ; non-régression V4. |
| **Fait, attend des identifiants** | Estimation Google Maps (clé `GOOGLE_MAPS_API_KEY`) ; SMS / WhatsApp de Nada (`ADMIN_PHONE_3` + fournisseurs payants, comme pour les deux autres). |
| **Demande votre intervention** | Accord pour les variables Vercel et le déploiement ; Nada démarre le bot Telegram puis liaison dans l'admin ; création de la clé Google si vous voulez l'estimation Google. |
| **Non réalisable tel que demandé** | Ajouter Nada à un « groupe Plateli Alertes » : ce groupe n'existe pas (c'est un bot en chats privés), et un bot ne peut pas écrire à un numéro de téléphone sans que la personne l'ait démarré. La solution mise en place donne le même résultat (même alerte, au même moment, aux 3 admins). |

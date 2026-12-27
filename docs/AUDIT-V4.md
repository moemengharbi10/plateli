# Audit du projet avant la V4

Point de départ : PLATELI V3 tel que déployé sur https://plateli.vercel.app (même code que le dépôt `moemengharbi10/plateli`).

## Ce qui existait

| Domaine | État en V3 |
|---|---|
| Stack | Une page `index.html` (JavaScript sans framework) + fonctions Vercel `api/*.js` (Node 22) + Upstash Redis. Pas de build. |
| Menu | Un seul enregistrement `plateli:state` (format 3), migrations V1 → V3 et V2 → V3 avec copies de sauvegarde. Règles et calcul des prix partagés serveur / page (`api/_core.js`, copié dans la page entre `CORE:START` et `CORE:END`). |
| Prix | En millimes entiers ; recalculés par le serveur à chaque commande (le prix envoyé par le navigateur est ignoré). |
| Images | `img/p/<id>.webp` (détourages transparents 720 px) ; photos envoyées depuis l'admin dans la base (`/api/image`). Cache des images : 7 jours → toute nouvelle photo doit avoir un **nouveau nom de fichier**. |
| Disponibilité | Seulement par ingrédient (un ingrédient épuisé rend ses plats indisponibles) et « Visible / Masqué » par plat. Pas d'état DISPONIBLE / ÉPUISÉ par plat. |
| Synchronisation | Pas de WebSocket (Vercel) : `/api/pulse` (versions du menu et des commandes, cache CDN 3 s), interrogé toutes les 3 s par l'admin ouvert, 4 à 15 s par le client. |
| Alertes admin | Carte « Nouvelle commande », compteur, titre qui clignote, son (WebAudio, après un geste), rappel toutes les 20 s, notification du navigateur, anti-doublon par appareil. **Rien quand l'admin est fermé** ou le téléphone verrouillé. |
| Sécurité | Jeton admin signé (HMAC, 12 h) en en-tête ; mot de passe scrypt ; limites de débit ; CSP stricte ; aucune dépendance hors `@upstash/redis`. |
| Tests | 25 tests Node (règles, API, migrations, sauvegarde, mot de passe) + test navigateur Playwright (client + 2 admins). |

## Ce que la V4 devait changer, et les risques relevés

1. **Photos** : les nouvelles images ont un fond blanc (ou gris clair), alors que les cartes affichent des détourages sur fond coloré. Les recadrer seulement aurait laissé un rectangle blanc sur les cartes roses. Choix : garder les images exactes (recadrage des marges), et fondre leur fond blanc dans la carte à l'affichage (`mix-blend-mode: multiply`). Pour le tiramisu, le fond gris clair dégradé a été rendu blanc sans toucher un pixel de la boîte ni du dessert (vérifié : écart maximal 0 sur la zone de l'objet). Noms de fichiers nouveaux (`-v4.webp`) à cause du cache de 7 jours.
2. **+1 DT** : risque principal = l'appliquer deux fois (deux premières visites simultanées, un redéploiement, un retour à l'ancienne version qui réécrit le menu sans la trace de la mise à jour). Parades : identifiant de mise à jour enregistré dans le menu **et** dans une clé à part, application sous verrou, copie du menu d'avant, outil de retour arrière, tests de ces 4 cas.
3. **Disponibilité** : risque de conflit entre deux admins (le menu est un seul enregistrement). Parades : enregistrement d'un seul champ (`PATCH`), verrou sur toutes les écritures du menu, contrôle de version déjà présent pour les enregistrements complets. Refus côté serveur avec le nom du plat.
4. **Alertes** : la V3 dépend d'une page ouverte. Les navigateurs ralentissent les onglets cachés et suspendent les pages sur téléphone : seul un canal « serveur » (push, Telegram, SMS, WhatsApp) prévient un admin dont l'admin est fermé. Vercel n'a pas de processus permanent : pas de connexion SMPP possible, pas de file d'attente en arrière-plan → envoi après la réponse au client (`waitUntil`), nouveaux essais déclenchés par les commandes suivantes et par les pages admin ouvertes.
5. **Numéros des admins** : ils ne devaient apparaître nulle part dans le code public. Ils viennent des variables `ADMIN_PHONE_1` / `ADMIN_PHONE_2`, sont masqués dans l'admin et absents de la page (test automatique).

## Points de vigilance qui restent

- La photo du tiramisu porte le texte imprimé « Taste the Lagers » et une rondelle de citron vert : gardée telle quelle (consigne : ne pas modifier l'image).
- Vercel Hobby est réservé à un usage non commercial : pour vendre, passer en Pro.
- SMS et WhatsApp sont payants et demandent un compte chez le fournisseur ; rien n'est envoyé tant qu'ils ne sont pas configurés.

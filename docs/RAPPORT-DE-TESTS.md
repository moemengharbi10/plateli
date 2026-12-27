# Rapport de tests — PLATELI V4

Date : 27 décembre 2026. Environnement : Node.js 22, base Upstash remplacée par la base en mémoire, Chromium (Playwright).
**Aucun vrai message n'a été envoyé** : Telegram, Twilio et WhatsApp sont remplacés par un faux serveur local dans les tests, et par le mode test (`mock`) dans le navigateur. Aucune commande n'a été passée sur le site en ligne.

## Résultat

| Suite | Commande | Résultat |
|---|---|---|
| Tests automatiques (règles, API, migrations, sauvegarde, mot de passe, V4) | `npm test` | **42 / 42 réussis** (25 de la V3 mis aux nouveaux prix + 17 nouveaux) |
| Test complet dans un vrai navigateur (client + 2 admins) | `python tests/e2e_browser.py` | **37 / 37 vérifications réussies**, aucune erreur de page, aucun blocage par la Content-Security-Policy |
| Copie des règles page / serveur | `node tools/sync-core.mjs --check` | identiques |

## Nouveaux tests V4 (tests/v4.test.mjs)

**Prix et photos**
- +1 DT sur Bowlita, Slayta et Toasty uniquement, appliqué une seule fois même avec deux premières visites simultanées ; prix personnalisé augmenté aussi ; plat supprimé, Pâtes, Sweet et Drinks inchangés ; copie du menu d'avant ; l'admin ne peut pas effacer la trace de la mise à jour.
- Une ancienne version qui réenregistre le menu sans la trace ne provoque pas un deuxième +1 DT.
- Outil de retour arrière : annule exactement le +1 DT et les 2 photos, garde le reste, refuse une deuxième fois.
- Total d'une commande recalculé par le serveur avec les nouveaux prix (pâtes inchangées).
- Les photos fournies sont dans `img/p/` (nouveaux noms, qualité gardée) ; remplacer une photo V4 depuis l'admin coupe le fondu pour ce plat.

**Disponibilité**
- `PATCH /api/state` : réservé à l'admin (401), données invalides (400), plat inconnu (404) ; enregistré tout de suite, nouvelle version du menu pour la mise à jour en direct.
- Une commande avec un plat épuisé est refusée (409) avec le nom du plat et la raison, la liste `unavailable`, et **aucune commande enregistrée** ; les autres plats restent commandables ; une page admin en retard ne peut pas écraser le changement ; remis DISPONIBLE, la commande passe.
- Six changements simultanés de deux admins : tous gardés (verrou du menu).

**Notifications**
- Une commande → Telegram, SMS et WhatsApp vers les 2 admins ; l'alerte part **après** l'enregistrement de la commande (vérifié au moment où le faux Telegram reçoit le message) ; contenu (numéro, client, total, heure), SMS d'un seul segment en caractères simples, accusé Twilio demandé ; SMS et WhatsApp « Accepté », pas « Délivré », sans accusé.
- Idempotence : réémettre l'événement de la même commande n'envoie rien de plus.
- Panne : Telegram en erreur 502 → « Nouvel essai prévu » puis « Réessayer » réussit ; WhatsApp 400 → « Échec » sans boucle ; un envoi réussi n'est jamais refait ; fournisseurs injoignables → la commande répond quand même en moins de 1,5 s ; les essais dus sont relancés par `tick`.
- Mode test : statut « Simulé (test) », rien envoyé.
- Fournisseur SMS HTTP générique : variables remplacées, réponse « OK… » exigée (une réponse 200 « ERR » n'est pas un succès).
- Accusés : signature Twilio et signature WhatsApp vérifiées (refus 403 sinon), poignée de main du webhook WhatsApp, « Lu » jamais rétrogradé en « Délivré », échec avec la raison.
- Push : vrai chiffrement web-push (services push simulés) ; abonnement mort (410) retiré ; accusé de l'appareil signé (faux jeton refusé) ; clé VAPID stable.
- API admin : 401 sans connexion ; aucune clé, aucun jeton, aucun numéro complet dans la réponse ; numéro invalide refusé ; canal désactivé = aucun envoi ; liaison Telegram ; test vers un admin sans numéro = « Échec » clair ; canaux non configurés = aucun envoi et nom de la variable manquante.
- La page publique (`index.html`, `sw.js`) ne contient aucun numéro d'admin.

## Test navigateur : parcours V4 ajouté

Nouvelles photos chargées et fondues dans la carte ; prix affichés (16,000 / 10,900) ; un client met le Beef Melt Bowl au panier, l'admin le passe en ÉPUISÉ : la carte client affiche « ÉPUISÉ » et un bouton désactivé, le second admin voit le même état, la ligne du panier est marquée et la commande attend ; remis DISPONIBLE, il se commande ; section Notifications & Alertes : mode test affiché, numéros masqués, test SMS « Simulé (test) » ; nouvelle commande : carte d'alerte (numéro, client, montant, heure) pendant que l'admin est sur cette section ; historique avec chaque canal.

Captures vérifiées à l'œil (ordinateur 1280–1366 px et téléphone 390 px) : cartes Sweet Moments, carte épuisée, page Disponibilité, page Notifications & Alertes.

## Non testé ici (à faire en ligne)

- Envoi **réel** Telegram, SMS et WhatsApp : demande vos comptes et identifiants (voir NOTIFICATIONS.md) ; utilisez les boutons « Tester » après configuration.
- Push sur de vrais téléphones (Android, iPhone avec l'app sur l'écran d'accueil) : l'abonnement et l'envoi chiffré sont testés, l'affichage sur l'appareil se vérifie avec « Tester ».
- Base Upstash réelle : même code que la base en mémoire (mêmes commandes `SET NX`, `ZADD`…), à vérifier par la liste de DEPLOIEMENT.md § 5.

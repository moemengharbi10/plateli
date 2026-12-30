# Rapport V6 — PLATELI : les forfaits (mis à jour pour la V6.1)

## 0. V6.1 (30 décembre 2026)

| Demande | Ce qui a été fait |
|---|---|
| Nouveaux prix lus sur https://plateli.vercel.app | Lus dans le menu en ligne le 30/12/2026. Le menu de départ du code (test local, installation neuve) a maintenant exactement ces prix : Triple Egg Power Bowl 15,000 ; Beef Melt Bowl 17,500 ; Earthy Balance Bowl 14,500 ; The Classic Caesar 13,500 ; Mediterranean Pasta Bowl 14,700 ; Plateli Signature Salade 15,700 ; Creamy Carbonara 11,900 (les autres étaient déjà identiques). **Le menu enregistré en ligne n'est pas touché** : aucune mise à jour automatique n'est ajoutée, pour ne jamais écraser un prix que vous changeriez dans l'admin avant le déploiement. Les forfaits calculent toujours leurs prix avec le menu en ligne. |
| Retirer « Personnalise » de l'en-tête | Le lien est retiré du menu du haut (bureau et téléphone). Le bouton « Personnalise ton plat » de l'accueil et la section restent. |
| Disponibilité des forfaits depuis l'admin, en cascade | Admin → **Disponibilité** (en haut) et Admin → **Forfaits** : « Forfaits sur le site » (AFFICHÉS / MASQUÉS), puis, en arborescence, **Semaine · 6 jours** (SOLO, DUO, ATHLÈTE) et **Mois · 24 jours** (SOLO, DUO, ATHLÈTE), chacun **DISPONIBLE / INDISPONIBLE**. Un clic enregistre tout de suite (comme les plats) et le site suit en quelques secondes. Sur le site, un forfait indisponible reste affiché, grisé, avec le ruban « INDISPONIBLE » et le bouton « Pas disponible pour le moment » ; s'il devient indisponible pendant qu'un client le compose, l'envoi est bloqué avec un message. Le serveur refuse toute demande d'un forfait indisponible. Masquer tous les forfaits garde les choix faits forfait par forfait. Les forfaits déjà en cours continuent. |

Fichiers touchés par la V6.1 : `api/_core.js` (+ copie dans `index.html`) (prix du menu de départ, réglage `forfaitsOff`, `forfaitOn`), `api/state.js` (`PATCH {fplan, available}` et `PATCH {forfaits}`, admin seulement), `api/forfaits.js` (refus d'un forfait indisponible), `index.html` (en-tête, cartes, cascade admin), tests (prix du 30/12/2026, 2 tests V6.1, vérifications navigateur), `package.json` 6.1.0, documentation.

Tests V6.1 : `npm test` **77 / 77** · navigateur V6 **10 / 10** (dont la cascade : DUO Semaine indisponible, grisé sur le site, les autres restent ; interrupteur général) · V5 **13 / 13** · V4 **37 / 37**. Les tests qui contenaient les anciens prix ont été mis à jour avec ceux du 30/12/2026 ; les tests des mises à jour V4 et V5 d'un menu enregistré sont inchangés.

---

Date : 30 décembre 2026. Base de travail : la dernière version, GitHub `main` (commit `8fce892`), identique à la V5 en ligne. L'original n'a pas été modifié. **Rien n'a été déployé** et aucune variable Vercel n'a été changée : la V6 attend votre test et votre déploiement.

## 1. L'offre, telle qu'elle est programmée

| Forfait | Plats / jour | Jours | Repas | Remise sur chaque plat | Reports possibles | Creamy Steak |
|---|---|---|---|---|---|---|
| SOLO Semaine | 1 | 6 | 6 | −8 % | 2 | **oui (seul forfait)** |
| DUO Semaine | 2 | 6 | 12 | −10 % | 2 | non |
| ATHLÈTE Semaine | 3 | 6 | 18 | −10 % | 2 | non |
| SOLO Mois | 1 | 24 | 24 | −12 % | 8 | non |
| DUO Mois | 2 | 24 | 48 | −12 % | 8 | non |
| ATHLÈTE Mois | 3 | 24 | 72 | −12 % | 8 | non |

- **Prix d'un forfait** = somme des plats choisis, chacun à son prix du menu moins la remise (dès le premier plat) + **2,000 DT par jour de livraison**. Le prix vient du menu en ligne au moment de la demande : si vous changez un prix dans l'admin, les nouveaux forfaits suivent ; un forfait payé garde son prix.
- **Une seule livraison par jour, même avec 3 plats** : les plats du jour partent ensemble, la livraison est comptée une fois par jour (6 ou 24 fois), jamais par plat. C'est écrit sur la section, sur chaque carte, dans le panneau de composition et sur la page du forfait.
- **Choix libre** : bowls, salades, toasts, pâtes, sweets et shakes protéinés (Whey Strawberry Vanilla, Power Shake). Le **Creamy Steak Signature n'apparaît que dans SOLO Semaine** ; le serveur refuse toute autre combinaison avec un message clair. Les boissons fraîches (Coca-Cola Zero, Sugar-Free Delight, jus) ne font pas partie des forfaits (ce ne sont pas des repas). Un plat ÉPUISÉ ne peut pas être choisi.
- **Mois** : le client compose une semaine type de 6 jours, répétée 4 fois ; chaque jour reste modifiable ensuite.
- **Jour sans livraison** (dimanche par défaut, ou aucun) et **créneau** : midi 12:00 – 14:00 ou soir 19:00 – 21:00. Premier jour : de demain à dans 14 jours.

Exemple avec vos prix du 30/12/2026 — DUO Semaine, Beef Melt Bowl + The Classic Caesar chaque jour :
(17,500 × 0,90 + 13,500 × 0,90) × 6 = 167,400 DT + 6 × 2,000 DT = **179,400 DT**. Le même menu en commandes séparées : 6 × (19,500 + 15,500) = 210,000 DT. Le client économise **30,600 DT** (18,600 de remise + 12,000 de livraisons en moins). Le site affiche ce calcul avant l'envoi.

Creamy Steak (SOLO Semaine) : 23,000 → 21,160 DT le plat. Avec un coût de 11,000 DT, il vous reste 10,160 DT par plat (la livraison va au livreur, comme pour une commande).

## 2. Le parcours du client

1. Section **« Nos forfaits »** (lien « Forfaits » dans le menu du site), entre « Personnalise » et les packs : 6 cartes dans **le même design que les packs** (barquette, photos de plats, bandeau de couleur avec le rythme, la durée, le nombre de repas et la remise), prix indicatif par jour, et les règles en pastilles : −8 / −10 / −12 %, « Une seule livraison par jour, même avec 3 plats », « Paiement avant le début du forfait ».
2. « Composer mon forfait » ouvre un panneau latéral (comme le panier) : planning (premier jour, jour sans livraison, créneau, dates des livraisons), plats jour par jour avec leurs options (prix remisé affiché dans la liste, « Copier ce jour sur tous les jours »), coordonnées (préremplies si le client a déjà commandé), encadré **« Paiement en espèces avant le début du forfait »**.
3. Le total s'affiche dès que tous les plats sont choisis : plats remisés, livraisons, **« À payer avant le début »** et **« Tu économises »**.
4. Après l'envoi : page **« Mon forfait »** (`#forfait`) : numéro F-1001…, statut « En attente de paiement », montant à payer, planning jour par jour. La page se met à jour toute seule (paiement confirmé, livraisons du jour, statut de chaque commande, bouton « Suivre » vers le suivi habituel).
5. Jusqu'à **22h la veille**, le client peut **changer les plats d'un jour** ou **reporter un jour** (il passe après le dernier jour, en sautant le jour sans livraison ; 2 reports en Semaine, 8 en Mois).
   - Avant le paiement, le total se recalcule.
   - Après le paiement, le prix payé ne change pas ; une différence est indiquée sur le jour concerné : « +X à régler à la livraison » ou « X à te rendre à la livraison ». L'admin voit la même chose sur la commande du jour.

## 3. Paiement avant le début et commandes du jour

- Un forfait envoyé est **« En attente de paiement »** : rien n'est préparé. L'admin appelle le client (téléphone sur la carte), encaisse en espèces, puis clique **« Paiement reçu »** : le forfait passe **« En cours »**.
- Si le paiement arrive après le premier jour prévu, le planning repart de demain : le client ne perd aucun jour.
- **Chaque jour devient une commande normale à 08:00 (heure de Tunis)**, sur le tableau Commandes, colonne « Reçue », avec le badge « Forfait F-1001 · jour 1/6 · Midi · 12:00 – 14:00 » et **« Payé (forfait) »** à la place du total à encaisser. Puis le **workflow V5 sans aucun changement** : En préparation → Prête → Envoyer le livreur (estimation) → En route → Livrée, vu en direct par le client.
- La création est **idempotente** (une seule commande par jour, même avec plusieurs admins, plusieurs onglets, la tâche quotidienne et le signal en même temps : verrou par forfait). Elle se déclenche par le signal `pulse` dès qu'une page du site est ouverte, à l'ouverture des commandes dans l'admin, et par une **tâche quotidienne Vercel** (`vercel.json`, 07:05 UTC = 08:05 à Tunis, à l'heure près sur l'offre Hobby). Une commande créée après sa date (personne sur le site, tâche en retard) porte « Prévu le … » en rouge.
- **Coût en base maîtrisé** : un jour ne devient « dû » qu'après minuit ou à 08:00. Le signal ne fait donc un passage complet qu'une fois par moment de la journée ; entre deux, il ne lit rien de plus dans Upstash (important pour le quota gratuit).
- Quand tous les jours sont passés en commande, le forfait devient **« Terminé »**.

## 4. Espace admin

- Nouvel onglet **« Forfaits »** (entre Commandes et Disponibilité), avec un badge rouge du nombre de forfaits à encaisser, et un son et un message à l'écran à chaque nouveau forfait (en plus des alertes Telegram / push du § 5).
- Onglets « À encaisser », « En cours », « Terminés et annulés ». Chaque carte : client, téléphone, zone, adresse, forfait, dates, créneau, jour de repos, nombre de jours déjà passés en commande, total.
- **« Paiement reçu · montant »** (avec confirmation), **« Détails »** (planning complet avec les options de chaque plat, prix par jour, différences, historique), **« Annuler »** : avant paiement, simple annulation ; en cours, le montant à rendre est calculé et affiché (jours pas encore livrés au prix payé + leur livraison).
- **Production** : plats des forfaits en cours à préparer **aujourd'hui** et **demain** (pour vos achats).
- **Paramètres** : case **« Forfaits affichés sur le site »** (cochée par défaut). Décochée, la section et son lien disparaissent et le serveur refuse les nouvelles demandes ; les forfaits en cours continuent.
- Les commandes du jour apparaissent partout comme des commandes (tableau, vue d'ensemble, historique, alertes visuelles) avec « Forfait · jour n/N ».

## 5. Alertes aux 3 admins (mêmes canaux, mêmes réglages, même groupe Telegram)

- **Nouveau forfait** : « 🧾 Nouveau forfait F-1001 · DUO Semaine / Client … / À encaisser avant le début : 179,400 DT (espèces) / 12 plats · 6 jours · début … · Midi / Livraison · zone / lien admin ».
- **Chaque jour** (à 08:00) : « 🍱 Livraison forfait PL-1050 / F-1001 · jour 2/6 · Midi … / Client … · payé (forfait) » (ou « payé (forfait) + X à encaisser » après un changement plus cher).
- Push, SMS et WhatsApp suivent la même règle. Pour WhatsApp, le modèle approuvé garde ses 4 valeurs ; la valeur « total » indique « payé (forfait) » pour un jour de forfait.
- Le texte des commandes normales est **inchangé** (vérifié par un test). Anti-doublon, nouveaux essais et historique : ceux de la V4/V5, sans changement.

## 6. Sécurité

- **Prix calculés par le serveur** avec les mêmes règles que la page (copie exacte vérifiée par `sync-core --check`) ; un prix envoyé par le navigateur est ignoré.
- **Accès du client à son forfait seulement** : le lien de l'appareil qui a envoyé le forfait contient un jeton secret (comparaison à temps constant). Avec numéro + téléphone (autre appareil), l'accès est **en lecture seule** : pas de jeton, pas d'adresse, aucun changement possible. Le nom et le téléphone ne sont jamais renvoyés au client.
- **Paiement, annulation et liste des forfaits : admin connecté seulement.** Changer ou reporter un jour : jeton du client ou admin.
- Limites de débit : 12 demandes de forfait par heure et par appareil, 60 changements par 10 min, 20 recherches par 10 min ; la tâche quotidienne sans secret est limitée elle aussi.
- Aucun secret ajouté dans le code. `CRON_SECRET` est **facultatif** (voir DEPLOIEMENT-V6.md) et n'est écrit nulle part dans le projet.

## 7. Ce qui n'a pas changé

Design et couleurs, menu, recettes, prix, photos, section Packs, Personnalise, panier, paiement en espèces à la livraison, zones, horaires, frais de livraison (2,000 DT), suivi client, workflow des commandes, estimation d'arrivée, 3 admins, groupe Telegram, numéros et variables, mot de passe, Apparence, Disponibilité, Menu, Notifications & Alertes. Les seuls ajouts visibles en dehors des forfaits : le lien « Forfaits » dans le menu du site, l'onglet « Forfaits » de l'admin, la case dans Paramètres, et la ligne « Payé (forfait) » sur les commandes qui viennent d'un forfait.

## 8. Fichiers

| Fichier | Changement |
|---|---|
| `api/_core.js` (+ copie dans `index.html`) | Offre (6 forfaits, remises, Creamy Steak, boissons), prix d'un forfait, dates (heure de Tunis, jour de repos, 22h la veille), réglage `forfaits`. |
| `api/_forfait.js` (nouveau) | Création, paiement, changement, report, annulation, commandes du jour (idempotent, sous verrou). |
| `api/forfaits.js` (nouveau) | API des forfaits (public / client avec jeton / admin / tâche quotidienne). 9 fonctions Vercel au total (limite Hobby : 12). |
| `api/_lib.js` | Clés Redis des forfaits. |
| `api/_notify.js` | Alertes « Nouveau forfait » et « Livraison forfait » ; textes des commandes normales inchangés. |
| `api/pulse.js`, `api/orders.js` | Déclenchent la création des commandes du jour (au plus une fois par minute) ; réponses inchangées. |
| `api/track.js` | Le suivi indique « Forfait F-… · jour n/N » et « Déjà payé avec ton forfait ». |
| `index.html` | Section Forfaits (design des packs), panneau de composition, page « Mon forfait », onglet admin Forfaits, badge, production, case Paramètres, badges sur les commandes du jour. |
| `vercel.json` | Durée de `api/forfaits.js` et tâche quotidienne (`crons`, une fois par jour : autorisé sur Hobby). |
| `tests/v6.test.mjs`, `tests/e2e_v6.py`, `tests/clock.mjs` (nouveaux) | Tests V6 ; `clock.mjs` sert seulement au test navigateur (horloge du serveur local avancée), jamais chargé par Vercel. |
| `package.json`, `.env.example`, `TESTER.bat`, `README.md`, `docs/RAPPORT-V6.md`, `docs/DEPLOIEMENT-V6.md` | Version 6.0.0, `CRON_SECRET` facultatif, documentation. |

## 9. Base de données

- Upstash Redis comme avant, **aucune migration** : nouvelles clés `plateli:forfait:F-xxxx`, `plateli:forfaits`, `plateli:forfaits-live`, `plateli:forfait-seq`, `plateli:forfait-tick`, `plateli:forfait-done`. Une commande de forfait est une commande normale avec un champ `forfait` en plus.
- Le réglage `forfaits` vaut « affiché » par défaut : **la section apparaît dès le déploiement**. Pour la cacher le temps de préparer les photos ou les affiches : Paramètres → décocher.
- Commandes, menu et réglages existants : non modifiés. Revenir à la V5 est sans risque pour les commandes ; les forfaits en cours ne créeraient alors plus leurs commandes du jour (à reprendre à la main).
- Nouvelles dépendances : **aucune**.

## 10. Résultats des tests (serveur local neuf, base en mémoire, aucun message réel)

| Suite | Commande | Résultat |
|---|---|---|
| Tests automatiques (règles, API, migrations, sauvegarde, mot de passe, V4, V5, V6) | `npm test` | **75 / 75 réussis** (61 existants inchangés + 14 nouveaux V6) |
| Navigateur, forfaits V6 (section, Creamy Steak, 3 plats = 1 livraison, prix avant envoi, page Mon forfait, changement, report, paiement dans l'admin vu en direct, commande du jour à 08:00, workflow complet, lecture seule sur un autre téléphone, réglage Paramètres) | `python tests/e2e_v6.py` | **9 / 9 vérifications réussies**, aucune erreur de page |
| Navigateur, non-régression V5 | `python tests/e2e_v5.py` | **13 / 13 réussies** |
| Navigateur, non-régression V4 | `python tests/e2e_browser.py` | **37 / 37 réussies** |
| Copie des règles page / serveur | `node tools/sync-core.mjs --check` | identiques |

Vérifié aussi à l'œil : bureau (1280 px), téléphone (390 px, sans défilement horizontal), thème sombre « Nuit ».

Corrigé pendant les tests : la recherche par numéro + téléphone donnait au départ le jeton du forfait (donc le droit de changer des jours) ; elle est maintenant en lecture seule. Le suivi d'un jour de forfait affichait « Total 27,830 DT » au lieu de « Déjà payé » ; corrigé (`api/track.js`).

Pas testé pour de vrai : la V6 sur le site en ligne (pas encore déployée) et la tâche quotidienne de Vercel (elle ne tourne qu'en production ; sans elle, les commandes du jour se créent dès qu'une page du site est ouverte).

## 11. Limites et points à valider

- **Encaissement manuel** : pas de paiement en ligne (comme le reste du site). Le forfait ne démarre qu'après votre clic « Paiement reçu ».
- **Plat épuisé après le paiement** : la commande du jour est quand même créée avec le plat prévu (le client a payé). Le client peut changer ce jour jusqu'à 22h la veille ; sinon, appelez-le.
- **Changement après 22h la veille** : refusé par le site ; une demande par téléphone se gère à la main dans la commande du jour.
- **Tâche Vercel Hobby** : elle part entre 08:00 et 08:59 à Tunis. En pratique, la commande se crée à 08:00 dès qu'un admin ou un client a une page ouverte.
- **Affiches, flyers et fiche des packs** : faits avant ces décisions, ils montrent encore les anciens prix, et la fiche ne dit pas que le Creamy Steak est réservé à SOLO Semaine. À mettre à jour avant impression.
- Boissons fraîches exclues des forfaits : décision prise pour garder des « repas ». Pour les ajouter, une ligne dans `api/_core.js` (`FORFAIT_DRINKS`).

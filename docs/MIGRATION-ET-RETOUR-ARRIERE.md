# Migration V3 → V4 et retour arrière

## Ce qui se passe au déploiement (automatique)

Rien à lancer. À la **première lecture du menu** après le déploiement (première visite du site ou de l'admin) :

1. Le serveur prend un verrou court sur le menu (`plateli:lock:state`, 8 s au plus).
2. Il relit le menu et regarde la liste des mises à jour déjà faites : `patches` dans le menu **et** la clé à part `plateli:patches-done`.
3. Si `2026-12-v4` n'y est pas :
   - copie du menu tel quel dans `plateli:state:pre-2026-12-v4` (une seule fois) ;
   - **+1,000 DT** sur chaque plat non supprimé, au prix supérieur à 0, des catégories `bowlita`, `slayta`, `toasts` (13 plats aujourd'hui ; un prix que vous auriez changé est augmenté aussi : 21,500 → 22,500) ;
   - Fresh Glow Bowl → `img/p/fresh-glow-bowl-v4.webp`, Tiramisu Dream → `img/p/tiramisu-dream-v4.webp` (avec le fondu du fond blanc) ;
   - enregistrement du menu, de `patches` et de `plateli:patches-done`, nouvelle version du menu (les pages ouvertes se mettent à jour seules).
4. Toutes les lectures suivantes voient `2026-12-v4` comme fait : **la mise à jour ne repasse jamais**.

Cas couverts par les tests automatiques : deux premières visites à la même seconde ; un rechargement ; l'admin qui envoie `patches: []` ; une ancienne version du site qui réécrit le menu sans `patches` ; un plat supprimé (non modifié) ; Pâtes, Sweet et Drinks (non modifiés).

Les **commandes déjà passées** gardent leurs prix (chaque commande garde une copie figée de ses lignes). Les **paniers** ouverts dans les navigateurs affichent les nouveaux prix dès le rechargement du menu, et le serveur facture toujours le prix actuel.

Nouvelles données créées au fil de l'eau : `soldOut` (ÉPUISÉ) et `blend` (fondu de photo) sur les produits ; clés des alertes (`plateli:notif*`, `plateli:notify-settings`, `plateli:push-subs`, `plateli:vapid`, `plateli:notif-secret`).

### Vérifier après le déploiement

- Site : Oriental Green Bowl **16,000 DT**, Classic Caesar **13,000 DT**, Smoky Chicken Toast **16,000 DT** ; Creamy Carbonara **10,900 DT** (inchangé) ; Tiramisu **10,000 DT** (inchangé).
- Sweet Moments : nouvelles photos du Fresh Glow Bowl et du Tiramisu.
- Admin → Disponibilité et Notifications & Alertes s'ouvrent.

## Retour arrière

### A. Annuler seulement le +1 DT et les photos (code V4 gardé)

Recommandé si seuls les prix posent problème. Dans le dossier du projet, avec les variables Upstash dans `.env.local` (à supprimer ensuite) :

```
npm run rollback-v4            → affiche chaque changement prévu, ne modifie rien
npm run rollback-v4 -- --yes   → applique
```

L'outil retire 1,000 DT aux plats des trois catégories, remet les anciennes photos, et garde tout le reste (disponibilités, autres prix, plats ajoutés, commandes). Le menu d'avant est copié dans `plateli:state:before-rollback-v4`. La mise à jour reste marquée comme faite : elle ne revient pas toute seule. L'outil refuse de tourner deux fois.

### B. Revenir au code V3 (Vercel)

Vercel → Deployments → choisir le dernier déploiement V3 → « … » → **Instant Rollback** (ou « Promote to Production »). Effet immédiat, sans toucher à la base.

À savoir :
- Le menu garde les prix V4 (la V3 ne sait pas les annuler). Pour revenir aussi aux prix V3 : faire **A** avant **B**, ou restaurer une sauvegarde (voir C).
- La V3 ne connaît pas ÉPUISÉ : un plat épuisé redevient commandable. Remettez tout « DISPONIBLE » avant de revenir en arrière.
- Si la V3 enregistre le menu, les champs V4 (`soldOut`, `blend`, `patches`) disparaissent du menu ; la clé `plateli:patches-done` reste, donc en redéployant la V4 **le +1 DT ne s'applique pas une deuxième fois**, et les photos `-v4.webp` retrouvent leur fondu d'elles-mêmes (la page le reconnaît au nom du fichier). Seuls les plats marqués ÉPUISÉ sont à remettre.
- Les alertes push / Telegram / SMS / WhatsApp s'arrêtent (la V3 n'en a pas) ; les clés d'alertes restent dans la base sans gêner.

### C. Restaurer une sauvegarde complète

```
npm run backup                                   → avant toute opération risquée
npm run restore -- backups\fichier.json          → montre ce qui serait restauré
npm run restore -- backups\fichier.json --yes    → remet le menu et les photos
```

Restaurer une sauvegarde d'**avant** la V4 remet les prix d'avant ; le +1 DT ne se réapplique pas (il est marqué comme fait). Faites une sauvegarde juste avant de déployer la V4.

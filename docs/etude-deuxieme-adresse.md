# Étude : si l'adresse vercel.app ne répond pas sur un téléphone

14/12/2026 — étude seulement, rien n'est configuré.

## Ce que l'on sait
- Le téléphone de la caissière a joint Google (connexion, base), mais le site n'a reçu aucune demande de sa part.
- La cause exacte n'est pas prouvée : blocage ou mauvais chemin chez l'opérateur, réglage du téléphone, ou panne passagère.
- **À faire d'abord, gratuit :** sur ce téléphone, ouvrir `acadea-app.vercel.app/version.json` avec ses données mobiles, puis en Wi-Fi, puis avec un autre opérateur. Si un seul réseau échoue, c'est ce réseau.

## Les choix

| Choix | Aide si… | Coût | Travail | Risque |
|---|---|---|---|---|
| **A. Changer de réseau** (ce que disent maintenant les messages) | un seul opérateur est touché | 0 | aucun | dépend de la caissière |
| **B. Nom de domaine propre, toujours chez Vercel** (ex. `app.acadea…`) | l'opérateur bloque seulement le nom « vercel.app » | le nom : environ 10 à 20 $ par an (estimation, à confirmer à l'achat) | petit : environ 1 jour avec les essais | **peut ne rien changer** : c'est le même hébergeur. Plusieurs clients de Vercel signalent même l'inverse, leur domaine bloqué alors que vercel.app marche |
| **C. Deuxième adresse chez Google** (Firebase Hosting), avec un relais pour les paiements | tout Vercel est injoignable, mais Google répond : **le cas constaté** | 10 Go de transfert gratuits par mois, puis 0,15 $ par Go ; plus l'usage du relais | moyen : environ 3 à 5 jours avec un essai complet des paiements | deux sites à mettre en ligne ensemble ; le relais touche l'argent et la sécurité |
| **D. Cloudflare devant Vercel** | le chemin vers Vercel est mauvais | le nom de domaine ; une offre gratuite existe (à confirmer) | 1 à 2 jours | un intermédiaire de plus voit passer les données ; solution non confirmée par Vercel |

## À prévoir pour toute nouvelle adresse (B, C ou D)
- Pour un téléphone, c'est **une autre application** : il faut se reconnecter, réinstaller l'icône et réactiver les notifications.
- Les **brouillons hors connexion restent sur l'ancienne adresse**. Il faut les envoyer avant de changer.
- L'ancienne adresse reste ouverte : personne n'est obligé de changer.
- Il faut autoriser la nouvelle adresse pour la connexion et pour les photos.

## Conseil
1. Faire le petit essai gratuit ci-dessus.
2. Si un seul réseau est touché : choix A, et signaler le problème à l'opérateur.
3. Si cela se répète dans plusieurs écoles : **choix C**, le seul qui corresponde à ce qui a été constaté (Google répond, Vercel non).
4. Le choix B est utile pour l'image d'Acadéa, mais il ne faut pas l'acheter en croyant régler cette panne.

Sources : [Vercel, adresses bloquées par un opérateur](https://vercel.com/kb/guide/how-to-resolve-ip-blocking-issues) · [domaine propre bloqué au Maroc alors que vercel.app marche](https://community.vercel.com/t/custom-domain-times-out-on-vercel-from-as36925-meditelecom-in-morocco-while-vercel-app-works/46941) · [même cas au Nigeria](https://community.vercel.com/t/custom-domain-unreachable-on-glo-nigeria-but-vercel-app-deployment-works/46457) · [tarifs de Firebase Hosting](https://firebase.google.com/docs/hosting/usage-quotas-pricing)

# RÈGLES DE TRAVAIL RAPIDE (Pacifique, 26/12/2026)

**PERMANENTES, pour tous les comptes, présents et futurs. Toute session qui reprend les lit EN PREMIER.**

1. **Mise en ligne aussitôt :** chaque lot fini et vérifié part en ligne tout de suite, sans attendre les autres. Mon OUI est donné d'avance si tous les contrôles sont verts et les captures bonnes (320, 390, ordinateur, chaque rôle, tout en français, aucun code technique, textes justifiés).
2. **Pas de blocage technique :** 15 minutes d'attente au maximum, puis plan B (captures prises sur le site d'essai). Sans plan B : passer à une autre tâche et revenir plus tard. Ne jamais rester à attendre.
3. **Sous-sessions :** quand le travail le permet, le répartir en sous-sessions (3 au maximum) qui ne touchent pas aux mêmes fichiers. La session mère coordonne, vérifie et met en ligne.
4. **Reprise automatique :** à 90 % de la limite des 5 heures, arrêt propre ET reprise programmée toute seule, pour la mère et chaque sous-session. Semaine : rien de nouveau à 96 %, arrêt total à 98 %.
5. **PC :** gros essais sur GitHub ; une seule série lourde à la fois sur le PC ; pause sous 1 Go de mémoire libre ; ne jamais gêner la lecture du terminal par Acadéa Sync.
6. **Compte rendu court :** après chaque mise en ligne, une ligne « version + heure + plan B utilisé ou non ». Ne jamais écrire « tout est fait » sans la liste point par point avec les preuves.
7. **La qualité ne baisse jamais** pour aller plus vite.
8. **Toujours mon OUI pour :** vraies données, argent, firestore.rules, nouveaux espaces de données, terminal, désinstallation, redémarrage du PC ou réglage de Windows, achats. Si un de ces points bloque, le mettre de côté et continuer le reste.

(Si une règle plus ancienne dit le contraire plus bas, ce bloc l'emporte.)

---

# AU DÉBUT DE CHAQUE SESSION (tous les comptes, règle de Pacifique, 15/12/2026)

À faire tout seul, sans attendre que Pacifique envoie un texte :
1. Écrire **uniquement en français simple** : Pacifique n'est pas développeur.
2. Lire **en entier** le texte de reprise : `C:\Users\Pacifique BILOMBI\Documents\AC\TEXTE-DE-REPRISE.md`.
3. Lire la **fin** de la PASSATION : `C:\Users\Pacifique BILOMBI\Documents\AC-sauvegardes-donnees\PASSATION.md` (elle fait foi si elle est plus récente).
4. Vérifier **en lecture seule** l'état réel : version en ligne, règles de la base, PR ouvertes, mise en ligne à moitié faite, autre session mère active, mémoire libre, limites.
5. Faire le **point en 5 lignes** à Pacifique, puis reprendre la file.

Si le PC n’a pas ces deux textes (autre ordinateur, session dans le nuage) : lire `TEXTE-DE-REPRISE.md` puis la fin de `PASSATION.md` depuis le dépôt GitHub **PRIVÉ** `Pacifique-Gdm/acadea-reprise` (par exemple `gh api repos/Pacifique-Gdm/acadea-reprise/contents/TEXTE-DE-REPRISE.md -H "Accept: application/vnd.github.raw"`). Ce dépôt est une copie : le PC reste la référence ; après une mise à jour des textes sur le PC, relancer `node outil/copier.mjs` dans `Documents\Acadea-reprise-prive`. Ne jamais recopier ces textes dans ce dépôt-ci, qui est PUBLIC.

Une sous-session lancée par la session mère suit seulement sa consigne : elle ne fait pas ces étapes. Le texte de reprise est remis à jour **dans son fichier** après chaque étape importante et à chaque arrêt, pas seulement dans les messages.

# Consignes pour les agents (Codex et autres)

Ces règles s'appliquent à **tout agent** qui travaille sur Acadéa. Claude Code lit les mêmes règles dans `CLAUDE.md`.

## Langue
- Écrire **toujours en français** : messages, rapports, descriptions de PR, messages de commit, journaux.
- Le propriétaire n'est pas développeur : employer un français simple.

## Version de l'application et mise en production (obligatoire)
- L'application affiche sa version (par exemple « Version 1.4.2 ») sous « Déconnexion », dans le Menu de chaque rôle. Le numéro vient de `package.json`.
- **Règle de numérotation :**
  - **dernier chiffre** : correction (1.4.2 → 1.4.3) ;
  - **chiffre du milieu** : nouvelle fonctionnalité (1.4.2 → 1.5.0) ;
  - **premier chiffre** : grand changement (1.4.2 → 2.0.0).
- **Dans chaque PR vers `main`**, avant de demander la mise en production :
  ```bash
  node scripts/release/version-bump.mjs <correction|fonctionnalite|majeur> "Description simple du changement"
  ```
  Cette commande augmente le numéro (`package.json`, `package-lock.json`) et ajoute la section du changement en tête de `CHANGELOG.md`, la liste versionnée des changements.
- **Le contrôle GitHub `version-check` refuse la PR** si le numéro n'a pas été augmenté selon la règle ou si `CHANGELOG.md` n'est pas complété.
- **Toute mise en production passe par une seule procédure :**
  ```bash
  bash scripts/release/ship-lot.sh <numéro de PR>
  ```
  Elle fait, dans l'ordre :
  1. elle refuse une PR en brouillon, puis attend que tous les contrôles soient verts (un contrôle sauté est refusé, sauf `offline-staging-e2e`) ;
  2. elle vérifie la version et `CHANGELOG.md` ;
  3. elle fusionne la PR, construit la version et fait 9 vérifications **avant** la mise en ligne ;
  4. elle met en ligne, puis refait 9 vérifications ;
  5. elle donne la commande de retour arrière et note la version dans le journal.

  Elle s'arrête au moindre échec. Ne jamais mettre en ligne autrement.
- **PR en brouillon (24/12/2026) :** les contrôles lourds (`preproduction-ci`, `authenticated-emulator-ci`, `captures-locales`) ne tournent pas ; seul `version-check` tourne. Ils partent tout seuls quand la PR sort de brouillon. Un contrôle sauté n'est jamais un contrôle vert.
- Un lot peut aller en production dès qu'il est prêt, à n'importe quelle heure, à condition que toutes ces sécurités soient respectées.
- **Une seule mise en ligne à la fois**, toujours.
- **Règle des 15 minutes (19/11) :** une session qui attend le message d'une autre depuis plus de 15 minutes n'attend plus. Elle vérifie elle-même :
  - qu'aucune mise en ligne ne tourne ;
  - que `main` n'a pas bougé.

  Puis elle avance sans attendre.
- Si `ship-lot.sh` s'arrête après la fusion (coupure réseau, par exemple), la mise en ligne n'est pas faite. On la reprend à l'étape 4 du script : construction, 9 vérifications, mise en ligne, 9 vérifications.

## Deux comptes à tour de rôle (règle de Pacifique, 14/12/2026)
- Pacifique fait travailler **deux comptes à tour de rôle**, à pleine puissance. **Un seul compte travaille à la fois** (une seule session mère active) : le compte qui reprend écrit d'abord « REPRISE par l'autre compte » dans la PASSATION.
- **Limite des 5 heures à 90 % : arrêt propre immédiat, sans reprise programmée sur ce compte.** Rien à moitié fait, sous-sessions arrêtées, **tout poussé sur GitHub** (aucun travail seulement sur le PC), PASSATION et TEXTE-DE-REPRISE à jour (deux copies, `cmp`), puis le **texte de reprise complet en un seul bloc** est donné à Pacifique, qui le colle dans l'autre compte.
- Le TEXTE-DE-REPRISE est mis à jour après **chaque mise en ligne et chaque étape importante**, pour être prêt à tout moment.
- **Priorités** si tout ne peut pas être fini : (a) ce qui n'existe que sur le PC, à mettre à l'abri ; (b) les lots presque prêts ; (c) la section obligatoire partout et sa règle ; (d) le Passage d'année avec les corrections de Pacifique. Mieux vaut moins de lots finis proprement que beaucoup à moitié.
- **Rapport court à chaque version :** numéro, ce qui change, % des 5 heures et de la semaine.

## Sous-sessions (règle permanente de Pacifique, 1/12/2026)
- **Mémoire (14/12/2026) : trois sous-sessions permises. La 3e est mise en pause seulement quand la mémoire libre descend sous 1 Go, et reprend dès qu'elle remonte au-dessus de 1 Go. Sous 0,5 Go : pause courte de toutes les sous-sessions sauf une.**
- Quand une sous-session a fini son travail et que la session mère l'a mis en ligne (ou mis en attente de la décision de Pacifique), la session mère la remplace automatiquement par la sous-session suivante, dans l'ordre des chantiers de Pacifique, sans lui redemander.
- Toutes les autres règles restent : une seule mise en ligne à la fois, par la session mère (`ship-lot.sh`) ; un seul essai à la fois sur le site d'essai ; arrêt propre à 90 % de la limite d'utilisation.

## Vitesse (règles permanentes de Pacifique, 2/12/2026, pour tous les comptes et toutes les sessions)
Objectif : aller beaucoup plus vite, sans perdre la sécurité.
1. Lot d'affichage (aucun montant, aucune règle de la base) : sur le PC, lancer seulement les tests liés au changement ; la suite complète est faite par les contrôles GitHub. Jamais deux fois la suite complète pour un même lot.
2. Regrouper 2 ou 3 petits lots dans une seule mise en ligne.
3. Essais sur le site d'essai courts : seulement l'écran changé. EXCEPTION : les lots qui touchent l'argent gardent l'essai complet, montants au centime.
4. Sous-sessions et mémoire : voir « Sous-sessions » ci-dessus (règle du 14/12/2026).
5. Moins de surveillance : la session mère n'attend que les fins de tâches.
6. Un test qui dépasse le temps parce que le PC est lent ne bloque pas un lot si GitHub le passe au vert.
7. Rapports courts : seulement ce qui change, la version vérifiée et la commande de retour arrière.

Ce qui NE change PAS : `ship-lot.sh` refuse toute mise en ligne si un contrôle GitHub est rouge ; anciens tests selon la règle « Anciens tests » ci-dessous ; son oui en 3 lignes pour les règles de la base et les vraies données ; une seule mise en ligne à la fois.

## Méthode du petit lot d'affichage (validée par Pacifique le 2/12/2026, lot 1.53.3 ; à appliquer d'office)
Pour tout petit lot d'affichage (aucun montant, aucune règle de la base) :
1. Pacifique liste les points ; pas de maquette.
2. Une sous-session fait le lot : nouvelle branche depuis `origin/main` à jour, version « correction », tests liés seulement.
3. Ancien test à changer : la sous-session demande à la session mère AVANT toute modification ; la mère applique la règle « Anciens tests » ci-dessous (décide seule si le test n'est pas dangereux, sinon transmet à Pacifique et renvoie son accord mot pour mot).
4. Essai COURT sur l'écran changé, captures à 320 et 1440 px des points demandés, données de l'essai effacées, adresse du site d'essai remise.
5. La session mère vérifie les contrôles GitHub verts et regarde elle-même les captures, point par point.
6. Si c'est bon : `ship-lot.sh` tout de suite, sans nouvel essai ni nouvelle question.
7. Tout AUTRE petit défaut vu : noté dans la PASSATION (« Petit lot groupé — défauts en attente ») pour le lot suivant, pas corrigé ; mise en ligne quand même. Seules exceptions qui bloquent : un montant faux, ou une donnée visible par quelqu'un qui ne devrait pas la voir.
8. Rapport court : ce qui change, version vérifiée, commande de retour arrière ; PASSATION mise à jour aux deux endroits.

## Pas de blocage technique (règle permanente de Pacifique, 25/12/2026)

Pour la session mère, les sous-sessions et Acadéa Sync.

1. Un blocage technique qui n'est pas une vraie erreur du code (images GitHub qui n'arrivent pas, téléchargement, serveur lent, outil muet) : 15 minutes d'attente au maximum, puis plan B, sans attendre un message de Pacifique.
2. Plan B des captures : la version va d'abord sur le SITE D'ESSAI ; la mère y prend et regarde les captures finales (320, 390, ordinateur, chaque rôle concerné). Si elles sont bonnes et les contrôles verts, elle met sur le vrai site. Le compte rendu dit que les captures viennent du site d'essai.
3. Sans plan B possible : passer à une autre tâche et revenir plus tard ; ne jamais attendre sans rien faire.
4. La qualité ne baisse jamais : contrôles verts, captures regardées, rien qui dépasse à 320, tout en français.
5. Demandent toujours le oui de Pacifique : vraies données, argent, firestore.rules, terminal, désinstallation, redémarrage du PC, réglage de Windows, achats.

Après chaque mise en ligne, une ligne : version, heure, « plan B utilisé » ou non.

## Titres et notes uniformes (règle permanente de Pacifique, 26/12/2026)
- Partout, pour tous les rôles : titres d'écran et notes sous les titres comme l'écran « Contrôle » ; titres de tiroir et de fenêtre d'un même style. Une seule règle, `src/styles/titres.css` ; PDF inchangés.
- Un écran n'écrit jamais la taille ni la couleur d'un titre ou d'une note : `<h1>`, `<h2>`, `<h3>` suffisent, `class « titre-fenetre »` pour une petite fenêtre, `<p className="note-titre">` pour une note. L'essai `src/styles/titres.test.ts` refuse le reste.

## Textes justifiés (règle permanente de Pacifique, 25/12/2026, précisée le 29/12/2026)

- Tout texte de DEUX LIGNES OU PLUS est justifié, avertissements, bandeaux et petits textes d'explication compris : onglets, modules, notes sous les titres, tiroirs, fenêtres, tous les rôles.
- Une seule ligne, et la dernière ligne d'un paragraphe : comme avant (à gauche, ou au centre si le texte est centré).
- JAMAIS justifiés : titres, boutons, onglets, tableaux, chiffres, étiquettes courtes (statuts, pastilles), champs de formulaire. Les PDF ne changent pas.
- Exception (Pacifique, 25/12/2026) : les petites lignes d'information « Ajouté par… le… », « Modifié par… le… », « Validée par… le… » ne sont pas justifiées : texte normal à gauche.
- SANS coupure automatique des mots, sur aucun écran (Pacifique, 29/12/2026). Si l'espace entre les mots est laid à 320 px, raccourcir la phrase.
- UNE SEULE règle : `src/styles/textesJustifies.css`. Un écran écrit ses textes dans un `<p>` (ou ajoute `data-texte` à un autre élément) et n'écrit jamais sa propre justification. Essai : `e2e/textes-justifies.local.spec.ts`.

## Anciens tests (règle permanente de Pacifique, 14/12/2026, pour tous les comptes et toutes les sessions)
- **Pas dangereux** = affichage, mise en page, couleurs, textes, libellés, noms, dates, ordre des éléments, icônes, animations, captures. L'accord de Pacifique n'est plus nécessaire : la **session mère** décide seule (jamais une sous-session) et note dans la PASSATION : fichier, ligne, ancien → nouveau, raison en une ligne.
- **Dangereux** (oui de Pacifique AVANT, comme avant) = un test qui protège l'ARGENT (montants, calculs, caisse, paiements, frais, arriérés, résumés), les DROITS (qui voit quoi, sections, rôles, Super admin sans finances, une école ne voit jamais une autre), les RÈGLES DE LA BASE, les VRAIES DONNÉES, la SÉCURITÉ ou la vie privée.
- Dans tous les cas : un test n'est changé que parce que Pacifique a demandé le changement qu'il décrit ; JAMAIS pour cacher une erreur ou faire passer au vert. En cas de doute : c'est dangereux, demander à Pacifique.

## Sécurité et données
- Ne jamais ouvrir `.env*` ni `service-account.json`.
- Ne jamais modifier une donnée de production sans l'accord explicite du propriétaire.
- Ne pas modifier les limites des opérations financières ni les limites anti-abus sans le dire au propriétaire.
- Une seule branche par lot, à partir de `main`. Pour chaque correction, écrire un test qui échoue avant et passe après.

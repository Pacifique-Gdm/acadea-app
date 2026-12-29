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

RÈGLE ABSOLUE : écrire UNIQUEMENT en français, chaque phrase sans exception (messages, notes courtes entre deux actions, explications d'erreur, résumés de mesure, messages de commit, descriptions de PR). Vérifier chaque phrase avant de l'écrire ; une phrase sortie en anglais est réécrite aussitôt en français.

# Consignes pour Claude Code

Les règles communes à tous les agents (langue, version, mise en production, sécurité) sont dans **`AGENTS.md`**. Elles s'appliquent entièrement à Claude Code.

En résumé, pour la version et la mise en production :
- **Dans chaque PR :**
  ```bash
  node scripts/release/version-bump.mjs <correction|fonctionnalite|majeur> "Changement"
  ```
  - correction : dernier chiffre ;
  - fonctionnalité : chiffre du milieu ;
  - grand changement : premier chiffre.

  La commande complète aussi `CHANGELOG.md`. Le contrôle GitHub `version-check` refuse sinon la PR.
- **Mise en production, uniquement par :**
  ```bash
  bash scripts/release/ship-lot.sh <PR>
  ```
  Elle exige des contrôles verts et fait 9 vérifications avant et 9 après la mise en ligne. Le retour arrière est donné ; arrêt au moindre doute.
- **Langue :** toujours écrire en français simple (messages, PR, commits, journaux).
- **Toujours répondre en français, sans exception :** chaque message à l'utilisateur est en français, même les messages courts pendant le travail (« je lance les tests… »), les questions, les boutons, les résumés de fin de tour et les comptes rendus des autres sessions. Jamais une phrase en anglais. Seuls les commandes, les noms de fichiers et le code restent tels quels.
- **Vitesse (2/12/2026) :** lot d'affichage = tests liés seulement sur le PC (GitHub fait la suite complète, jamais deux fois pour un lot) ; 2 ou 3 petits lots par mise en ligne ; essais courts sauf lots d'argent (essai complet au centime) ; sous-sessions selon la règle de mémoire du 14/12 (ci-dessous) ; la mère n'attend que les fins de tâches ; un test lent à cause du PC ne bloque pas si GitHub est vert ; rapports courts (changement, version vérifiée, retour arrière). Inchangé : `ship-lot.sh` refuse si un contrôle est rouge, anciens tests selon la règle du 14/12 (ci-dessous), oui en 3 lignes pour règles de la base et vraies données, une seule mise en ligne à la fois. Détail dans `AGENTS.md`.
- **Petit lot d'affichage (2/12/2026) :** pas de maquette ; une sous-session, tests liés ; ancien test selon la règle du 14/12 (ci-dessous) ; essai court, captures 320 et 1440 ; la mère vérifie contrôles GitHub verts et captures point par point, puis `ship-lot.sh` tout de suite ; autres petits défauts notés pour le lot suivant, sans bloquer (sauf montant faux ou donnée visible par qui ne doit pas la voir) ; rapport court. Détail dans `AGENTS.md`.
- **Pas de blocage technique (25/12/2026) :** blocage qui n'est pas une erreur du code = 15 minutes au maximum, puis plan B (captures sur le site d'essai, regardées par la mère) ; sans plan B, autre tâche et retour plus tard ; qualité inchangée ; oui de Pacifique toujours nécessaire pour vraies données, argent, règles de la base, terminal, désinstallation, redémarrage, Windows, achats. Après chaque mise en ligne : version, heure, « plan B utilisé » ou non. Détail dans `AGENTS.md`.
- **Anciens tests (14/12/2026) :** PAS dangereux (affichage, mise en page, couleurs, textes, libellés, noms, dates, ordre des éléments, icônes, animations, captures) = la session mère décide seule (jamais une sous-session) et note dans la PASSATION fichier, ligne, ancien → nouveau, raison en une ligne. DANGEREUX = un test qui protège l'argent, les droits (qui voit quoi, sections, rôles, Super admin sans finances, une école ne voit jamais une autre), les règles de la base, les vraies données, la sécurité ou la vie privée → oui de Pacifique AVANT. Toujours : un test ne change que pour un changement demandé par Pacifique, jamais pour cacher une erreur ou passer au vert ; doute = dangereux. Détail dans `AGENTS.md`.
- **Deux comptes à tour de rôle (14/12/2026) :** un seul compte (une seule session mère) travaille à la fois ; celui qui reprend écrit d'abord « REPRISE par l'autre compte » dans la PASSATION. À 90 % de la limite des 5 heures : arrêt propre immédiat SANS reprise programmée, tout poussé sur GitHub, PASSATION et TEXTE-DE-REPRISE à jour (deux copies, `cmp`), puis texte de reprise complet donné à Pacifique en un seul bloc. TEXTE-DE-REPRISE à jour après chaque mise en ligne et chaque étape importante. Priorités : travail seulement sur le PC, lots presque prêts, section obligatoire et sa règle, Passage d'année. Rapport par version : numéro, changement, % des 5 heures et de la semaine. Détail dans `AGENTS.md`.
- **Sous-sessions (mémoire, 14/12/2026) :** trois permises ; la 3e en pause seulement sous 1 Go libre, reprise dès qu'elle remonte au-dessus de 1 Go ; sous 0,5 Go, pause courte de toutes sauf une. Quand une sous-session a fini et que la mère l'a mise en ligne (ou en attente de la décision de Pacifique), la mère la remplace automatiquement par la suivante dans l'ordre des chantiers, sans redemander. Restent : une seule mise en ligne à la fois (`ship-lot.sh`), un seul essai à la fois sur le site d'essai, arrêt propre à 90 %.
- **Titres et notes uniformes (26/12/2026) :** partout, titres d'écran et notes sous les titres comme « Contrôle », titres de tiroir d'un même style ; une seule règle, `src/styles/titres.css`.
  Un écran n'écrit jamais leur taille ni leur couleur : `<h1>` à `<h4>`, « titre-fenetre », « note-titre » (essai `src/styles/titres.test.ts`). Détail dans `AGENTS.md`.
- **Textes justifiés (25/12/2026, précisé le 29/12/2026) :** partout, tout texte de deux lignes ou plus est justifié, avertissements, bandeaux et explications compris, SANS coupure automatique des mots ; si l'espace est laid à 320 px, raccourcir la phrase ; jamais titres, boutons, onglets, tableaux, chiffres, étiquettes courtes, champs, ni noms coupés ; PDF inchangés. Une seule règle, `src/styles/textesJustifies.css` : un `<p>` suffit, aucun écran n'écrit la sienne. Détail dans `AGENTS.md`.
- Exception (Pacifique, 25/12/2026) : les petites lignes d'information « Ajouté par… le… », « Modifié par… le… », « Validée par… le… » ne sont pas justifiées : texte normal à gauche.

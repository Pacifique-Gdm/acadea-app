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
- **Vitesse (2/12/2026) :** lot d'affichage = tests liés seulement sur le PC (GitHub fait la suite complète, jamais deux fois pour un lot) ; 2 ou 3 petits lots par mise en ligne ; essais courts sauf lots d'argent (essai complet au centime) ; une seule sous-session sous 1 Go libre, deux au plus sinon ; la mère n'attend que les fins de tâches ; un test lent à cause du PC ne bloque pas si GitHub est vert ; rapports courts (changement, version vérifiée, retour arrière). Inchangé : `ship-lot.sh` refuse si un contrôle est rouge, aucun ancien test sans accord avant, oui en 3 lignes pour règles de la base et vraies données, une seule mise en ligne à la fois. Détail dans `AGENTS.md`.
- **Petit lot d'affichage (2/12/2026) :** pas de maquette ; une sous-session, tests liés ; ancien test seulement avec l'accord de Pacifique donné avant ; essai court, captures 320 et 1440 ; la mère vérifie contrôles GitHub verts et captures point par point, puis `ship-lot.sh` tout de suite ; autres petits défauts notés pour le lot suivant, sans bloquer (sauf montant faux ou donnée visible par qui ne doit pas la voir) ; rapport court. Détail dans `AGENTS.md`.
- **Sous-sessions :** deux actives à la fois au plus (une seule sous 1 Go libre). Quand une sous-session a fini et que la mère l'a mise en ligne (ou en attente de la décision de Pacifique), la mère la remplace automatiquement par la suivante dans l'ordre des chantiers, sans redemander. Restent : une seule mise en ligne à la fois (`ship-lot.sh`), un seul essai à la fois sur le site d'essai, arrêt propre à 90 %.

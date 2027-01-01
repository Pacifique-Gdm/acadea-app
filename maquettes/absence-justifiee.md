# Maquette « Absence justifiée » et « Fiche de présence » du parent (29/12/2026)

**Maquette seulement, ne pas fusionner.** Rien n'est changé dans l'application. Noms, école et dates fictifs (les demandes se passent le mardi 12/01/2027 ; les fiches, les PDF et les demandes validées, le mercredi 13/01/2027 au soir).

- Page à ouvrir dans un navigateur : `absence-justifiee.html`
- Images : `absence-justifiee-captures/` (20 écrans ; à 320, 390 et 1440, sauf les deux PDF A4, en une image)

## Résumé en 3 lignes

- **Ce qui change :** le parent demande une absence justifiée et lit la fiche de présence de ses enfants depuis son Menu. Le Directeur de discipline ou l'Administrateur répond. L'absence validée se compte à part.
- **Ce qui ne change pas :** les présences enregistrées, le terminal, les congés du personnel, les finances, la séparation entre écoles.
- **Retour arrière :** remettre la version précédente. Les demandes restent rangées sans effet et les absences redeviennent « Absent ».

Changement de `firestore.rules` : aucun. Nouvel espace de données : aucun. Nouveau fichier `api/*.js` : aucun.

## Écrans

| N° | Écran | Ce qu'il montre |
|---|---|---|
| 1 | Parent, Menu | « Absence justifiée » et « Fiche de présence » dans « Mes enfants » |
| 2 | Parent, formulaire | Petits onglets, un ou plusieurs de ses enfants, dates, motif, « Soumettre » |
| 3 | Parent, « Autre » | Motif à préciser ; refus d'une deuxième demande pour le même jour |
| 4 | Parent, historique | En attente (il peut annuler), validée, refusée avec la raison, annulée |
| 5 | Parent, messages | La réponse, jamais le motif ; « Non lu » sur les trois |
| 6 | Directeur de discipline, Menu | « Absences justifiées » avec le nombre de demandes en attente |
| 7 | Directeur de discipline, demandes | Ses sections ; valider ou refuser |
| 8 | Directeur de discipline, refus | La raison est obligatoire |
| 9 | Administrateur | Toute l'école ; la première réponse compte, le nom est gardé |
| 10 | Demandes validées | Annuler une validation faite par erreur |
| 11 | Absence apportée en personne | Enregistrée par le directeur, validée tout de suite |
| 12 | Directeur des études | Ses sections, lecture seule, trois filtres égaux |
| 13 | Enseignant | « Absence justifiée », sans motif |
| 14 | Fiche de présence de la classe | Nom figé, bouton « PDF » avec son texte, totaux séparés (image « glissee » : la fiche glissée vers les jours) |
| 15 | Aperçu du PDF | Titre, bouton « PDF » et ✕ de même taille |
| 16 | Demandes refusées | La raison et le nom de celui qui a refusé |
| 17 | PDF A4 de la classe | Totaux, sans motif |
| 18 | Parent, fiche de présence | La semaine de son enfant, motif à l'écran seulement |
| 19 | Parent, fiche de présence | Un retard avec l'heure d'arrivée, une absence |
| 20 | PDF A4 du parent | Son enfant seulement, sans motif |

## Réponses

- **Cadre vert dans les menus :** il était seulement dans la maquette, pour montrer où toucher. Il est enlevé. Dans Acadéa, il n'apparaît qu'au passage de la souris (`src/components/ui/MenuFamilies.tsx`, ligne 93).
- **Petits onglets :** ceux de « Vacances et congés » (`src/modules/leave/SchoolLeaveDrawer.tsx`, lignes 128 à 131). Ils sont écrits dans cet écran : au moment du code, ils deviendraient un composant commun.
- **Modèle de tiroir :** « Vacances et congés » (`src/modules/leave/SchoolLeaveForms.tsx`) : les boutons suivent tout de suite le formulaire, et le bouton d'ajout est en haut de la liste.
- **Tiroir en pleine largeur au téléphone :** aujourd'hui, le tiroir commun garde une marge de 12 points de chaque côté (`src/components/ui/AdminDrawer.tsx`).
- **Colonne des noms :** aujourd'hui, elle disparaît déjà quand on fait défiler (`src/components/discipline/DisciplineAttendanceDrawer.tsx`, lignes 572 à 595). Correctif proposé : la figer, comme dans la fiche consolidée des cotes (`src/modules/teacher/ConsolidatedGradesView.tsx`, ligne 69).
- **« Présente / Absente » :** le tableau actuel fait déjà l'accord (`weekStatusLabel`, `src/utils/attendancePdf.ts`).
- **Bouton « PDF » :** petite icône et mot « PDF », jamais « Télécharger », dans la ligne de filtres de Présence, la fiche du parent et l'aperçu (règle du 29/12/2026, qui annule l'icône seule).
- **Ancien test :** `src/components/ui/toutesLesRangees.test.ts`, ligne 363, « aucun téléchargement en icône seule : « PDF » est écrit », n'a plus besoin de changer pour la fiche de présence.

## Fiche de présence du parent : étude

- **Ce qui existe :** l'onglet « Enfants » montre la photo, la classe, les frais, les paiements et les vacances. Aucune présence. Le parent reçoit seulement un message pour une absence. Pas de doublon.
- **Lecture de ses enfants seulement :** la règle actuelle (`firestore.rules`, ligne 1969) laisse déjà un parent lire les présences enregistrées de ses enfants, et d'eux seuls. Elle ne suffit pas : l'heure d'arrivée, « Absent » en fin de cours et le motif sont connus du serveur seulement.
- **Moyen proposé :** une nouvelle action de lecture dans `api/provision-school-account.js`, qui existe déjà. Le serveur vérifie que l'enfant est lié à ce parent, dans son école, puis renvoie la semaine de cet enfant. L'action actuelle du directeur refuse les parents et reste fermée.
- **Même calcul que la fiche du directeur :** « En attente », « À vérifier » et « Vacances » peuvent donc aussi apparaître pour le parent.

## Choix à confirmer

1. **Tiroirs en pleine largeur au téléphone :** seulement ces écrans, ou tous les tiroirs d'Acadéa ?
2. **Aperçu du PDF :** il est commun à tous les PDF d'Acadéa (`src/utils/pdf.ts`, lignes 1896 à 1904). « Télécharger » devient « PDF », « Fermer » devient ✕, partout. « Ouvrir le PDF », « Imprimer », « - » et « + » existent aussi et ne sont pas dessinés ici : leur sort n'est pas décidé.

Le code attend le oui de Pacifique et la mise en ligne des PR 429, 431 et 430.

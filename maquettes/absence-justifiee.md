# Maquette « Absence justifiée » (29/12/2026)

**Maquette seulement, ne pas fusionner.** Rien n'est changé dans l'application. Noms, école et dates fictifs (les demandes se passent le mardi 12/01/2027 ; la fiche, le PDF et les demandes validées, le mercredi 13/01/2027 au soir).

- Page à ouvrir dans un navigateur : `absence-justifiee.html`
- Images : `absence-justifiee-captures/` (15 écrans, à 320, 390 et 1440)

## Résumé en 3 lignes

- **Ce qui change :** le parent demande une absence justifiée depuis son Menu. Le Directeur de discipline ou l'Administrateur répond. L'absence validée s'affiche « Absence justifiée » et se compte à part.
- **Ce qui ne change pas :** les présences enregistrées, le terminal, les congés du personnel, les finances, la séparation entre écoles.
- **Retour arrière :** remettre la version précédente. Les demandes restent rangées sans effet et les absences redeviennent « Absent ».

Changement de `firestore.rules` : aucun. Nouvel espace de données : aucun (fiches dans `staffAttendance`, lu et écrit par le serveur seulement). Nouveau fichier `api/*.js` : aucun.

## Écrans

| N° | Écran | Ce qu'il montre |
|---|---|---|
| 1 | Parent, Menu | « Absence justifiée » dans la famille « Mes enfants » |
| 2 | Parent, formulaire | Un ou plusieurs de ses enfants, dates (aujourd'hui par défaut), motif, « Soumettre » |
| 3 | Parent, « Autre » | Motif à préciser ; refus d'une deuxième demande pour le même jour |
| 4 | Parent, historique | En attente (il peut annuler), validée, refusée avec la raison, annulée |
| 5 | Parent, messages | La réponse, jamais le motif ni la raison du refus |
| 6 | Directeur de discipline, Menu | « Absences justifiées » avec le nombre de demandes en attente |
| 7 | Directeur de discipline, demandes | Ses sections ; valider ou refuser ; cas où le message « absent » est déjà parti |
| 8 | Directeur de discipline, refus | La raison est obligatoire |
| 9 | Administrateur | Toute l'école ; la première réponse compte, le nom est gardé |
| 10 | Demandes validées | Annuler une validation faite par erreur ; un élève qui a pointé reste présent |
| 11 | Absence apportée en personne | Enregistrée par le directeur, validée tout de suite |
| 12 | Directeur des études | Ses sections, lecture seule, motif visible |
| 13 | Enseignant | « Absence justifiée » dans « Mes élèves », sans motif |
| 14 | Fiche de présence | « Absence justifiée » sans le motif ; présences, absences et absences justifiées comptées séparément (au téléphone, une image de plus montre la fiche glissée vers les jours) |
| 15 | PDF | PDF du Directeur de discipline, avec le motif ; le Super admin n'a pas ce PDF |

## Choix de la maquette à confirmer

1. **Totaux :** les absences justifiées sont comptées à part (« Absences 2 » et « Absences justifiées 6 »), selon la décision 3 de Pacifique : ni absence, ni sanction. Elles ne sont donc pas écrites « dont justifiées » sous les absences.
2. **Motifs proposés :** Maladie, Rendez-vous médical, Deuil, Raison familiale, Autre (à préciser).
3. **Annulation d'une validation :** l'élève redevient « Absent » et le parent est prévenu.
4. **Absence en personne :** elle est validée tout de suite, sans deuxième réponse.
5. **Motif et fiche de présence :** l'écran de la fiche ne montre pas le motif ; le PDF des rôles autorisés le montre. C'est la lecture la plus stricte des décisions.

Le code attend le oui de Pacifique et la mise en ligne des PR 429, 431 et 430.

# Modifier un horaire déjà publié : contrôle automatique des conflits

Étude et maquette seulement (26/12/2026, version 1.104.6). Aucun code de l'application n'est changé.

- Maquette : `maquettes/horaire-conflits.html` (à ouvrir dans un navigateur ; 11 écrans, données fictives).
- Captures : `maquettes/horaire-conflits-captures/` (320, 390 et 1440, en clair et en sombre).

## 1. L'essentiel

1. **Aujourd'hui, on ne peut pas déplacer un cours à la main.** Pour changer un horaire publié, le Directeur des études change une attribution ou une disponibilité, puis refait un horaire entier : « Générer », « Vérifier », « Valider », « Publier ».
2. **Les contrôles de conflits existent déjà presque tous** et sont faits deux fois : à l'écran, puis par le serveur. On les réutilise, on n'en écrit pas d'autres.
3. **Il manque** : la date de départ, le déplacement d'un cours, la liste « À replacer », la comparaison avant et après, les messages et le retour en arrière.
4. **Le Parent ne voit pas l'horaire dans Acadéa**, et il n'existe pas de compte Élève. Le message au parent doit donc contenir lui-même les changements.
5. **Une solution existe sans nouvel espace de données, sans changement de `firestore.rules` et sans lecture en plus chaque jour** (partie 5).

## 2. Ce qui existe et ce qui manque

| Partie | Existe déjà | Manque |
|---|---|---|
| Écran Horaires | `src/modules/studies/StudySchedulesModule.tsx` : générer (181), vérifier (219), valider et publier (225) | Bouton « Modifier », déplacement d'un cours |
| Changer sans tout refaire | « Conserver l'horaire existant et intégrer uniquement les changements » : `incrementalSchedule.ts:57` garde les cours encore bons | Si un cours n'a plus de place, tout est refusé avec un seul message (ligne 201), sans dire lequel |
| Publication | Serveur : `api/_lib/timetableWorkflow.js:41`. Tout est relu et contrôlé, l'ancien horaire est remplacé d'un coup (141) | Une date de départ : aujourd'hui, le changement est immédiat |
| Versions et archives | Chaque version reste dans la liste, jamais effacée (`timetablePersistence.ts:59`) | Reprendre une ancienne version. `StudyScheduleHistory.tsx` existe mais aucun écran ne l'utilise |
| Heures réservées et libres | `blockedHours.ts:46`, copie gardée avec chaque horaire (`timetableWorkflow.js:151`) | Rien |
| Jours de repos, indisponibilité chaque semaine | `studySchedule.ts:46` et `47`. Après publication, seule « Une seule date » se demande (`api/_lib/unavailabilityCourses.js:19`) | Rien |
| Une seule date, congés | « Enseignant en congé », « Enseignant indisponible » dans l'horaire publié : `api/_lib/teacherAway.js:15`, `StudySchedulesModule.tsx:165` | Les montrer pendant la modification, à partir de la date de départ |
| Classes sans enseignant du jour | `api/_lib/schoolLeave.js:91`, `api/_lib/teacherUnavailabilityRules.js:51` | Rien. Ce n'est pas « À replacer » : ici, c'est l'absence d'un jour |
| Vacances et congés de l'école | `api/_lib/leaveRules.js:39` et `43` | Prévenir si la date de départ tombe pendant les vacances |
| Classes à options (réunies ou séparées) | `studyCourseGroups.ts` : deux cours qui partagent des élèves ne se croisent jamais | Déplacer un cours commun pour toutes ses options ensemble |
| CTEB + Secondaire | Deux documents publiés ensemble (`sectionTimetable.ts:62`, `timetableWorkflow.js:143`) | La même date de départ pour les deux |
| « Mon horaire » (enseignant) | `TeacherPortal.tsx:112`, lit seulement l'horaire publié actif (`teacherPortalService.ts:64`) | Rien : il change tout seul le jour venu |
| Horaire publié (autres rôles) | `api/_lib/publishedTimetableRead.js:53` : Administrateur, Secrétaire, Directeurs, Enseignant, Conseiller pédagogique | Rien |
| Parent et élève | Rien : le Parent n'est pas dans la liste des lecteurs (`publishedTimetableRead.js:12`) | Le message seulement. Un écran « Horaire de mon enfant » serait un autre chantier |
| Rappel du premier cours | `api/_lib/firstCourseReminder.js:89`, toutes les 10 minutes | Rien, si l'horaire change avant le premier rappel du jour |
| Présences du personnel | `api/_lib/presenceDay.js:55` lit l'horaire publié actif, **même pour un jour passé** | Juger un jour passé avec l'horaire de ce jour-là (HC24) |
| PDF | `studySchedulePdf.ts`, `publishedTimetableView.ts:51` | La mention « À partir du… » sur une version pas encore commencée |
| Messages dans Acadéa | Un message personnel par personne, comme pour les cotes (`api/_lib/gradePublication.js`) | Un message « horaire » pour l'enseignant et le parent |
| Sonnerie du téléphone | `functions/src/push/personalNotification.ts:24` : liste fermée de messages qui sonnent | Ajouter l'horaire à cette liste (HC21) |
| Périodes et vacations | Une période ou une classe utilisée par un horaire publié ne se change pas (`api/_lib/studyPeriodMutations.js:48`) | Rien : cette protection reste |

## 3. Les conflits à contrôler

Moments actuels : **V** = bouton « Vérifier », **S** = serveur, à « Valider » puis à « Publier ». « Générer » évite aussi ces conflits.

| Conflit | Contrôlé aujourd'hui | Code (`scheduleValidation.ts`, sauf mention) | Changement proposé |
|---|---|---|---|
| Enseignant pris deux fois (heures réelles, donc aussi entre deux vacations) | Oui, V et S | ligne 46 | Dire avec quel cours |
| Enseignant pris dans une autre section | Oui, V et S | `sectionTimetable.ts:144` et `159` | Le message dit seulement « indisponible » : dire « déjà un cours dans la section Primaire » |
| Classe prise deux fois, options comprises | Oui, V et S | ligne 47 | Dire avec quel cours |
| Salle prise deux fois, autre section comprise | Oui, V et S | ligne 48, `sectionTimetable.ts:173` | Aucun |
| Jour de repos, indisponibilité de chaque semaine | Oui, V et S | lignes 55 et 56 | Aucun |
| Heure réservée | Oui, V et S | ligne 54 | Aucun |
| Pause ou heure désactivée | Oui, V et S | ligne 51 | Jamais proposée |
| Heure hors de la vacation, jour sans cours | Oui, V et S | lignes 53 et 40 | Jamais proposée |
| Nombre d'heures de la semaine | Oui, V et S | ligne 60 | Devient la liste « À replacer » |
| Plus de deux fois le même cours par jour, cours double séparé | Oui, V et S | lignes 61 et 72 | Un cours double se déplace en entier |
| Attribution, enseignant ou matière désactivés | Oui, V et S | ligne 33 | Le cours va dans « À replacer » ou est retiré |
| Congé, indisponibilité d'une seule date | **Non** : seulement écrit dans l'horaire publié | `teacherAway.js:15` | Point « À savoir », sans bloquer |
| Date de départ pendant les vacances | **Non** : la date n'existe pas | `leaveRules.js:43` | Proposer le jour de la reprise |
| Autre changement déjà prévu, dans une autre section | **Non** : la date n'existe pas | à ajouter dans `timetableWorkflow.js` | Contrôler avec l'horaire actif **et** le changement prévu |

**Après la publication, rien n'est contrôlé tout seul.** Si une attribution ou une disponibilité change, le bouton « Générer » se rallume, sans dire quel cours est touché.

## 4. Le parcours proposé

1. **Horaires** : bouton « Modifier », seulement sur l'horaire publié actif et pour qui prépare déjà cet horaire (écran 1).
2. **Changer** : date de départ, puis toucher un cours et choisir sa nouvelle place (écrans 2 et 3).
3. **Conflits** : calculés à chaque changement. Pour chacun : « Autre place », « À replacer » ou « Comme avant » (écran 4). Sans conflit : écran 7.
4. **À replacer** : chaque heure sans place, avec des propositions sûres, ou un échange (écran 5).
5. **Résumé** : quand, quels cours, qui reçoit un message (écran 6). « Publier » fait à la suite la validation et la publication du serveur, qui refait tous les contrôles.
6. **Jusqu'à la veille**, l'horaire actuel reste vrai partout. Un message le rappelle au Directeur des études, qui peut voir ou annuler le changement (écrans 8 et 9).
7. **Le jour venu**, à minuit à l'heure de l'école, le nouvel horaire remplace l'ancien.
8. **Retour en arrière** : reprendre l'ancienne version, avec les mêmes contrôles et une nouvelle date.

**Droits inchangés.** Seul un compte d'études (Directeur des études, Préfet d'études) modifie, et seulement ses sections ; CTEB + Secondaire exige les deux (`timetableWorkflow.js:45`, `77`, `78`). Pour un conflit avec une autre section, on dit le nom de la section, jamais la classe ni la matière.

## 5. Données, règles et lectures : la solution sans rien demander de nouveau

- **Date de départ.** Le nouvel horaire reste « Validé », avec sa date. L'horaire publié actuel porte un petit repère : « remplacé par la version 5 le 11/01/2027 ». Ces champs vont dans les documents `timetables` qui existent, écrits par le serveur seulement.
- **`firestore.rules` : aucun changement.** Un horaire « Validé » n'est déjà lisible que par les comptes d'études, et déjà modifiable que par le serveur (règles, lignes 1844 à 1874).
- **Passage au nouvel horaire : aucune lecture en plus les jours normaux.** Le programme de 10 minutes lit déjà tous les horaires publiés (`firstCourseReminder.js:90`). Il y verra le repère et fera le changement avant les rappels.
- **Écran Horaires.** Aujourd'hui, une version « Validée » plus récente s'affiche avant l'horaire publié (`studySchedule.ts:37`). Une version prévue ne devra pas le faire : l'horaire publié reste affiché en premier.
- **« À replacer » n'est pas enregistré à part** : c'est la différence entre les heures prévues et les heures placées.
- **Une seule nouvelle version à la publication**, pas une par déplacement : l'écran Horaires lit toutes les versions de l'année à l'ouverture.

Lectures en plus, **seulement au moment d'agir**, jamais chaque jour :

| Quand | Lectures en plus, environ |
|---|---|
| À chaque publication d'un changement | Les élèves et les comptes parents des classes touchées : près de 150 pour deux classes de 37 élèves, plus un message écrit par personne |
| Le jour du changement | Les documents des deux versions, une seule fois |
| En ouvrant la présence d'un jour d'avant le changement (HC24) | Les cours de l'ancienne version, 200 à 500 |

Limite à connaître : au-delà de 4 000 cours dans les versions validées et publiées de l'année, les périodes ne se règlent plus (`studyPeriodMutations.js:50`). Avec 300 cours par version, cela fait 13 publications. À traiter dans le code de l'étape 2.

## 6. Les détails, numérotés

| N° | Détail | Écran | Essai qui le prouvera |
|---|---|---|---|
| HC1 | « Modifier » visible seulement sur l'horaire publié actif, pour qui peut déjà le préparer | 1 | Essai par rôle et par section, refus du serveur compris |
| HC2 | Date de départ : demain au plus tôt, lundi suivant proposé, heure de l'école | 2 | Date passée, aujourd'hui, demain ; école dans un autre fuseau à 23 h 30 |
| HC3 | Date pendant les vacances de la section : jour de la reprise proposé | 2 | Date dans une pause d'une section, puis de toute l'école |
| HC4 | Toucher un cours, voir les places libres, les places avec conflit et leur raison | 3 | Chaque place proposée passe `validateTimetable` ; chaque raison est la bonne |
| HC5 | Pause, heure réservée, jour sans cours et autre vacation jamais proposés | 3 | Une classe du matin, une de l'après-midi, le samedi |
| HC6 | Cours double déplacé en entier ; cours commun déplacé pour toutes ses options | 3 | Cours de deux heures ; cours commun à deux options |
| HC7 | « Remettre comme avant » pour un changement ; « Abandonner » demande une confirmation | 2 | Retour exact à l'horaire publié, aucune écriture |
| HC8 | Changements d'attribution faits depuis la publication trouvés tout seuls | 2 | Heure ajoutée, heure retirée, enseignant remplacé |
| HC9 | Conflits calculés à chaque changement, par le contrôle qui existe déjà | 4 | Un essai par conflit de la partie 3 ; même résultat à l'écran et au serveur |
| HC10 | Chaque conflit nomme le cours, l'heure et le cours gênant | 4 | Texte de chaque conflit, aucun code technique |
| HC11 | Autre section : son nom seulement | 4 | Compte limité à une section : ni classe ni matière de l'autre |
| HC12 | Congé et absence d'une seule date : « À savoir », sans bloquer, sans motif | 4 | Congé qui commence avant, pendant et après la date de départ |
| HC13 | « À replacer » : chaque heure sans place, avec sa place d'avant | 5 | Le nombre d'heures à replacer est toujours juste |
| HC14 | Propositions sûres même prises ensemble ; échange si aucune place libre | 5 | « Tout placer » donne zéro conflit ; cas sans solution dit clairement |
| HC15 | Pas de publication tant qu'un conflit ou une heure à replacer reste | 5 | Bouton éteint et refus du serveur |
| HC16 | Résumé exact : cours avant et après, enseignants, classes, nombre de parents | 6 | Comparaison de deux versions connues ; frères et sœurs comptés une fois |
| HC17 | Le serveur refait tout et refuse si une donnée a changé entre-temps | 6 | Changement d'attribution entre le résumé et la publication |
| HC18 | L'ancien horaire reste vrai jusqu'à la veille : Mon horaire, horaire publié, rappel, présence, PDF | 8 | Même lecture la veille à 23 h 59 et le jour à 0 h 10 |
| HC19 | Changement le jour venu, une seule fois, même si le programme est relancé ou en retard | 8 | Deux passages en même temps ; un passage manqué |
| HC20 | Message aux seuls enseignants touchés, avec leurs cours seulement | 10 | Enseignant touché, non touché, inactif, sans compte |
| HC21 | Sonnerie du téléphone, avec un texte court et sans détail de l'enfant | 10, 11 | Un seul envoi par personne, même après une relance |
| HC22 | Message aux parents des classes touchées, sans nom d'enseignant ; un seul message par parent, enfants réunis | 11 | Parent de deux enfants, enfant d'une autre option, élève parti |
| HC23 | Annuler avant la date ; les personnes prévenues reçoivent l'annulation | 9 | L'horaire actuel n'a pas bougé ; un seul message d'annulation |
| HC24 | Présence d'un jour passé jugée avec l'horaire de ce jour-là | – | Retard d'avant le changement identique avant et après |
| HC25 | Un seul changement prévu à la fois par horaire ; un nouveau remplace l'ancien après confirmation | 8, 9 | Deux comptes en même temps : « Déjà modifié par… » |
| HC26 | Changement prévu d'une autre section compris dans les contrôles | 4 | Primaire prévu le 11, CTEB prévu le 18, même enseignant |
| HC27 | Reprendre une ancienne version avec les mêmes contrôles ; rien n'est effacé | 9 | Reprise d'une version devenue impossible : conflits montrés |
| HC28 | CTEB + Secondaire : même date, mêmes contrôles, publiés ensemble | 6 | Jamais une moitié d'horaire en place |
| HC29 | PDF d'une version prévue : « À partir du 11/01/2027 » | – | Texte du PDF, avant et après la date |
| HC30 | Affichage : règle des titres, textes justifiés, barres sur une ligne, français, 320 à 1440, clair et sombre | tous | Captures et essais communs déjà en place |

## 7. Questions pour Pacifique

1. **Date de départ la plus proche ?** Proposition : demain au plus tôt, avec le lundi suivant déjà écrit.
2. **Publier alors qu'un cours reste « À replacer » ?** Proposition : non, comme aujourd'hui.
3. **Un congé ou une absence d'une seule date empêche-t-il de publier ?** Proposition : non, on prévient seulement.
4. **Message aux parents des classes touchées, envoyé tout seul à la publication ?** Proposition : oui, sans nom d'enseignant.
5. **Le téléphone sonne-t-il pour ce message ?** Proposition : oui, pour les enseignants et les parents.
6. **Lectures en plus au moment de publier et en ouvrant la présence d'un jour passé (partie 5) ?** Proposition : oui, car rien ne s'ajoute chaque jour.

## 8. Ce qui demanderait le oui de Pacifique

- **Nouvel espace de données :** aucun.
- **Changement de `firestore.rules` :** aucun.
- **Lectures en plus chaque jour :** aucune. Les lectures ponctuelles sont dans la question 6.
- **À coordonner avec les autres sous-sessions, avant le code :** la sonnerie (HC21) touche les notifications, et le jour passé (HC24) touche les présences.
- **Hors de ce chantier :** un écran « Horaire de mon enfant » pour le Parent.

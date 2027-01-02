# Liste des changements d'Acadéa

Règle : dernier chiffre = correction, chiffre du milieu = nouvelle fonctionnalité, premier chiffre = grand changement.
Chaque PR vers `main` ajoute sa section en tête avec `node scripts/release/version-bump.mjs <type> "Changement"`.

## [1.111.4] — 2027-01-02 — Correction
- Dates « jj/mm/aaaa » dans la paie, le rapport financier et le courrier ; plus rien ne bouge au chargement de la paie, des courriers et de « Déconnexion » dans le Menu

## [1.111.3] — 2027-01-02 — Correction
- Classe sans heure d'arrivée (ni classe, ni section, ni vacation, ni règle générale) : plus aucun message de départ anticipé, de verdict ou de liste ; seul le Directeur de discipline est prévenu de régler l'heure

## [1.111.2] — 2027-01-02 — Correction
- Heure d'arrivée : toujours classe, section, vacation puis règle générale, aussi pour les anciens réglages ; le rappel dit « Réglez l'heure d'arrivée (ou la règle générale) dans Paramètres présence »

## [1.111.1] — 2027-01-02 — Correction
- Heures : deux listes, « Heure » et « Minutes », remplacent l'horloge du téléphone dans 7 écrans ; une heure absente reste vide (« -- »)
- Présence manuelle d'un jour de plus de 31 jours : l'enregistrement n'est plus refusé, et une présence existante n'est jamais remplacée
- Dates : « jj/mm/aaaa » avec un petit calendrier (paie, rapport financier et courrier : plus tard) ; une date incomplète n'est jamais prise en compte et le dit
- Périodes : un nom au-dessus de chaque champ ; sans classe cochée, les boutons disent quoi faire

## [1.111.0] — 2027-01-02 — Fonctionnalité
- Départ anticipé : l'élève ou le membre du personnel qui part avant la fin de sa journée reste présent, avec « Départ anticipé à… », sur les fiches et les PDF
- Départ noté à la main avec l'heure et le motif, et annulé en cas d'erreur
- Un seul message au parent dès le départ, même pour deux enfants partis ensemble ; le Directeur de discipline et l'Administrateur sont prévenus et ouvrent la liste
- Motif d'un départ : jamais écrit dans un message ; le parent le lit dans l'application avec une connexion, pour son enfant seulement
- PDF : le motif d'une absence ou d'un départ anticipé n'y est jamais écrit ; l'école le voit toujours à l'écran
- Personnel : un seul passage arrivé après la fin de sa journée reste dans l'historique (« Après sa journée ») et ne donne plus « Présent » ni « En retard »
- Présence manuelle : les présences de la classe sont relues à chaque ouverture ; un écran resté ancien ne montre plus un faux statut
- Heure du départ : deux listes, « Heure » et « Minutes », avec l'heure actuelle ; une heure future est refusée

## [1.110.7] — 2027-01-01 — Correction
- PDF « Congés du personnel » : la colonne « Type » ne montre plus aucun motif ; à l'écran, rien ne change
- PDF « Présence du personnel » : une saisie manuelle est signalée sans son motif ; à l'écran, rien ne change

## [1.110.6] — 2026-12-31 — Correction
- Page Élèves : la colonne « Archivage » disparaît ; « Statut » dit « Actif », ou « Archivé » avec le motif et la date dessous, aussi dans la liste de la Coordination

## [1.110.5] — 2026-12-31 — Correction
- Rangées de boutons et de filtres sur une seule ligne à toutes les largeurs ; elles défilent si la place manque

## [1.110.4] — 2026-12-31 — Correction
- Horaires : l'écran dit quelle version l'école suit, et « Publier » annonce la version qui sera remplacée tout de suite (boutons « Non » et « Oui, remplacer »)

## [1.110.3] — 2026-12-31 — Correction
- La classe, l'option et la sous-classe s'écrivent dans une seule colonne « Classe » (« 1ère Sciences A »), sur tous les écrans et dans tous les PDF
- Les PDF classés par classe suivent le niveau, l'option, la sous-classe, puis le nom de l'élève ; les colonnes gardent la même largeur sur toutes les pages
- Aperçu d'un PDF : titre, « PDF » et ✕ seulement ; page Élèves : une seule rangée qui défile, un seul message à la fois ; fiche du Contrôle sur ordinateur : icône PDF à gauche de la croix

## [1.110.2] — 2026-12-30 — Correction
- Le bouton « PDF » défile avec les autres boutons de sa rangée, sur tous les écrans du téléphone : il n'est plus collé à droite et ne cache plus « Publier ». Le dégradé au bord des rangées est enlevé. Absences justifiées : les onglets ne bougent plus quand le nombre arrive.

## [1.110.1] — 2026-12-30 — Correction
- Fiches d'un élève et d'un membre du personnel plus compactes : statut sous la photo, informations regroupées, nom très long en entier

## [1.110.0] — 2026-12-30 — Fonctionnalité
- Absence justifiée : le parent prévient l'école, le Directeur de discipline ou l'Administrateur répond, et l'absence justifiée est comptée à part

## [1.109.0] — 2026-12-29 — Fonctionnalité
- Réunions : l'Administrateur, le Secrétaire et la Direction des études réunissent les enseignants à une date et une heure, modifient ou annulent une réunion ; un cours à la même heure avertit sans rien bloquer ; chaque enseignant voit les siennes, avec une alerte et un rappel la veille à 18 h et le matin à 6 h 30

## [1.108.2] — 2026-12-30 — Correction
- Présences : un jour passé garde l'horaire et les heures de ce jour-là, pour les élèves, le personnel et les messages, après une publication ordinaire ou une modification de l'horaire publié
- Terminal : un passage reçu en retard est jugé avec les heures de cours de son jour, aussi pour « Accepter l'heure corrigée » et « Les compter aussi » ; les présences déjà enregistrées ne sont pas recalculées

## [1.108.1] — 2026-12-30 — Correction
- PDF : dans tout Acadéa, le bouton s'appelle « PDF », avec la petite icône de téléchargement ; plus jamais « Télécharger »
- Aperçu d'un PDF : le titre, « PDF » et ✕ sur la même ligne, deux boutons de même taille, rien de coupé sur un petit téléphone
- Au téléphone, « PDF » reste visible à droite quand les filtres défilent
- « Élèves » et fiche d'élève : le bouton PDF en icône seule, au téléphone aussi
- Fiche du personnel, au téléphone : tous les boutons dans la barre commune

## [1.108.0] — 2026-12-29 — Fonctionnalité
- Modifier un horaire déjà publié : contrôle des conflits, cours à replacer, date de départ, messages aux enseignants et aux parents touchés

## [1.107.2] — 2026-12-29 — Correction
- Messagerie : les messages du terminal (fond bleu, icône d'empreinte) et de l'argent (fond vert, icône de pièces) se distinguent des messages ordinaires ; « Non lu » est le même partout

## [1.107.1] — 2026-12-29 — Correction
- Présence et terminaux : l'écran lit d'abord et n'affiche une alerte qu'après un échec confirmé ; passages du plus récent au plus ancien, heure à la seconde
- Textes : avertissements, bandeaux et explications justifiés partout, sans mot coupé ; phrases des bandeaux d'échec raccourcies

## [1.107.0] — 2026-12-29 — Fonctionnalité
- Enseignant : un message dans la cloche quand une fiche de visite lui est envoyée ; le toucher ouvre la fiche
- Panne du terminal : « Le terminal ne répond plus depuis… : à vérifier », une seule fois, après 40 minutes sans lecture et jamais avant la fin de la récréation + 30 minutes ; une heure sans passage n'est pas une panne

## [1.106.2] — 2026-12-29 — Correction
- Enseignants : rappels du premier cours 31 et 16 minutes avant (cours à 7 h 30 : 6 h 59 et 7 h 14) ; un passage manqué est rattrapé, 26 et 11 minutes avant au plus tard

## [1.106.1] — 2026-12-29 — Correction
- Ordinateur : une seule ligne sous le logo, sous l'en-tête et sous le titre des tiroirs, à la même hauteur pour tous les utilisateurs

## [1.106.0] — 2026-12-28 — Fonctionnalité
- Présence : verdict 40 minutes avant la fin des cours, un seul message par parent, alerte de panne du terminal, liste après la récréation et relance.
- Parents : prévenus d'un retard dès le passage au terminal, avec l'heure d'arrivée ; un message de correction si la présence manuelle change le verdict ; un message à chaque verdict quand les heures des enfants sont différentes.
- Enseignants : un second rappel, 15 minutes au moins avant le premier cours.
- Directeur de discipline : liste des élèves pas encore enregistrés au terminal, rappel de l'heure d'arrivée à régler, alerte après 45 minutes de silence du terminal, une fois par jour de cours.
- Présences : une école devient active après son premier passage à l'heure sûre ; un passage à l'heure douteuse ne compte plus, et l'élève est « À vérifier ».

## [1.105.1] — 2026-12-26 — Correction
- Petits défauts d'affichage : note de « Résultats » justifiée, titre « Message » identique partout, montants USD et FC sans chevauchement à 320, boutons sur une seule ligne, plus de « ? » ou « » » seul au bord d'une ligne

## [1.105.0] — 2026-12-26 — Fonctionnalité
- Périodes : l'heure d'une période déjà utilisée peut changer ; l'horaire publié, les présences et les rappels gardent l'ancienne heure jusqu'à la prochaine publication

## [1.104.6] — 2026-12-26 — Correction
- Titres et notes : même taille, même police et même gris que « Contrôle » sur tous les écrans, tiroirs et fenêtres

## [1.104.5] — 2026-12-26 — Correction
- Présences : « Empreintes et Cartes » vérifie d'abord si l'école est active et affiche le message, sans cartes grises ; dans la présence manuelle d'une classe, la liste des élèves reste affichée pendant le chargement d'un jour
- Fiche de présence du personnel : au changement de jour, les états de l'ancien jour ne paraissent plus sous la nouvelle date ; « Chargement… » à côté des noms

## [1.104.4] — 2026-12-26 — Correction
- Présences : « Présente » et « Excusée » pour une fille, à l'écran et dans les PDF ; comptes : plus aucun compte créé sans sexe, parents et Coordinateurs compris

## [1.104.3] — 2026-12-26 — Correction
- Paie du personnel : dates affichées en jj/mm/aaaa ; au téléphone, les boutons de l'historique sont sous le texte, à 50/50
- Présences : le message « Limite de retard… » est justifié comme les autres textes
- Présence des élèves : « Absente » pour une fille, à l'écran et dans le PDF de la semaine
- Vacances et congés : au téléphone, le trait des onglets s'arrête au bord du contenu

## [1.104.2] — 2026-12-26 — Correction
- Petits défauts d'affichage : le Menu du personnel ne bouge plus après son affichage (Répartition des frais), titres du Menu sans mot coupé sur petit téléphone, date de l'historique de paie en jj/mm/aaaa

## [1.104.1] — 2026-12-25 — Correction
- Textes justifiés partout, avec une seule règle commune ; mots coupés en français, jamais un nom ; « Ajouté par… le… » reste à gauche
- Message : sur une année scolaire archivée, l'écran n'est plus vide ; une phrase explique pourquoi et quoi faire
- Répartition des frais : dans la fenêtre « Partager », les textes ne sont plus coupés à droite au téléphone

## [1.104.0] — 2026-12-25 — Fonctionnalité
- Nouveau tiroir « Vacances et congés » : pauses de l'école par section et congés du personnel, avec statuts, historique et PDF ; Administrateur et Secrétaire ajoutent et modifient, chaque rôle voit seulement ce qui le concerne

## [1.103.0] — 2026-12-25 — Fonctionnalité
- Administrateur : message simple quand le terminal ne répond pas, avec quoi faire ; jamais la nuit ni pendant les vacances
- Super admin : terminaux en vert ou en rouge seulement, rouge après 24 heures sans envoi (école ouverte)

## [1.102.0] — 2026-12-25 — Fonctionnalité
- Élèves : heure limite de retard par vacation (avant-midi, après-midi) ; une classe de l'après-midi n'est jamais en retard à cause de la limite du matin
- Heures de cours affichées à côté de la limite ; une contradiction ou un réglage manquant est dit au Directeur de discipline et au Directeur des études
- Élèves : « Absent » seulement à la fin de sa vacation, quand le terminal a tout envoyé ; sinon « Pas encore arrivé », « En attente », « À vérifier » ou « Vacances » (écran, PDF, Accueil)
- Parents : message d'absence seulement à la fin de la vacation

## [1.101.1] — 2026-12-25 — Correction
- Fiche de présence : l'état de la présence par terminal est vérifié d'abord, sans faux chargement ; message plus clair ; boutons jamais coupés à 320

## [1.101.0] — 2026-12-25 — Fonctionnalité
- Indisponibilité des enseignants : « Chaque semaine » ou « Une seule date », avec l'effet sur les cours avant l'envoi
- « Chaque semaine » se demande avant la publication de l'horaire ; ensuite, seule « Une seule date » est possible, et une demande « Chaque semaine » encore en attente ne peut plus être validée
- Directeur des études : les classes à remplacer se voient sur la carte ; « Validée par » et « Refusée par » avec le nom et la date

## [1.100.0] — 2026-12-25 — Fonctionnalité
- Enseignants : une notification 30 à 40 minutes avant le premier cours de la journée, une seule fois par jour, selon l'horaire publié

## [1.99.0] — 2026-12-25 — Fonctionnalité
- Fiche de présence du personnel selon les règles définitives : état de chacun, origine, présence manuelle avec motif (sans heure ni retard), aussi sans Internet
- Nouvel écran « Horaires du personnel » (Administrateur) : jours et heures par fonction, horaires spéciaux par personne
- Élèves : la présence manuelle n'a plus de « retard » ; le statut choisi est gardé tel quel

## [1.98.11] — 2026-12-25 — Correction
- Accueil : les chiffres déjà connus restent affichés au retour sur l'onglet, pour tous les rôles ; les deux petites notes sous les cartes sont retirées

## [1.98.10] — 2026-12-25 — Correction
- Personnel : le retard se juge avec sa propre heure (horaire publié de l'enseignant, journée de l'école pour les autres), jamais avec l'heure limite des élèves ; « Passages du jour » et « Fiche de présence » donnent le même résultat
- Terminal : un envoi vide ne rend plus l'école « connectée » et ne fait plus passer le terminal pour joint
- Terminal : Acadéa sait si tout a été envoyé et quand l'école est fermée ; un passage fait avec une horloge douteuse reste à vérifier

## [1.98.9] — 2026-12-25 — Correction
- Boutons : ils ne bougent plus à l'ouverture d'un écran ; barres sur une seule ligne qui défile, mots entiers et icône près du texte

## [1.98.8] — 2026-12-25 — Correction
- Tableaux qui défilent de côté : le tableau suit exactement le doigt, sans retour en arrière (la barre du bas de « Horaire publié » le ramenait en arrière)
- Tableaux qui défilent de côté : les colonnes gardent la même largeur du début à la fin du geste
- Barre de défilement commune pour les tableaux qui ne l'avaient pas encore (Contrôle, Présences, Terminaux, Coordination, Répartition des frais, Import Excel) ; celle de « Horaire publié » se voit aussi sur iPhone

## [1.98.7] — 2026-12-25 — Correction
- « PDF » à la place de « Imprimer » partout (Parents / Tuteurs, Personnel, Coordination, fiche médicale, homogénéité d'âge), sur téléphone et sur ordinateur

## [1.98.6] — 2026-12-25 — Correction
- Ordinateur : le même espace de 32 px entre la colonne des onglets et le contenu, sur tous les écrans et tous les tiroirs

## [1.98.5] — 2026-12-25 — Correction
- Cartes par classe de la Présence : colonnes Classe et Option retirées, colonne Sexe à côté du nom (écran et PDF) ; Sous-classe seulement si la carte en mélange

## [1.98.4] — 2026-12-24 — Correction
- Téléphone : barre de boutons commune à tous les écrans, une seule ligne, même taille de texte ; deux boutons à 50/50 quand leur texte tient, sinon la rangée défile avec un fondu au bord (ordinateur inchangé)
- Tous les écrans au téléphone : la recherche seule au-dessus, puis les filtres et les boutons sur une seule ligne qui défile
- Téléphone : « PDF » est écrit sur tous les boutons de téléchargement, plus d'icône seule ; dans l'Aperçu PDF, « Fermer » reste toujours visible
- Super admin : « Supprimer » un terminal est en dernier, en rouge, avec une question Non / Oui (la phrase à taper reste demandée)
- Super admin, terminal : « Annuler la clé » n'est plus coupé au téléphone ; les boutons de la phrase à taper et de la clé créée suivent la même barre
- Heures réservées : la barre des jours montre toute seule le jour choisi, et les jours choisis sont écrits dessous
- Petits défauts au téléphone : dates du terminal biométrique jamais coupées ni collées, guillemets jamais seuls en bout de ligne

## [1.98.3] — 2026-12-24 — Correction
- Aucune absence pour une école sans terminal connecté, ni avant le premier envoi ; plus d'avertissement « sexe à vérifier »

## [1.98.2] — 2026-12-24 — Correction
- Super admin, terminal : « Nouvelle clé » demande de taper à la main « GÉNÉRER UNE NOUVELLE CLÉ », pour chaque appareil ; la clé créée se montre sur la carte de l’appareil cliqué

## [1.98.1] — 2026-12-24 — Correction
- Modifier l'utilisateur et Modifier le personnel : un ancien compte dont le nom est dans une seule case peut enregistrer le sexe ou le téléphone ; la raison d'un bouton gris est écrite

## [1.98.0] — 2026-12-24 — Fonctionnalité
- Sexe obligatoire : jamais d'élève ni de membre du personnel enregistré sans sexe (écran et serveur) ; import Excel sans sexe = Masculin avec la marque « sexe à vérifier » ; message pour l'Administrateur et le Secrétaire à la place de l'alerte « élèves actifs sans sexe »

## [1.97.1] — 2026-12-24 — Correction
- Super admin, terminal : tous les appareils ont « Nouvelle clé » et « Annuler la clé », avec une confirmation Non / Oui

## [1.97.0] — 2026-12-23 — Fonctionnalité
- Directeur de discipline : présence manuelle par classe dans un tiroir (Tout cocher, Tout décocher, une présence existante n'est jamais remplacée) ; Sanctions sur une seule ligne au téléphone
- Fiches d'élève : PDF en icône seule et bande des totaux nette dans Contrôle (montants inchangés) ; carte du haut de la fiche Élèves (photo réduite, informations à droite, classe une seule fois)

## [1.96.6] — 2026-12-23 — Correction
- Retour en arrière : ✕, Retour du téléphone et Annuler ferment un seul niveau dans tous les tiroirs et formulaires

## [1.96.5] — 2026-12-23 — Correction
- Super admin : un élément par ligne dans les formulaires, fiches et tiroirs

## [1.96.4] — 2026-12-23 — Correction
- Petit lot d'affichage n° 5 : « Inscrire un élève » de la caissière (Contrôle › Enregistrer) jamais coupé, à taille normale ; les deux boutons en 50/50 s'ils tiennent, sinon l'un sous l'autre
- Écran Élèves : bouton PDF en icône seule dans la ligne des filtres, jamais seul sur sa ligne ; « Aucune option » jamais coupé ; téléphone à l'horizontale, titres du tableau sur une ligne et barre de défilement au-dessus du tableau (plus sur la première ligne)

## [1.96.3] — 2026-12-23 — Correction
- Super admin : « Terminaux et appareils » et « Passages des terminaux » montrent le même détail (reçus, numéros inconnus, à vérifier), l'heure de lecture des chiffres et les passages d'un terminal hors service

## [1.96.2] — 2026-12-23 — Correction
- Mise en ligne : le site d'essai est mis à la même version que le vrai site juste après chaque mise en ligne (règle de paire)

## [1.96.1] — 2026-12-23 — Correction
- Petit lot d'affichage n° 4 : « Aucune option » entier dans la liste grisée des Élèves à 320 px ; chiffres des cartes de l'Accueil à la même hauteur sur ordinateur (« Parents actifs » compris)

## [1.96.0] — 2026-12-23 — Fonctionnalité
- « Importer les élèves » passe dans le Menu (rubrique « Personnes », juste après « Élèves à placer », Administrateur et Secrétaire) ; l'écran Élèves garde « Inscrire un élève » seul ; modèle Excel plus clair (feuille « Mode d'emploi », ligne d'exemple grisée jamais importée, liste des classes)

## [1.95.0] — 2026-12-23 — Fonctionnalité
- Version d'Acadéa Sync affichée au Super admin (Terminaux et appareils) : en-tête facultatif x-acadea-sync-version, gardé par appareil ; envoi sans version accepté comme avant

## [1.94.0] — 2026-12-23 — Fonctionnalité
- Empreintes et Cartes : une rangée de 4 petits onglets fixes (Numéros, Passages, À traiter, Préparer), un seul contenu par onglet, liste rangée par numéro en cartes courtes, recherche par nom ou matricule

## [1.93.5] — 2026-12-23 — Correction
- Essai GitHub avec comptes de test : limite portée de 25 à 45 minutes (accord de Pacifique)

## [1.93.4] — 2026-12-23 — Correction
- Administrateur : les fiches de présence ne sont plus lues au démarrage (aucun écran ne s'en sert)

## [1.93.3] — 2026-12-23 — Correction
- PDF : l'outil de fabrication des PDF est chargé au moment du PDF, plus au démarrage

## [1.93.2] — 2026-12-23 — Correction
- Allègement : code découpé, moins à retélécharger après une mise à jour

## [1.93.1] — 2026-12-23 — Correction
- Petit lot d'affichage n° 3 (Administrateurs et Rechercher à 320, dates jj/mm/aaaa, « — » au lieu de « Non renseigné »)

## [1.93.0] — 2026-12-23 — Fonctionnalité
- Super admin : Passages des terminaux et Terminaux et appareils (lecture seule, matricule seul)

## [1.92.0] — 2026-12-23 — Fonctionnalité
- Exporter pour le terminal (onglet Préparer le terminal)

## [1.91.0] — 2026-12-23 — Fonctionnalité
- PDF d'argent : 11 PDF de plus en vrai texte (contrôle, arriérés, historiques, fiche financière, cas sociaux, Menu Coordination, paiements et dépenses de la Coordination), essayés au centime ; répartition des frais toujours en image

## [1.90.1] — 2026-12-23 — Correction
- Présence : arrivée en retard en rouge avec R, « Absent » et « En retard » en rouge, « Absent » les jours de cours passés (PDF et écran), titre de classe jamais seul en bas de page ; Empreintes et Cartes › Passages : seulement le premier passage de chaque personne par jour (les suivants restent enregistrés, pour le départ en 2027)

## [1.90.0] — 2026-12-22 — Fonctionnalité
- Une clé par appareil pour Acadéa Sync : la clé d'avant devient l'appareil « PC », le Super admin ajoute un appareil par son nom, voit son dernier envoi et annule sa clé seule

## [1.89.1] — 2026-12-22 — Correction
- Départ reporté à 2027 : retiré du lot discipline (PDF du personnel sans colonne Départ, fiche de la semaine avec l'heure d'arrivée seule, plus de libellé « Départ » dans la liste des passages)

## [1.89.0] — 2026-12-22 — Fonctionnalité
- Directeur de discipline : présence, sanctions et PDF

## [1.88.4] — 2026-12-22 — Correction
- PDF d'argent : mise en page des tableaux (colonnes selon le contenu), montants identiques au centime, toujours en image ; fiche du personnel : « : » jamais seul à la ligne

## [1.88.3] — 2026-12-22 — Correction
- PDF sans e-mail : liste des parents et fiche individuelle du personnel ; mot composé jamais coupé ; noms de personne sur une ligne

## [1.88.2] — 2026-12-22 — Correction
- Liste du personnel en PDF : sans colonne E-mail, tableau dans la marge, noms sur une ligne, « — » pour les sections vides

## [1.88.1] — 2026-12-22 — Correction
- Listes PDF : largeur des colonnes selon le contenu, plus aucun mot coupé (en-têtes, matricules, classes), surtout sur téléphone ; PDF sans argent seulement
- Liste des élèves (PDF) : une seule colonne « Classe », libellée comme à l'écran (« 4ème Mécanique »), sans colonne « Option » (demande de Pacifique)

## [1.88.0] — 2026-12-22 — Fonctionnalité
- PDF d'argent en vrai texte : reçu, dépense, remboursement, bulletin de paie, avance, rapport financier, tableaux de bord de l'école et de la coordination (montants identiques au centime) ; réglage d'essai réservé au site d'essai

## [1.87.2] — 2026-12-22 — Correction
- Petit lot d'affichage n° 2

## [1.87.1] — 2026-12-22 — Correction
- Service worker : ne retélécharge que les fichiers manquants

## [1.87.0] — 2026-12-22 — Fonctionnalité
- PDF en vrai texte : les 27 PDF sans montant (listes, fiches, courriers, horaires, cotes) contiennent maintenant du vrai texte (cherchable, copiable), même mise en page, fichiers bien plus légers ; les PDF d'argent restent en image en attendant l'accord
- Petits défauts PDF : pied de page « Généré par Acadéa » plus espacé lettre par lettre ; « N'Kulu » au lieu de « N&#039;Kulu » dans les tableaux ; tableau de bord : le cadre des camemberts n'est plus coupé en bas de la page 1 (montants inchangés)

## [1.86.2] — 2026-12-22 — Correction
- Petit lot d'affichage : terminal et import Excel

## [1.86.1] — 2026-12-21 — Correction
- Téléphone de l'élève : ignoré par le serveur, retiré de la règle du Secrétaire

## [1.86.0] — 2026-12-21 — Fonctionnalité
- Import Excel des élèves, sans téléphone

## [1.85.0] — 2026-12-21 — Fonctionnalité
- Supprimer un terminal biométrique (Super admin)
- Carte du terminal : Réactiver, Remplacer dans sa fenêtre, Modifier visible et sans perte de réglage, libellés « Identifiant »

## [1.84.0] — 2026-12-19 — Fonctionnalité
- Présence lot 2 : terminal, élèves, personnel, fiche de présence

## [1.83.2] — 2026-12-19 — Correction
- Classe officielle seulement au changement de classe

## [1.83.1] — 2026-12-19 — Correction
- Petits défauts : messagerie, formulaires, barre, classe officielle seulement

## [1.83.0] — 2026-12-19 — Fonctionnalité
- Matricule du personnel donné à la création et affiché partout

## [1.82.0] — 2026-12-19 — Fonctionnalité
- Empreinte et carte : numéro pour le terminal (matricule sans tirets) et état empreinte / carte dans les formulaires élève, personnel et administrateur ; réception des passages du terminal

## [1.81.1] — 2026-12-19 — Correction
- Brève description sous les rectangles gris
- Identification biométrique : « Bientôt disponible : l'empreinte et la carte s'enregistrent sur le terminal de l'école. », « Carte » au lieu de « Carte RFID », numéro UID caché pour l'instant

## [1.81.0] — 2026-12-18 — Fonctionnalité
- Messagerie : Répondre et Transférer
  - Couleurs : message reçu en bleu clair, envoyé en gris clair, discipline en rouge, en clair et en sombre ; fin de la carte foncée des messages de parents
  - Répondre à l'expéditeur seul (objet « Re : … ») sur tout message reçu d'une vraie personne ; l'enseignant répond au conseiller qui lui a écrit ; le parent ne répond pas à la Coordination
  - Transférer au personnel de la même école (jamais Super admin, parents, Coordination) ; auteur d'origine et chaîne des transferts écrits par le serveur

## [1.80.5] — 2026-12-18 — Correction
- Barre du haut sur une ligne à l'horizontale, matricule jamais coupé

## [1.80.4] — 2026-12-18 — Correction
- Chargement officiel partout

## [1.80.3] — 2026-12-18 — Correction
- Règle de reprise : si le PC n'a pas les textes, les lire depuis le dépôt privé

## [1.80.2] — 2026-12-18 — Correction
- À l'horizontale (téléphone et tablette), affichage ordinateur : menu étroit sur le côté, filtres sur une ligne (deux au plus à 640 px), en-tête compact ; le vertical ne change pas

## [1.80.1] — 2026-12-17 — Correction
- Parents actifs (avec un élève actif) partout, écran de chargement officiel, classes divisées masquées des listes sans faire disparaître d'élève, « Classes et vacations par jour »

## [1.80.0] — 2026-12-17 — Fonctionnalité
- Fiches de visite par la Direction (Préfet, Directeurs) et notes de suivi par le Préfet et le Directeur des études, dans leurs sections, avec « Créé par »

## [1.79.11] — 2026-12-17 — Correction
- Direction des études : plus de case « responsable de section » ; le Directeur et le Préfet d'une section règlent ensemble calendrier, heures réservées et horaire, avec « Modifié par »

## [1.79.10] — 2026-12-17 — Correction
- Contrôle et Passage d'année : liste « Montant payé » sans « Tous les critères », « Frais encaissés », PDF sous la croix, passage sans rechargement inutile, PDF d'arriérés avec Classe et Option

## [1.79.9] — 2026-12-17 — Correction
- Horaires : CTEB et Secondaire préparés, vérifiés et publiés comme un seul horaire « CTEB + Secondaire »

## [1.79.8] — 2026-12-17 — Correction
- Fenêtres et formulaires : Parents défile en entier, « Sections * », Partager dans la Bibliothèque, classes divisées hors des titulaires, cartes « Élèves actifs » et « Parents avec un enfant actif »

## [1.79.7] — 2026-12-16 — Correction
- Conseillers et Préfet : Accueils en cartes à icônes 3 par rangée, tableau Classe | Cours | Périodes, filtres Classe/Section/Option et PDF des Élèves

## [1.79.6] — 2026-12-16 — Correction
- Contrôle : filtre « Arriérés ≥ / < » sans boucle, « Tous les frais » sur le total payé au centime (Contrôle et Coordination)

## [1.79.5] — 2026-12-16 — Correction
- Téléphone : Contrôle 4 par rangée (même Réinitialiser que l'Accueil, triangle d'avertissement), écran de chargement à la place de « Recherche... », textes bleus en double retirés des Élèves

## [1.79.4] — 2026-12-16 — Correction
- Téléphone : Élèves 3 par rangée ; Accueil, les 2 dates, Réinitialiser et PDF sur une seule ligne

## [1.79.3] — 2026-12-15 — Correction
- Parents / Tuteurs sur téléphone : recherche, « Créer » et « Supp. » sur une ligne, puis classes et « Imprimer »

## [1.79.2] — 2026-12-15 — Correction
- Accueil sur téléphone : dates et boutons deux par deux ; Répartition des frais : « Consulter les versions » tient dans son bouton

## [1.79.1] — 2026-12-15 — Correction
- Élèves et Contrôle sur téléphone : boutons et filtres deux par deux, même hauteur, une seule ligne, « PDF » en dernier

## [1.79.0] — 2026-12-15 — Fonctionnalité
- Cotes par section : le titulaire de la classe valide les cotes, puis le Préfet ou le Directeur des études publie ; « Déjà publié par… » si une autre personne a déjà publié

## [1.78.4] — 2026-12-15 — Correction
- Le bouton s'appelle « PDF » sur tous les écrans, toujours à droite et à la même hauteur que ses voisins ; filtres des Élèves, « Administrateurs » et « Proposition provisoire » lisibles en entier

## [1.78.3] — 2026-12-15 — Correction
- Double paiement : un paiement en ligne resté sans réponse est gardé sur l'appareil et vérifié tout seul avec le même numéro interne, jamais compté deux fois ; paiements refusés comptés en rouge ; élève et montant dans la liste

## [1.78.2] — 2026-12-15 — Correction
- Paiements hors ligne : la date officielle est celle de la saisie ; un paiement refusé n'est jamais effacé ; paiements en attente d'envoi comptés en haut de l'écran
- Changer mon mot de passe : l'historique est toujours écrit
- Brouillons non envoyés : avant la déconnexion, la fenêtre dit leur nature, le total en argent et permet de les voir
- Petit téléphone : les noms des onglets du bas sont écrits en entier

## [1.78.1] — 2026-12-15 — Correction
- Messages de chargement clairs : la flèche ↻ de l'en-tête, avec un point rouge, est le seul moyen de réessayer ; textes alignés à gauche ; paiements hors ligne : la flèche ↻ renvoie ce qui a échoué à cause du réseau ou d'une panne passagère (même numéro interne, jamais deux paiements) ; un refus de montant ou de règle n'est jamais renvoyé et dit « Montrez-le à l'Administrateur » ; l'avis hors ligne ne cache plus la flèche
- Écran « Horaires » : les boutons « Générer », « Vérifier », « Valider » et « Publier » sur une ligne, à la même hauteur ; puis le choix de la classe et « PDF » à la fin ; jours sur une ligne ; heures jamais coupées ; les heures réservées se règlent dans « Périodes & tranches horaires »

## [1.78.0] — 2026-12-15 — Fonctionnalité
- Horaires : heures réservées sans cours (récréation), « Heure libre (étude) » et « Place des heures libres » ; refus clair en cas de surcharge

## [1.77.0] — 2026-12-15 — Fonctionnalité
- Fiches de visite : le Conseiller pédagogique envoie la fiche à l'enseignant, qui la lit et répond (réponse corrigible, « modifiée le … ») ; nombre rouge dans le Menu de l'enseignant ; PDF des fiches et des notes de suivi (« CONFIDENTIEL ») ; suppression par l'auteur et l'Administrateur, avec une question avant et une ligne dans l'Historique sans le contenu (note de suivi : la classe et l'auteur seulement, jamais le nom de l'élève)

## [1.76.1] — 2026-12-14 — Correction
- Écrans du Directeur et du Préfet : enseignants lus section par section ; un enseignant sans section reste visible

## [1.76.0] — 2026-12-14 — Fonctionnalité
- Carte « Passage d'année » sur l'Accueil de l'Administrateur et l'écran « Élèves » du Secrétaire, à partir de l'année 2027-2028 ; filtre « Toutes les sections » de l'Accueil lisible en entier sur ordinateur

## [1.75.1] — 2026-12-14 — Correction
- Petits défauts d'affichage
- Nombre de classes : même définition partout (classes ouvertes, « dont X sans élèves ») sur l'Accueil de l'école, son PDF et l'Accueil du Préfet ; une classe divisée n'est plus comptée en double
- Accueil du Préfet : titre « Pilotage de l'école » quand il couvre toute l'école ; message clair quand le serveur a une panne
- Phrase des dépenses de l'Accueil plus simple quand il n'y a aucune dépense (montants inchangés)
- Préfet : quand le serveur ne répond pas, message clair « Impossible de joindre Acadéa… » au lieu de « Personnel de mes sections indisponible »
- « ? », « » » et « : » ne commencent plus une ligne sur petit téléphone ; bouton « PDF » de la Répartition entier
- Détail d'une demande d'indisponibilité : date en français
- Exemples courts dans les champs de recherche (Parents, Nouvelle sanction), lisibles à 320 px
- Homogénéité d'âge : les 3 filtres lisibles à 320 px (un par ligne)
- Conseiller d'orientation, Résultats : nom complet de la classe (option, lettre de sous-classe) à côté du rang
- Hors connexion : l'avertissement « section inconnue » n'apparaît plus deux fois

## [1.75.0] — 2026-12-14 — Fonctionnalité
- Passage d'année : redoublants, élèves à placer, 4ème Humanité en attente de l'Examen d'État (« Réussi » ou « Reprend l'année »), Administrateur et Secrétaire, consultation
- Passage d'année : carte « Redoublants », boutons en paire, phrase de confirmation lisible sur petit téléphone, singulier et pluriel justes
- Passage d'année à deux : les choix de l'autre personne ne sont jamais écrasés (refus clair) ; finaliste déjà sorti jamais remis en attente ; élève en attente toujours visible l'année suivante
- « Installer Acadéa » visible en bas du menu de gauche pour tous les rôles ; titre des tiroirs sur fond plein
- Passage d'année et « Élèves à placer » : cartes, étapes et boutons en parts égales sur toute la largeur, sans trou (2 par ligne sur téléphone)
- Passage d'année : cartes du haut, liste des élèves et Résumé comptent chaque élève au même endroit ; une classe sans classe suivante reste « à confirmer » tant que la suite n'est pas choisie

## [1.74.10] — 2026-12-14 — Correction
- Une classe créée par l'application est toujours enregistrée avec sa section (Maternelle, Primaire, CTEB ou Secondaire) ; si la section est inconnue, l'enregistrement est refusé avec un message clair

## [1.74.9] — 2026-12-14 — Correction
- Section obligatoire partout : plus jamais « Primaire » d'office ; refus clair à la création, la modification, la réinscription, le passage d'année et l'import ; « Toute l'école » sur la fiche de l'Administrateur ; section demandée hors connexion

## [1.74.8] — 2026-12-14 — Correction
- Écrans solides : un paiement sans date ne fait plus disparaître l'Accueil (montants identiques au centime) ; Conseiller d'orientation, Résultats : chaque élève une seule fois

## [1.74.7] — 2026-12-14 — Correction
- Accueil du Préfet : règle unique des sections (toute l'école, ses sections seulement, ou rien) ; consignes des deux comptes

## [1.74.6] — 2026-12-14 — Correction
- Compte de Direction sans section : aucun enseignant créé, modifié, archivé ou réactivé
- Réactiver un compte sans section : la section est demandée
- Section de l'élève : plus de « Primaire » par défaut quand la classe est inconnue
- Petit lot : « Cotes » partout et défauts d'affichage

## [1.74.5] — 2026-12-14 — Correction
- Trois messages distincts, chacun avec quoi faire : « Pas d'Internet », « Impossible de joindre Acadéa », « Accès refusé »
- Paiement : « Rien n'est enregistré » seulement quand c'est certain ; si la réponse s'est perdue, vérifier l'historique avant de recommencer
- Nouvelle version : bandeau « Mettre à jour », reçue en entier avant tout rechargement, sans perdre la saisie
- Version minimum pour enregistrer de l'argent : prête, livrée éteinte (rien ne change)

## [1.74.4] — 2026-12-14 — Correction
- Situation des paiements du Préfet : année en cours et arriérés

## [1.74.3] — 2026-12-14 — Correction
- Enseignants limités aux sections des Directeurs et du Préfet

## [1.74.2] — 2026-12-14 — Correction
- Montants : attente pendant le chargement au lieu de faux soldes

## [1.74.1] — 2026-12-14 — Correction
- Affichage sur petit téléphone : revue de tous les rôles à 320 px

## [1.74.0] — 2026-12-14 — Fonctionnalité
- Menu en familles pour tous les rôles
- Caissier, Enseignant, Parent, Directeur des études, Préfet, Conseillers et Coordination : même Menu que l'Administrateur (recherche, familles, Déconnexion juste après) ; mêmes outils, mêmes droits
- « Salaire / Prime » écrit partout de la même façon (Contrôle, historique, PDF de l'historique)
- Drawer « Année scolaire » uniforme (Caissier, Enseignant, Parent, Directeur des études, Préfet, Conseillers) : une seule liste, étiquettes « En cours » / « Archivée (lecture seule) », bouton « Afficher cette année »

## [1.73.7] — 2026-12-14 — Correction
- Fiche d'un élève ouverte par un Directeur ou le Préfet : plus de faux montants « 0,00 », de faux « Aucun paiement » ni de faux « Parent : Non renseigné »

## [1.73.6] — 2026-12-14 — Correction
- Accueil des Directeurs et Conseillers filtré par section
- Directeur des études, Directeur primaire, Directrice maternelle, Préfet d’études, Conseillers : bloc « Direction des études · école · année » retiré de l’Accueil ; « Avec indisponibilités » et « Avec jours de repos » ne comptent plus que les enseignants des sections du compte (toute l’école si le compte couvre toutes les sections) ; « Aucun enseignant dans votre section » quand il n’y en a aucun ; Horaires : « Vos sections : … » ou « Toute l’école » sous le titre

## [1.73.5] — 2026-12-14 — Correction
- Consignes : règle des anciens tests (dangereux ou non) et règle de mémoire des sous-sessions (14/12)

## [1.73.4] — 2026-12-13 — Correction
- Au moins une section obligatoire pour les rôles à sections
- Création et modification d’un compte : « Choisissez au moins une section. » à l’écran et au serveur (Enseignant, Directeurs, Conseillers, Caissier, Secrétaire) ; raccourci « Toutes les sections » ; « aucune section » ne veut plus dire « toute l’école » pour Enseignant, Directeurs et Conseillers (écran « Aucune section ne vous est attribuée… ») ; Caissier et Secrétaire : accès inchangé ; changer son propre mot de passe n’est jamais bloqué par la section
- Règle de la base : un Directeur sans section ne lit plus les élèves ni les demandes d’indisponibilité

## [1.73.3] — 2026-12-13 — Correction
- Répartition des frais : étiquette verte « Répartition active » ou grise « Répartition inactive » au lieu de l'année

## [1.73.2] — 2026-12-13 — Correction
- Refus de supprimer une sous-classe ou une option qui a des élèves

## [1.73.1] — 2026-12-13 — Correction
- Répartition des frais : barre de défilement toujours collée en bas du drawer, titres de colonnes à la ligne, année affichée

## [1.73.0] — 2026-12-12 — Fonctionnalité
- Lot du Secrétaire : Menu en familles, Répartition, Année scolaire

## [1.72.1] — 2026-12-12 — Correction
- Sections des Directeurs et Conseillers
- Sections des classes : une classe sans section enregistrée et au nom ambigu n'est plus rangée en Primaire ; Directeurs et Conseillers ne voient que leurs sections (classes, périodes, horaires, enseignants, publication des cotes) ; Conseillers : noms des enseignants et des élèves, cours comptés, horaire publié ouvert au Conseiller pédagogique ; la section passe à tous les étages d'une classe (niveau, options, sous-classes) et vient des élèves pour les écoles sans document « classes » ; deux écoles de même nom se distinguent par l'adresse dans les listes de choix ; périodes : « Toutes les classes » pour un compte de toute l’école, « Toutes mes classes » pour plusieurs sections (ses classes seulement), aucun des deux pour une seule section

## [1.72.0] — 2026-12-11 — Fonctionnalité
- Option et sous-classe obligatoires

## [1.71.0] — 2026-12-11 — Fonctionnalité
- Arriérés par type de frais : interrupteur Oui/Non sous le Montant (phrase tapée, historique), étiquette « Arriéré : oui / non » dans la liste ; un frais « Non » ne laisse plus d'arriéré au passage d'année
- Conditions de Pacifique : un frais créé avant l'interrupteur compte « Oui » partout (aucune écriture sur les données) ; historique visible dans le formulaire (création du frais, changements, ou « Oui (avant l'interrupteur) »)

## [1.70.3] — 2026-12-11 — Correction
- Petit lot Menu et en-tête : Déconnexion juste après la dernière famille du Menu (sans vide, version dessous) ; en-tête en alternance avec chaque information sur une seule ligne terminée par « … », l'adresse seule et les téléphones seuls, fondu croisé remis partout ; pas de logo dans l'en-tête du Super admin sur téléphone

## [1.70.2] — 2026-12-11 — Correction
- Règle de la base : personne ne change lui-même son Nom, Post-nom, Prénom ou Sexe (le serveur seulement)

## [1.70.1] — 2026-12-11 — Correction
- Petits défauts d'affichage : texte du Super admin en français (« accueil de la plateforme, sans données des écoles »), dates des rapports du secrétariat en français (PDF, liste PDF, tableau), en-tête sur téléphone sans chevauchement pendant le fondu

## [1.70.0] — 2026-12-11 — Fonctionnalité
- Noms en 4 cases (Nom, Post-nom, Prénom, Sexe) et adresse de connexion proposée par le nom ; la fiche parent modifiée change aussi le compte de connexion

## [1.69.1] — 2026-12-11 — Correction
- Accueil du Super admin : une icône par carte (bâtiment, toque, deux personnes, bouclier, organigramme, rond coché)

## [1.69.0] — 2026-12-10 — Fonctionnalité
- Lot A : le tableau de bord de la Coordination lit les résumés calculés par le serveur (derrière l'interrupteur de bascule, sans changement tant qu'il est éteint)

## [1.68.6] — 2026-12-10 — Correction
- Super admin : outils du Menu au style « Apparence » (icône à gauche, rien à droite), « uploads » remplacé par « envois de fichiers », « Coordinations » écrit en entier dans la barre du bas, 6 cartes de l'Accueil 3 par ligne sur téléphone et sans lignes d'explication

## [1.68.5] — 2026-12-10 — Correction
- Petit lot 5 : en-tête sur téléphone remis exactement comme en 1.68.0 (informations en alternance avec fondu doux)

## [1.68.4] — 2026-12-10 — Correction
- Petit lot 4 : le bandeau « Des opérations nécessitent votre intervention (N) » ne s'affiche que s'il y a au moins 1 opération et disparaît tout seul à 0

## [1.68.3] — 2026-12-10 — Correction
- Menu : ouvrir une famille fait défiler l'écran jusqu'à elle (vers le haut ou le bas), titre juste sous l'en-tête, défilement doux (immédiat si « réduire les animations ») ; aussi depuis la recherche ; fermer une famille ne fait plus bouger l'écran

## [1.68.2] — 2026-12-10 — Correction
- Accueil de l'école : plus d'icône sur les 6 Indicateurs financiers (toujours 3 par ligne sur téléphone) ; sur ordinateur, le nombre des 6 cartes du haut commence sous le début du titre

## [1.68.1] — 2026-12-10 — Correction
- Petit lot 3 : en-tête avec le nom seul sous 400 px (fondu inchangé au-dessus), aide de la recherche des messages du Super admin entière à 320 et aucun « destinataire trouvé » avant la saisie, montants de l'Accueil lisibles à 320 (sur 2 lignes entre les milliers)

## [1.68.0] — 2026-12-10 — Fonctionnalité
- Page Message : 1er champ « Envoyer à », 2e champ nommé selon le choix (« Quels parents ? », « Quelles écoles ? »…) et compte avec le bon singulier et le bon pluriel, dans tous les rôles

## [1.67.1] — 2026-12-10 — Correction
- Petit lot 2 : plus de « (s) » (1 jour / 3 jours partout), téléphone dans Modifier l'utilisateur, trace du mot de passe avec un jeton neuf, « Tous » lisible à 320 dans la Répartition, nouveau texte du cadre gris de Changer mon mot de passe

## [1.67.0] — 2026-12-10 — Fonctionnalité
- Accueil de l'école : petite icône devant le nom des 6 cartes du haut et des 6 Indicateurs financiers ; sur téléphone, ces cartes passent à 3 par ligne, montants jamais coupés

## [1.66.2] — 2026-12-10 — Correction
- Menu de l'Administrateur : nouvel ordre dans École et organisation, Argent et Mon espace ; point final à « Enfants à votre charge dans cet établissement. » ; icône d'« Horaire publié » différente de celle d'« Année scolaire »

## [1.66.1] — 2026-12-10 — Correction
- Petit lot d'affichage : en-tête sans chevauchement, carte de connexion entière, adresse de la Coordination entière, dates en français, courrier sortant en français (« TRÈS URGENT »), fiche médicale et Répartition des frais sans trou, titre du Menu remis

## [1.66.0] — 2026-12-09 — Fonctionnalité
- Menu de l'Administrateur rangé en 6 familles qu'on ouvre et ferme, avec la recherche « Rechercher un outil… » ; « Changer mon mot de passe » dans « Mon espace » ; initiales de la personne connectée dans le rond de l'en-tête

## [1.65.1] — 2026-12-09 — Correction
- Tiroirs : Valves un champ par ligne ; Cas sociaux sur une ligne sur ordinateur ; un champ seul ne laisse plus de trou (élève, entrées de caisse, paiement du personnel, personnel sans compte, campagnes, fiches de visite, Coordination, informations de l'école)

## [1.65.0] — 2026-12-09 — Fonctionnalité
- Super admin : dans le tiroir d'une école, « Comptes et mots de passe » liste les comptes (nom, rôle, adresse, état) ; « Modifier l'utilisateur » change le nom (Nom, Postnom, Prénom pour le personnel : un seul nom dans le compte et dans la fiche), l'adresse de connexion et donne un nouveau mot de passe (bouton Générer). L'ancien mot de passe n'est jamais visible. Même chose pour les coordinateurs.
- Chaque utilisateur : « Changer mon mot de passe » dans son Menu (mot de passe actuel, puis le nouveau deux fois). Rien d'obligatoire à la connexion.
- Chaque changement est tracé dans le journal (qui, quand, quoi), jamais le mot de passe. Aucune donnée financière n'est montrée au Super admin.
- Règles de la base : chacun ne peut plus modifier lui-même son nom ni son adresse de connexion dans sa fiche (oui de Pacifique).

## [1.64.0] — 2026-12-09 — Fonctionnalité
- Assistant IA : une rubrique vide n'empêche plus la lettre (« À compléter », rien d'inventé) ; « diagnostic » et « supprime » plus refusés à tort ; jours limités aux 7 jours ; même nom = l'IA demande lequel ; elle dit ce qui manque ; « Confirmation IA incohérente » disparaît (le serveur fixe la confirmation)

## [1.63.0] — 2026-12-09 — Fonctionnalité
- Messagerie entre Administrateurs : un Administrateur écrit aux autres Administrateurs de sa propre école et leur répond (nom et fonction, badge, notification), jamais à une autre école

## [1.62.2] — 2026-12-09 — Correction
- Saisie perdue : « Abandonner la saisie ? » aussi avant le bouton Annuler des formulaires, le changement d'onglet depuis une page, les cotes et la décision sociale au changement d'onglet, Campagnes et « Effacer l'élève sélectionné » ; rien n'est demandé si rien n'a été tapé ou changé

## [1.62.1] — 2026-12-09 — Correction
- Message : la liste des destinataires reste en mémoire pendant la session, dans tous les rôles (0 lecture en revenant sur l'onglet ou en changeant de choix) ; mise à jour par la flèche ↻ ou après un vrai changement

## [1.62.0] — 2026-12-09 — Fonctionnalité
- Assistant IA : noms et téléphones cachés à l'IA puis remis, montants et dates gardés, dépense limitée à 5 dollars par mois, textes tout en français

## [1.61.2] — 2026-12-09 — Correction
- Tiroirs sur ordinateur : champs courts côte à côte dans 10 autres formulaires (grille commune), téléphone inchangé

## [1.61.1] — 2026-12-09 — Correction
- Ordinateur (1024 à 1440 px, zoom 100 % et 125 %) : les filtres et boutons de l'Accueil et des pages Accueil, Élèves et Contrôle de la Coordination restent sur une seule ligne

## [1.61.0] — 2026-12-08 — Fonctionnalité
- Accueil plus simple et plus clair pour tous les rôles : cartes plates au lieu des boules, comme l'onglet Élèves ; une carte par ligne sur téléphone ; détail par type de frais seulement à partir de deux types, à l'écran et dans le PDF
- Deux camemberts simples remplacent l'anneau : « Combien les parents ont payé ? » et « Qu'est devenu l'argent reçu ? », à l'écran et dans le PDF
- « Reste » devient « Reste à payer » dans les indicateurs financiers ; « Reste en caisse » compte les frais, les arriérés et les autres entrées, moins les dépenses

## [1.60.0] — 2026-12-08 — Fonctionnalité
- Téléphone : le bouton ou le geste de retour fait la même chose que la croix : il ferme la fenêtre ou le tiroir, ramène à la liste, puis à l'Accueil. À l'Accueil : « Appuyez encore une fois pour quitter Acadéa ».
- Texte tapé : la croix demande « Abandonner la saisie ? », comme le retour du téléphone. Aucune question si rien n'a été tapé, ni après un enregistrement.
- Retour en arrière : la même croix que les tiroirs remplace les flèches, en haut à droite, dans le Contrôle (école et Coordination), l'Historique des paiements du Parent et le Rapport financier.
- Écran de chargement : vrai A du logo et phrase selon la page ; blocs gris dans l'historique des paiements

## [1.59.12] — 2026-12-08 — Correction
- Parent : les arriérés restent en mémoire pendant la session et le cadre s'affiche seulement s'il reste quelque chose à payer. Parent et personnel : dates des paiements en jj/mm/aaaa

## [1.59.11] — 2026-12-08 — Correction
- Personnel : « Mes enfants » a la même carte que le module Parent ; « rien à payer » s'affiche seulement si aucun frais de l'enfant n'est à payer

## [1.59.10] — 2026-12-08 — Correction
- Parent : le détail par type de frais s'affiche à partir de deux types ; une ligne grise remplace les zéros quand aucun frais n'est défini

## [1.59.9] — 2026-12-08 — Correction
- Assistant IA : nouveau modèle, message clair et demande non décomptée quand le service ne répond pas. Écran de chargement sur téléphone : le slogan garde une marge de 24 px de chaque côté.

## [1.59.8] — 2026-12-08 — Correction
- Fiche élève : croix de retour dans la carte, sexe en toutes lettres et adresse vide « Non renseignée ». Module Parent : photo à côté du nom et une seule barre de progression. En-tête : adresse de l'école jamais coupée.

## [1.59.7] — 2026-12-08 — Correction
- Courrier sortant : traits sous « Réf. », « Objet » et le destinataire rapprochés du texte dans le PDF

## [1.59.6] — 2026-12-08 — Correction
- Rapports : la vraie heure des dépenses dans le PDF, l'écran s'ouvre sur le bon jour après minuit, dates au format jour/mois/année, plus de secondes, et l'état d'une année scolaire écrit une seule fois

## [1.59.5] — 2026-12-08 — Correction
- PDF : textes remontés à leur vraie place dans les cases, les titres et les tableaux, bas du reçu entier, et lignes de texte jamais coupées entre deux pages

## [1.59.4] — 2026-12-08 — Correction
- Petits défauts d'affichage : dates sans secondes et au format jour/mois/année, reçu absent noté « — », libellés en français, message d'échec du PDF plus lisible, et plus d'écran blanc dans la Répartition des frais quand un frais n'a pas de classe

## [1.59.3] — 2026-12-07 — Correction
- Tiroirs sur ordinateur : boutons et filtres sur une seule ligne

## [1.59.2] — 2026-12-07 — Correction
- Historique du contrôle : liste déroulante et filtres sur une ligne

## [1.59.1] — 2026-12-07 — Correction
- Plus de page vide à la fin des PDF

## [1.59.0] — 2026-12-07 — Fonctionnalité
- Animations du chargement, bon logo dès l'ouverture, aperçu des PDF

## [1.58.4] — 2026-12-07 — Correction
- Historiques lisibles partout (école, Coordination, Sous-coordinations, tiroir d'une école, Contrôle, PDF) : phrases simples au lieu des codes, nom de la personne quand il est connu, dates en français, heure sans les secondes, plus de numéros techniques
- Sous-coordination : les tiroirs Historique, Cas sociaux et prises en charge, Types de frais, Rapport financier et Personnels s'ouvrent de nouveau ; elle lit l'historique de ses écoles seulement
- Super admin : nouvelle icône « Remettre à zéro » à côté de « Utilisation ce mois », avec une petite bulle qui dit son nom

## [1.58.3] — 2026-12-07 — Correction
- Même logo d'Acadéa partout, éclairci et sans plaque blanche en mode sombre ; slogan « La gestion scolaire dans ma poche » sous le logo, à la connexion et au chargement
- Slogan avec ses deux traits or, exactement à la largeur du mot « Acadéa » à la connexion ; logo et slogan plus grands au chargement
- Super admin sur ordinateur : un seul logo, celui du menu de gauche ; « Image sélectionnée. » sans texte inutile
- École suspendue : message en minuscules, « Cette école a été suspendue. Veuillez contacter l'équipe Acadéa. Merci. »

## [1.58.2] — 2026-12-07 — Correction
- Accueil (école et Coordination) : l'étiquette « X % » de chaque frais a la couleur de sa barre ; la date de génération du PDF n'a plus les secondes
- Parent : « Aucun enfant pour cette année scolaire. » quand ses enfants sont dans une autre année, au lieu d'une page vide
- Cas sociaux : « Par année scolaire » se lit en entier sur les petits téléphones

## [1.58.1] — 2026-12-07 — Correction
- Super admin sans finances : il ne lit plus les paiements, dépenses, autres entrées, types de frais, fiches des élèves ni l'historique direct des écoles ; il ne voit que ses propres notifications, messages et conversations ; l'historique du tiroir d'école n'a plus aucune ligne d'argent
- Historique : une ligne sans action ne bloque plus la page (elle s'affiche « Activité enregistrée »)

## [1.58.0] — 2026-12-07 — Fonctionnalité
- Accueil en relief léger (école et Coordination), dates des transactions en français, écran de chargement aux couleurs du logo, petite icône de notification « A » sans accent
- Mode sombre : écran de connexion lisible (texte tapé foncé sur champ blanc, aussi en remplissage automatique ; bouton « Se connecter » du même bleu en clair et en sombre), textes d'exemple plus lisibles dans tous les champs
- Logo des écrans de connexion et de chargement : sans le petit slogan, et en bleu éclairci sans fond en mode sombre
- Onglet « Enfants » : la bande « Mes enfants » du Parent est retirée ; l'étiquette « X % payé » a la couleur de la barre (Parent et personnel) ; un parent sans enfant rattaché voit un message clair au lieu d'une page vide

## [1.57.0] — 2026-12-07 — Fonctionnalité
- Accueil : les chiffres sont dans des sphères en relief, 3 par ligne, pour tous les rôles et dans le PDF ; en-tête : chaque information reste 10 secondes, avec un fondu très doux

## [1.56.7] — 2026-12-07 — Correction
- Élèves par classe : la ligne « Totaux » compte tous les élèves actifs, même sans sexe renseigné (écran et PDF). Coordination : « Toutes les écoles » se lit en entier sur téléphone dans Élèves et Contrôle. Cas sociaux : le PDF de l'Historique indique l'année choisie ou toutes les années, seulement les filtres choisis, et porte un nom de fichier clair.

## [1.56.6] — 2026-12-07 — Correction
- Répartition des frais : l'alerte de nuit au Super admin ne contient plus aucun montant ; contrôle de nuit des résumés : chaque écart noté (école, chiffre, montant) dans les journaux du serveur seulement

## [1.56.5] — 2026-12-07 — Correction
- « E-mail » partout (écrans et messages), « Toutes les écoles (…) » pendant le chargement au lieu de « (0) », fond sombre de la page de la Coordination

## [1.56.4] — 2026-12-06 — Correction
- Une école = une seule monnaie : monnaie de l'année bloquée dès la première opération, ancienne dette d'une autre monnaie refusée, messages en français simple (« Monnaie inconnue »)

## [1.56.3] — 2026-12-06 — Correction
- Coordination : attente au lieu d'un faux 0, espace dans le PDF, bandeau des notifications selon l'appareil

## [1.56.2] — 2026-12-05 — Correction
- Accueil partout (onglets, titres, PDF « Accueil – Résumé de l'école » et nom du fichier), monnaie après le nombre dans la monnaie de l'école, un seul titre « Indicateurs financiers » dans le PDF, Apparence avec interrupteurs et question Annuler / Confirmer (avant-dernière ligne du Menu pour tous les rôles), en-tête en alternance (Bonjour + rôle, école ou Coordination + devise, adresse + téléphone) pour tous les rôles

## [1.56.1] — 2026-12-05 — Correction
- Accueil : graphique « Entrées et sorties » (entrées, sorties, il reste, solde par jour) à l'écran et au PDF ; contenu sur toute la largeur de l'écran ; une couleur par famille dans « Élèves par classe »

## [1.56.0] — 2026-12-05 — Fonctionnalité
- Lot A : résumés par école (5 fonctions serveur, règle de lecture, scripts d'essai, de remplissage et de contrôle) ; arrêt des relances après 24 h ; fiche mal écrite mise de côté et notée ; seules les pannes passagères relancées ; contrôle quotidien des cahiers (lecture seule tant qu'il n'est pas activé)

## [1.55.7] — 2026-12-05 — Correction
- En-tête compact sur une ligne et fiche « École » au toucher du logo ; trait du total sur toute la ligne ; accents partout (messages du serveur, phrases de confirmation affichées avec accents et acceptées aussi sans accents)

## [1.55.6] — 2026-12-05 — Correction
- Esthétique 4 et 5 : couleur des icônes par famille ; carte « Apparence » dans le Menu (Clair / Sombre / Automatique, choix gardé sur l'appareil, PDF toujours clairs)

## [1.55.5] — 2026-12-05 — Correction
- Onglets de la colonne plus grands (texte 16 px, icônes 24 px, onglets de 52 px, 8 px entre deux) ; « KPI financier » devient « Indicateurs financiers » partout (écran et PDF)

## [1.55.4] — 2026-12-05 — Correction
- Montants : alignés à droite dans les tableaux, chiffres de même largeur, totaux en gras avec un trait au-dessus, jamais coupés ; messagerie : silhouettes ou « Aucun message », jamais les deux

## [1.55.3] — 2026-12-05 — Correction
- Chargement : silhouettes grises avec reflet à la place de « Chargement… », et écran Acadéa (double anneau, ACADÉA lettre par lettre, slogan) au démarrage et pendant les grands chargements

## [1.55.2] — 2026-12-05 — Correction
- Onglets : une seule barre du haut sur toute la largeur avec le logo officiel, onglets plus grands, colonne intégrée

## [1.55.1] — 2026-12-05 — Correction
- Sécurité : websocket-driver 0.8.3 (nouvelle faille corrigée)

## [1.55.0] — 2026-12-04 — Fonctionnalité
- Onglets à gauche, espace vide du bas retiré sur ordinateur, pourcentages à la française

## [1.54.0] — 2026-12-04 — Fonctionnalité
- Frais jamais baissés : un frais peut être augmenté ; dès le premier paiement reçu, il ne peut plus être baissé, ni supprimé, ni changé de classe (sans paiement, une erreur de frappe reste corrigeable par le serveur)

## [1.53.7] — 2026-12-04 — Correction
- Boutons « Actualiser » retirés : la flèche ronde de l'en-tête recharge tout

## [1.53.6] — 2026-12-04 — Correction
- Répartition des frais lisible : hiérarchie, barre toujours visible, lignes colorées au clic, lignes à 0 et « Reste » à 0 % cachés

## [1.53.5] — 2026-12-04 — Correction
- Sécurité : websocket-driver 0.8.2 et dompurify 3.5.1 (deux failles graves publiées le 4/12)

## [1.53.4] — 2026-12-02 — Correction
- Justifications cachées sans photo, partage de plusieurs lignes à la fois par cases à cocher (le serveur vérifie chaque ligne), seul le nom souligné dans l'arbre, « 1 % » jamais coupé

## [1.53.3] — 2026-12-02 — Correction
- Répartition des frais : colonne Rubrique fixe sur téléphone, une seule barre en bas du drawer, légende à gauche

## [1.53.2] — 2026-12-02 — Correction
- Répartition des frais : tableau en colonnes partout, barre de défilement fixée en bas, colonne Rubrique plus large, montants lisibles

## [1.53.1] — 2026-12-02 — Correction
- Vue du personnel et fenêtre « Partager » : flèches ↳ nettes et noms non étirés

## [1.53.0] — 2026-12-02 — Fonctionnalité
- Arbre complet du modèle dans les écoles de la coordination : arbre avec %, partage d'une seule ligne, état du modèle pour la Coordination

## [1.52.5] — 2026-12-02 — Correction
- Trois anciens tests lourds ont 60 s au lieu de 5 s (accord de Pacifique) ; règles de vitesse dans AGENTS.md et CLAUDE.md

## [1.52.4] — 2026-12-01 — Correction
- Cas sociaux : « Voir le détail » s'ouvre dans un drawer

## [1.52.3] — 2026-12-01 — Correction
- PDF des Cas sociaux lisible

## [1.52.2] — 2026-12-01 — Correction
- Sécurité : faille websocket-driver corrigée (bibliothèque de Firebase côté serveur, 0.7.5 → 0.8.1), fichiers de verrouillage seulement

## [1.52.1] — 2026-12-01 — Correction
- Cas sociaux : « Voir le détail » marche aussi pour les anciennes lignes d'historique

## [1.52.0] — 2026-12-01 — Fonctionnalité
- Lot lectures 2 : moins de lectures, sans changement d'argent

## [1.51.0] — 2026-12-01 — Fonctionnalité
- Historique des Cas sociaux lisible

## [1.50.2] — 2026-12-01 — Correction
- Règle permanente : deux sous-sessions à la fois, remplacement automatique

## [1.50.1] — 2026-12-01 — Correction
- Types de frais de la Coordination : le Payé compte toute l'année, pas seulement le jour

## [1.50.0] — 2026-12-01 — Fonctionnalité
- Cas sociaux : motif choisi pour chaque élève, responsable calculé (section ou personnel), PDF avec Motif

## [1.49.2] — 2026-12-01 — Correction
- PDF du Dashboard (école et Coordination) identique à l'écran : mêmes blocs, noms, ordre et chiffres ; phrase « anciens élèves » écrite une seule fois (écran et PDF), montant inchangé

## [1.49.1] — 2026-12-01 — Correction
- Mise en production : ship-lot.sh met aussi PASSATION.md à jour (version, contenu, retour arrière) et sa copie de sauvegarde

## [1.49.0] — 2026-11-30 — Fonctionnalité
- Cas sociaux : plusieurs élèves, nature par élève (liste de la 1.46.4), responsable obligatoire, « Autre motif » écrit, bouton « Confirmer » grisé avec la ligne « quoi compléter », Bénéficiaires = année active et Historique = toutes les années, chiffres écrits une fois, PDF sans montant coupé

## [1.48.0] — 2026-11-30 — Fonctionnalité
- Modèle ECP : répartition sur 3 niveaux (rubrique, sous-rubrique, sous-sous-rubrique), en pourcentage ou montant fixe, avec catégories d'écoles, fusion de lignes et « Tout ce qui reste »
- Modèle ECP : le 3e niveau suit les paiements, dépenses, salaires, l'ouverture, « Répartir le Reste », les tableaux et le PDF ; anciens modèles à 2 niveaux inchangés

## [1.47.1] — 2026-11-30 — Correction
- Dashboard Coordination : un paiement ne relit plus que l'école concernée (environ 20 lectures au lieu de plus de 10 000)
- Dashboard Coordination : seul le personnel est lu, plus les comptes parents ; la Répartition des frais n'est préparée qu'à l'ouverture du Menu

## [1.47.0] — 2026-11-30 — Fonctionnalité
- Dashboard : retrait des 6 cartes financières en double (et Arriérés), le calcul des arriérés ne se lance plus à l'ouverture ni pour le PDF

## [1.46.4] — 2026-11-29 — Correction
- Dans un panneau, la croix ✕ revient en arrière d'un niveau et ferme au premier niveau ; plus de bouton « Retour » en plus. Elle demande « Abandonner la saisie ? » si une saisie serait perdue.

## [1.46.3] — 2026-11-29 — Correction
- Modèles de répartition : le formulaire ne saute plus pendant la saisie (« Chargement… » et ligne du brouillon).
- Modèles de répartition : « Abandonner le brouillon » à gauche de « Publier » ; pour publier, il faut taper exactement « PUBLIER CE MODÈLE DE RÉPARTITION ».
- Message plus clair quand une rubrique n'a pas de nom.

## [1.46.2] — 2026-11-29 — Correction
- Une fiche Parent incomplète (sans liste d'élèves) ne rend plus l'écran blanc ; « Aucun enfant rattaché » est affiché.

## [1.46.1] — 2026-11-29 — Correction
- Barre du bas : « Accueil », « Cours », « Horaire » et « Profs » quand le libellé complet ne tient pas ; l'écran « Utiliser le modèle » tient sur les téléphones de 320 de large

## [1.46.0] — 2026-11-29 — Fonctionnalité
- Modèle de répartition (Coordinateur) : « Pourcentage » ou « Montant fixe par élève » (USD et FC), pour les rubriques et les sous-rubriques
- Modèle en préparation gardé en brouillon sur le serveur jusqu'à la publication, avec « Abandonner le brouillon »
- Utiliser le modèle (école) : montant de sa monnaie, ligne « Non affecté » au niveau rubrique, « Reste » au niveau sous-rubrique ; un frais trop petit n'est pas préparé

## [1.45.0] — 2026-11-28 — Fonctionnalité
- Le bouton « Installer Acadéa » s'affiche pour tous les rôles et dans tous les navigateurs, sauf sur iPhone/iPad et dans l'application installée ; sans installation directe, une fenêtre donne deux lignes d'instructions.
- Au téléphone, si « Installer Acadéa » ne tient pas dans la barre du bas, seul « Installer » s'affiche, avec la même icône : jamais de texte coupé.

## [1.44.1] — 2026-11-28 — Correction
- Modèle : « Ajouter les sous-rubriques » quand tous les frais sont déjà en service
- Modèle, au téléphone : ce bouton prend plus de place que « Annuler », chacun sur une seule ligne, à la même hauteur

## [1.44.0] — 2026-11-28 — Fonctionnalité
- Lot 8 : utiliser le modèle de la coordination

## [1.43.1] — 2026-11-28 — Correction
- Rubrique et sous-rubrique obligatoires dans la paie, sans pré-choix ; « Fonctions concernées » retirées du formulaire des sous-rubriques

## [1.43.0] — 2026-11-28 — Fonctionnalité
- Bouton « Répartir le Reste » : l'administrateur répartit une seule fois le Reste d'une rubrique entre ses sous-rubriques (phrase de confirmation, aperçu, même chiffres dans les tableaux, le PDF et chez le Caissier)

## [1.42.6] — 2026-11-28 — Correction
- Prévu rapide : liste des rubriques et liste du Caissier reprennent le prévu gardé tant que son empreinte est la même ; chaque dépense est contrôlée avec le calcul complet

## [1.42.5] — 2026-11-28 — Correction
- Formulaire d'une rubrique : bouton des sous-rubriques visible tout de suite, grisé « Chargement… » puis actif, sans bouger

## [1.42.4] — 2026-11-28 — Correction
- Menu : carte « Enfants » au même modèle que ses voisines pour tous les rôles ; « Bibliothèque » a sa propre icône

## [1.42.3] — 2026-11-28 — Correction
- Dépense sur une sous-rubrique : plus de blocage quand le prévu gardé est ancien, périmé ou absent (prévu recalculé avant l'enregistrement)

## [1.42.2] — 2026-11-28 — Correction
- F2 : part de l'ouverture des sous-rubriques toujours calculée avec le prévu à jour (Caissier, contrôle des dépenses, tableaux)

## [1.42.1] — 2026-11-28 — Correction
- Écran de connexion : légende de la photo retirée ; sur ordinateur, photo nette entière à gauche et même photo floue à l'endroit à droite (plus de miroir) ; logo sans halo

## [1.42.0] — 2026-11-28 — Fonctionnalité
- Sous-rubriques : pour toute rubrique (bouton « Ajouter sous-rubriques »), dans la Partie 2 des cas sociaux, et leurs soldes dans les tableaux 1-2-3, le PDF et la vue partagée ; bouton « Partie 2 » en double retiré ; même règle partout pour les sous-rubriques (montant fixe converti en %, paiements suivants seulement), ligne « Reste », colonnes remplies

## [1.41.0] — 2026-11-28 — Fonctionnalité
- Écran de connexion : fond flou tiré de la photo, sur ordinateur et téléphone (sans miroir)

## [1.40.2] — 2026-11-28 — Correction
- Calendrier : une section confiée à un responsable désigné n'est modifiable que par lui (vérifié aussi par la règle de sécurité) ; un compte aux sections inconnues de l'école reste en lecture seule

## [1.40.1] — 2026-11-27 — Correction
- Dashboards en lignes complètes de 3 cartes : « Visites de classe » pour le Conseiller pédagogique, 3 cartes de priorités pour le Conseiller d'orientation, 2 cartes (fiches de visite, notes de suivi) dans le Pilotage du Préfet d'études

## [1.40.0] — 2026-11-27 — Fonctionnalité
- Lot 7 : modèle commun de répartition de la Coordination (Modèles de répartition, versions publiées, serveur uniquement)

## [1.39.1] — 2026-11-27 — Correction
- Essai « Teacher documents » stabilisé : préparation à l'avance du code demandé par l'écran de connexion sur le serveur de test (aucun changement de l'application ni de ce que vérifie l'essai)

## [1.39.0] — 2026-11-27 — Fonctionnalité
- Lots 10 et 11 : Conseiller pédagogique et Conseiller d'orientation (section obligatoire, règles des conseillers)

## [1.38.0] — 2026-11-27 — Fonctionnalité
- Sous-rubriques de la répartition : pourcentage ou montant fixe, soldes, blocage des sorties, proposition dans la paie

## [1.37.3] — 2026-11-27 — Correction
- Regroupement des fichiers serveur, lot 3 (Super administrateur) : 9 fonctions sur 12, adresses inchangées

## [1.37.2] — 2026-11-27 — Correction
- Regroupement des fichiers serveur, lot 2 (coordination) : 10 fonctions sur 12, adresses inchangées

## [1.37.1] — 2026-11-27 — Correction
- Regroupement des fichiers serveur, lot 1 (enseignants) : 11 fonctions sur 12, adresses inchangées

## [1.37.0] — 2026-11-27 — Fonctionnalité
- Image de l’écran de connexion modifiable par le Super administrateur

## [1.36.0] — 2026-11-27 — Fonctionnalité
- Préfet d’études : cours et absences des enseignants, situation des paiements, validation des bulletins

## [1.35.3] — 2026-11-27 — Correction
- Règle unique des sections appliquée partout ; demandes d’indisponibilité filtrées par le serveur

## [1.35.2] — 2026-11-27 — Correction
- Seul l’administrateur modifie les sections d’un enseignant déjà créé

## [1.35.1] — 2026-11-27 — Correction
- Section obligatoire pour tout élève (serveur) ; options des Humanités rangées au Secondaire

## [1.35.0] — 2026-11-27 — Fonctionnalité
- Réglages R6 : « Responsable des réglages de la section » désigné par l'administrateur, pris en compte par le calendrier et l'horaire

## [1.34.0] — 2026-11-26 — Fonctionnalité
- Réglages R5 : horaire par section (brouillon, validation et publication par section)

## [1.33.0] — 2026-11-26 — Fonctionnalité
- Réglages R4 : calendrier scolaire par section (un compte d'une partie des sections ne modifie que les événements et le statut de ses sections)

## [1.32.0] — 2026-11-26 — Fonctionnalité
- Réglages R3 : jours de cours et heures du Directeur de discipline par section ; test schoolSearchStatus corrigé sous Windows

## [1.31.0] — 2026-11-26 — Fonctionnalité
- Réglages R2 : demandes d'indisponibilité et Historique pédagogique limités aux sections du compte d'études

## [1.30.0] — 2026-11-26 — Fonctionnalité
- Réglages R1 : qui a modifié quoi (nom, fonction, date) et « Déjà modifié par… » pour les cotes et les affectations

## [1.29.0] — 2026-11-26 — Fonctionnalité
- Préfet d'études : bouton « Discipline » (incidents et sanctions de ses sections, en lecture seule)

## [1.28.0] — 2026-11-25 — Fonctionnalité
- Préfet d'études : tableau « Pilotage de mes sections » (effectifs, présence du jour, élèves en difficulté, absences approuvées aujourd'hui)

## [1.27.3] — 2026-11-25 — Correction
- Alertes téléphone et notification « Prise en charge enregistrée » pour le personnel ; « Enfants » sans bande du haut, toujours 3e du Menu

## [1.27.2] — 2026-11-25 — Correction
- « Enfants » s'ouvre sans rechargement ; bouton « Enfants » 3e du Menu

## [1.27.1] — 2026-11-25 — Correction
- Notification de paiement envoyée aussi au membre du personnel dont l'enfant est pris en charge

## [1.27.0] — 2026-11-25 — Fonctionnalité
- Onglet « Enfants » pour le personnel : enfants à charge, frais, paiements et reçus

## [1.26.1] — 2026-11-25 — Correction
- Écran de connexion sur téléphone selon la maquette validée : photo à moitié, avantages animés sur la photo, formulaire à plat sans défilement ; ordinateur : seulement les animations de la photo

## [1.26.0] — 2026-11-25 — Fonctionnalité
- Direction des études : nouveau libellé, champ « Fonction » (Directeur des études, Préfet d'études, Directeur primaire, Directrice maternelle) affichée seule ; création et modification d'enseignants limitées aux sections du directeur, vérifiées par le serveur

## [1.25.5] — 2026-11-25 — Correction
- Écran de connexion sur téléphone : la photo redevient visible (slogan sous la photo, dégradé léger, carte qui ne la recouvre plus) ; ordinateur inchangé

## [1.25.4] — 2026-11-24 — Correction
- Écran de connexion : photo, slogan « La gestion scolaire dans ma poche » et 4 avantages (proposition B)

## [1.25.3] — 2026-11-24 — Correction
- ship-lot.sh attend que la construction soit prête chez Vercel avant les vérifications ; une preuve de source laissée par une construction coupée ne bloque plus ; met en ligne la 1.25.0 (Valves)

## [1.25.2] — 2026-11-24 — Correction
- ship-lot.sh : reprise d'une PR déjà fusionnée dont la construction a échoué, et message d'erreur de la construction écrit dans le journal ; met en ligne la 1.25.0 (Valves)

## [1.25.1] — 2026-11-24 — Correction
- Remise en ligne de la 1.25.0 (Valves : la Visibilité est respectée par les règles de sécurité) après une construction interrompue faute de ressources sur le poste

## [1.25.0] — 2026-11-24 — Fonctionnalité
- Valves : la Visibilité est respectée par les règles de sécurité ; un parent ne lit que les publications qui le concernent ; bouton « Mettre à jour le public » ; script de reprise des publications existantes

## [1.24.3] — 2026-11-24 — Correction
- Valves : photos PNG mieux compressées, publications et notifications seulement pour les familles d'enfants encore inscrits, chargement limité à l'année

## [1.24.2] — 2026-11-24 — Correction
- Remise en ligne de la 1.24.1 (Année scolaire sans rechargement) après une vérification interrompue par le réseau ; ship-lot.sh s'arrête si l'adresse de la version précédente est introuvable

## [1.24.1] — 2026-11-24 — Correction
- Formulaire Année scolaire : il s'ouvre tout de suite avec les données déjà chargées, sans tout relire à chaque ouverture

## [1.24.0] — 2026-11-24 — Fonctionnalité
- Lot F du caissier : remboursement en espèces du trop-perçu lors d'un changement de classe, pris dans « Non affecté », reçu en deux exemplaires

## [1.23.1] — 2026-11-24 — Correction
- Changement d'onglet : l'écran s'ouvre toujours tout en haut, dans tous les modules, sur téléphone et sur ordinateur

## [1.23.0] — 2026-11-24 — Fonctionnalité
- Lot E du caissier : changement de classe d'un élève qui a payé, par le caissier seulement ; paiements rattachés à la nouvelle classe et rubriques corrigées par des écritures inverses ; classe fermée aux écritures directes

## [1.22.0] — 2026-11-23 — Fonctionnalité
- Trop-perçu visible partout : fiche de l'élève, Contrôle (cartes, historique, PDF), tableau de bord de l'école et de la coordination (écran et PDF), fiche vue par la coordination ; le reste à payer ne change pas

## [1.21.1] — 2026-11-23 — Correction
- Partie 2 des cas sociaux réservée à l'Administrateur de l'école : lecture et publication refusées aux autres rôles, écran réservé

## [1.21.0] — 2026-11-23 — Fonctionnalité
- Répartition des frais : mise en route en 3 étapes (vérifier et justifier, valider le solde de départ, activer), école sans paiement activée directement, justification par motif écrit et photo, écart de caisse, dépenses supérieures aux encaissements, solde annulable, encaissements pendant la mise en route répartis à l'activation, justification de « Non affecté »
- Justifications des écritures (motif, photo) consultables plus tard, seulement par l'Administrateur de l'école (« Répartition des frais ») et par le Coordinateur et le Sous-coordinateur pour les écoles qu'ils supervisent (Menu, « Historique ») ; jamais par le Super administrateur
- Historique du Menu Administrateur : s'ouvre sur les activités d'aujourd'hui

## [1.20.3] — 2026-11-23 — Correction
- La page /version.json montre le numéro de version et la date de mise en ligne, et n'est plus gardée en mémoire par le navigateur

## [1.20.2] — 2026-11-23 — Correction
- Répartition des frais : boutons des formulaires mieux placés (« Annuler », « Appliquer à tous les frais », « Retirer la ligne ») et PDF court, un tableau par page

## [1.20.1] — 2026-11-23 — Correction
- Répartition des frais : quand la répartition est active, « Publier le nouveau frais » apparaît et fonctionne pour un frais ajouté en milieu d'année ; chaque frais à publier est repéré pour lui-même ; un seul bouton prépare puis publie toutes les classes ; bouton direct « Partie 2 — cas sociaux » dans le drawer.

## [1.20.0] — 2026-11-23 — Fonctionnalité
- Super administrateur, drawer d'une école plus léger : nombres (élèves, parents, comptes, classes) calculés par le serveur en une seule demande, historique affiché 10 lignes à la fois avec « Voir plus » (index de l'historique), au lieu de télécharger toutes les données de l'école.

## [1.19.0] — 2026-11-23 — Fonctionnalité
- Partie 2 — cas sociaux : un seul formulaire pour tous les frais (liste des frais, « Appliquer à tous les frais », frais marqués « modifié »), une seule publication avec la phrase « PUBLIER LA PARTIE DEUX » tapée à la main, « Non affecté » reçoit toujours le reste (total inférieur à 100 % permis), partie des cas sociaux dans « Ajouter une répartition » publiée en même temps, et un cas social qui avait déjà payé selon la partie 1 suit la partie 2 pour ses paiements suivants.

## [1.18.7] — 2026-11-22 — Correction
- Super administrateur, onglet Écoles : compteur « 29 écoles » sans « recherche… » bloqué, la recherche n'est plus relancée à l'ouverture d'une école, et les données d'une école déjà ouverte s'affichent tout de suite (relues seulement si l'école a changé ou avec « Actualiser »)

## [1.18.6] — 2026-11-22 — Correction
- Partie 2 des cas sociaux : bouton « Retirer la ligne » sur chaque rubrique et sur « Non affecté » ; une ligne retirée ne reçoit plus rien et la publication n'est plus refusée

## [1.18.5] — 2026-11-21 — Correction
- Notifications : sur un téléphone partagé, l'ancien compte ne reçoit plus ses notifications quand un autre compte active les siennes ; le jeton du navigateur est retiré même sans réseau (P4 lot 4)

## [1.18.4] — 2026-11-21 — Correction
- Changement de classe refusé (écran et serveur) pour un élève qui a déjà des paiements cette année, en attendant le remboursement automatique du trop-perçu ; sans paiement, le changement reste possible

## [1.18.3] — 2026-11-21 — Correction
- Aucune donnée d'un compte visible pour le suivant quand la session se termine toute seule (compte désactivé, session expirée) ou quand un autre compte se connecte dans un autre onglet (P4 lot 3)

## [1.18.2] — 2026-11-21 — Correction
- Historique : ajouts et modifications d'élèves (qui, quand, avant / après) dans le drawer « Historique » de l'administrateur, avec toutes les activités des utilisateurs de l'école, filtres utilisateur, type et période, et « Voir plus » ; bouton « Ajouter un élève » du caissier sur une seule ligne, avec l'icône de l'onglet Élèves ; bandeau de l'élève sélectionné avec le nom seul

## [1.18.1] — 2026-11-21 — Correction
- Répartition des frais : boutons « Enregistrer » et « Ajouter », champ « Nouvelle rubrique » assez large, icône « Actualiser » à droite du statut ; sans répartition configurée, ni tableaux ni « Non affecté » (écran et PDF), seulement « Aucune répartition n'est encore configurée. », suivi de « Cliquez sur « + Ajouter » pour commencer. » pour les comptes qui ont ce bouton

## [1.18.0] — 2026-11-21 — Fonctionnalité
- Caissier : fiche élève depuis « Enregistrer un paiement » (stylo, « Ajouter un élève », retour au paiement), mêmes droits que le secrétaire sur la fiche élève, historique des modifications visible par l'administrateur, et correction de « Aucun élève trouvé. »

## [1.17.1] — 2026-11-21 — Correction
- PDF : nom de l'école et titre du document à nouveau en gras ; la date de génération reste dans son cadre (reçu, dépense et tous les PDF à bandeau)

## [1.17.0] — 2026-11-21 — Fonctionnalité
- Super administrateur : les destinataires des messages se cherchent par nom, page par page, et la messagerie ne se recharge plus à chaque ouverture (lot 6)

## [1.16.8] — 2026-11-20 — Correction
- Messages d'erreur clairs en français partout (réseau, délai, session, autorisation), bouton « Réessayer » qui relance vraiment, relance automatique des chargements au retour du réseau (jamais pour l'argent)

## [1.16.7] — 2026-11-20 — Correction
- Écran de connexion : retrait du rappel « téléphone partagé » ajouté avec la 1.16.6

## [1.16.6] — 2026-11-20 — Correction
- Déconnexion : nettoyage complet de l'appareil (mémoires, devises des dépenses, copies hors ligne, notifications affichées), puis page rechargée ; les brouillons non envoyés restent
- Page de connexion : rappel pour les téléphones partagés

## [1.16.5] — 2026-11-20 — Correction
- Rapport financier PDF : tous les paiements et toutes les dépenses de la période (plus de coupure à 24 lignes), colonne Classe remplie, totaux des tableaux égaux à la synthèse

## [1.16.4] — 2026-11-20 — Correction
- Effacement d'école : une coupure réseau ne recrée plus une école vide « en cours d'effacement »
- Recette Publicité (staging) : ses écoles et comptes d'essai sont effacés au lieu d'être désactivés

## [1.16.3] — 2026-11-20 — Correction
- Déconnexion : elle se termine toujours, même sans réseau (le compte précédent ne revient plus au rechargement)
- Déconnexion : avertissement s'il reste des brouillons non envoyés (ils restent sur l'appareil, réservés au compte, et ne sont jamais supprimés)

## [1.16.2] — 2026-11-20 — Correction
- Reçu de paiement : description du paiement à la place du caissier, nom et fonction du caissier sous la signature
- PDF (tous les documents à bandeau) : le logo de secours en lettres, utilisé quand l'école n'a pas d'image de logo, reste sur une ligne dans son carré ; un sigle long comme « GSAGAPÉ » ne laisse plus un « E » déborder sous le carré

## [1.16.1] — 2026-11-20 — Correction
- Super administrateur : l'ouverture ne charge plus toutes les écoles ni toutes les années ; une école se lit à l'ouverture de son drawer, toutes les écoles seulement pour les écrans qui en ont encore besoin

## [1.16.0] — 2026-11-19 — Fonctionnalité
- Super administrateur : la recherche des écoles est faite par le serveur (liste de recherche tenue à jour automatiquement), 25 écoles par page avec « Voir plus »

## [1.15.3] — 2026-11-19 — Correction
- Présence (Directeur de Discipline) : l'onglet reste en mémoire après sa première ouverture et s'affiche tout de suite au retour ; tris des élèves beaucoup plus rapides

## [1.15.2] — 2026-11-19 — Correction
- Répartition des frais : mise à jour seulement quand quelque chose change (compteur tenu par le serveur, plus de vérification en boucle), état d'activation qui finit toujours de charger, description dans le Menu, commandes sur une ligne au téléphone, renommage par phrase tapée à la main, partage dans un drawer à part, « Préparer la nouvelle version » seulement quand c'est possible, textes justifiés, bouton Actualiser en icône, boutons moitié-moitié (répartition et archivage d'un élève)

## [1.15.1] — 2026-11-19 — Correction
- Recherche des élèves plus légère : le matricule se trouve par son début ou sa fin, l'option est filtrée après une recherche, 12 index inutiles retirés

## [1.15.0] — 2026-11-19 — Fonctionnalité
- Campagnes publicitaires dans l'en-tête : bannière « Publicité » tournante (30 s par défaut, part d'affichage), gérée par le Super administrateur, jamais sur les reçus, rapports, PDF ni écrans de paiement, statistiques groupées sans donnée personnelle

## [1.14.0] — 2026-11-19 — Fonctionnalité
- Répartition des frais : rubrique d'imputation au-dessus du solde avec les montants de la rubrique, blocage au-delà de son disponible, précision obligatoire pour la nature « Autre », texte des étapes d'activation mis à jour, boutons « Partager » et « PDF », onglets fixes, filtres adaptés au téléphone, phrases de confirmation pour partager et retirer

## [1.13.4] — 2026-11-19 — Correction
- Dashboard Coordination et Sous-coordination : les écoles exclues sont nommées avec leur année active et la façon de corriger ; aucun chiffre à 0 n'est affiché ni exporté quand aucune école n'est comptée

## [1.13.3] — 2026-11-19 — Correction
- Recettes automatiques du staging : elles effacent désormais complètement leurs écoles d'essai à la fin (écoles, documents, sous-documents, signaux, fichiers, comptes) au lieu de les désactiver ; commande de nettoyage des écoles d'essai déjà retirées (essai à blanc, effacement, vérification). Staging uniquement.

## [1.13.2] — 2026-11-19 — Correction
- Messages : le destinataire Coordinateur apparaît tout de suite et l'écran ne s'actualise plus en boucle

## [1.13.1] — 2026-11-19 — Correction
- Super administrateur : l'onglet Messages ne montre plus que « Nouveau message » ; « Messages et réponses » n'est plus que dans la cloche (lot SA-6a).

## [1.13.0] — 2026-11-18 — Fonctionnalité
- Répartition des frais : deux onglets et partage des rubriques avec le personnel
  - Onglets « Répartition annuelle » et « Partage répartition » (Administrateur seulement)
  - « Afficher » partage une rubrique avec tout le personnel (y compris celui ajouté plus tard) ou des personnes choisies, avec un espace Acadéa
  - Le personnel voit un seul drawer, en lecture seule : la ligne d'ensemble des rubriques partagées, PDF compris ; aucun élève ni autre rubrique
  - Retrait à une personne ou à tout le personnel, pour tout le drawer ou des rubriques au choix
  - « Rubriques de l'année » : plus de « Ajouter une rubrique » ni « Masquer » ; « Supprimer » seulement pour une rubrique jamais utilisée
  - Une rubrique créée par « + Nouvelle rubrique… » n'est enregistrée qu'avec la répartition

## [1.12.0] — 2026-11-18 — Fonctionnalité
- Dashboard Super administrateur : chiffres calculés par le serveur (écoles et administrateurs recomptés à chaque ouverture, élèves et parents gardés 10 minutes avec l'heure du calcul), « — » pendant le chargement au lieu de 0, écoles supprimées exclues de la carte « Écoles » (lot SA-3).

## [1.11.7] — 2026-11-18 — Correction
- Vérifications GitHub moins coûteuses : exécutions dépassées annulées, outils de test gardés

## [1.11.6] — 2026-11-18 — Correction
- Prévu du tableau 2 : chaque cas social suit la partie qu'il utilise vraiment
  - Déjà réparti selon la partie 1 : partie 1 ; selon une partie 2 : celle-ci puis les suivantes ; sans paiement réparti : la partie 2 publiée
  - Le prévu gardé est recalculé au premier paiement réparti d'un cas social (ou à un changement de partie 2)
- Note (décision du 18/11) : un arriéré d'une année passée qui n'avait pas de répartition publiée reste encaissé en « Non affecté (arriéré AAAA-AAAA) », même si le prévu suivrait la répartition de cette année si elle existait. Aucun écart aujourd'hui ; choix volontaire, pas de correction prévue.

## [1.11.5] — 2026-11-18 — Correction
- Outils de mesure du Super administrateur sur le staging : mesure par onglet, lectures Firestore minute par minute, création, effacement et vérification d'écoles fictives (lot SA-0). Aucun changement pour les utilisateurs.

## [1.11.4] — 2026-11-18 — Correction
- Répartition des frais : créer deux rubriques à la suite ne referme plus le champ de la seconde ; test e2e fiabilisé

## [1.11.3] — 2026-11-18 — Correction
- Logo de l'école rangé à part : les écrans lisent des données d'école beaucoup plus légères, le logo est lu seulement quand il s'affiche

## [1.11.2] — 2026-11-18 — Correction
- Dashboards : les vérifications (devises historiques, arriérés, actualisation) se font discrètement, sans bandeau temporaire ni saut de page ; des squelettes gris gardent la place des chiffres, jamais un chiffre provisoire.

## [1.11.1] — 2026-11-18 — Correction
- Partie 2 corrigée : les paiements suivants des cas sociaux suivent la nouvelle partie 2 (lot 27c-4)

## [1.11.0] — 2026-11-18 — Fonctionnalité
- Partie 2 de la répartition, propre aux cas sociaux (lot 27c-4)

## [1.10.0] — 2026-11-18 — Fonctionnalité
- Répartition des frais : prévu des lignes d'arriérés (ce que les élèves actifs devaient encore au début de l'année, par année passée)

## [1.9.5] — 2026-11-18 — Correction
- Dettes des années antérieures : affichage plus rapide (lectures groupées, lecture seule), gardées en mémoire par élève et recalculées seulement si un paiement d'arriéré ou la fiche change ; indicateur de chargement sur cette section seulement

## [1.9.4] — 2026-11-18 — Correction
- Contrôle (Coordination) : « Toutes les années » retiré (écran financier) ; Cas sociaux : l'année active est choisie par défaut

## [1.9.3] — 2026-11-18 — Correction
- Reçus : jamais deux fois le même numéro dans une école (compteur par école et par préfixe) ; comptes : jamais deux comptes de connexion pour la même adresse e-mail

## [1.9.2] — 2026-11-18 — Correction
- Matricules des élèves : numéro calculé sur toute l'école, toutes années confondues, avec un compteur unique par école et par préfixe ; un matricule ne peut plus être donné deux fois, même lors d'inscriptions simultanées

## [1.9.1] — 2026-11-18 — Correction
- Listes « Année scolaire » (tous les rôles) : années « (ne pas utiliser) » cachées partout sans être supprimées ; un seul premier choix « 2026-2027 (année active) », sélectionné par défaut, puis les années passées de la plus récente à la plus ancienne, puis « Toutes les années »

## [1.9.0] — 2026-11-18 — Fonctionnalité
- Ouverture d'une année scolaire : seulement le nom (dates calculées), année en avance ou passée refusée avec un message clair (bascule le 1er août, année suivante dès le 1er juillet, heure de Kinshasa), pour le Coordinateur comme pour l'Administrateur d'une école libre ; identifiant différent si l'ancien existe déjà

## [1.8.1] — 2026-11-17 — Correction
- Onglet Élèves : « Tous » en premier dans le filtre (Tous, Actifs, Archivés, Filles, Garçons), à l'école comme en Coordination et Sous-coordination

## [1.8.0] — 2026-11-17 — Fonctionnalité
- Répartition des frais : chaque arriéré encaissé va dans sa propre ligne « … (arriéré AAAA-AAAA) » avec son disponible, regroupée sous « Arriérés AAAA-AAAA » dans les trois tableaux et le PDF ; le Caissier peut y imputer une dépense ou un paiement du personnel dans la limite du disponible

## [1.7.0] — 2026-11-17 — Fonctionnalité
- Onglet Élèves : filtres « Filles » et « Garçons » (élèves actifs), nombre d'élèves pour chaque choix et signalement des fiches sans sexe renseigné

## [1.6.0] — 2026-11-17 — Fonctionnalité
- Anciens élèves : chaque paiement compte du même montant dans le prévu et dans l'encaissé (tableaux de bord Administrateur et Caissier, Coordination, Sous-coordination, rapport financier, Répartition des frais et PDF), avec la mention « dont anciens élèves »

## [1.5.0] — 2026-11-17 — Fonctionnalité
- Répartition des frais : espace clair entre les trois tableaux (écran, téléphone, PDF)
- Répartition des frais : drawer préparé dès la connexion, affiché tout de suite à chaque ouverture, mis à jour seulement quand quelque chose change réellement
- Prévu annuel gardé côté serveur : les élèves ne sont relus que s'ils ont changé (beaucoup moins de lectures)

## [1.4.0] — 2026-11-17 — Fonctionnalité
- Répartition des frais : trois tableaux avec les mêmes colonnes — élèves normalement inscrits, cas sociaux et prises en charge, ensemble (somme des deux).
- Ouverture et dépenses d'une rubrique partagées entre les tableaux 1 et 2 à proportion de leurs encaissements ; « Non affecté » dans chaque tableau ; rubrique sans montant cachée.
- Pourcentage après le nom de la rubrique (« Salaires (60 %) », ou « (40 % et 60 %) » avec le détail par frais), dans les tableaux et le PDF.
- PDF : textes justifiés, école, année et devise une seule fois en en-tête.
- Technique : l'extension de construction « @vitejs/plugin-react » est rangée parmi les outils de développement (elle ne fait pas partie de l'application en ligne) ; l'audit de sécurité des dépendances de production repasse sans alerte élevée.

## [1.3.0] — 2026-11-17 — Fonctionnalité
- Répartition des frais : catalogue des rubriques propre à chaque école et à chaque année ; choix dans une liste déroulante avec « + Nouvelle rubrique… » ; une rubrique réutilisée additionne ses montants sans doublon.
- Rubriques : renommer à tout moment ; supprimer seulement si jamais utilisée, sinon masquer (l'historique reste).
- Enregistrer une dépense et Paiement du personnel : même liste de rubriques (avec « Non affecté »), disponible affiché ; une rubrique masquée n'est plus proposée.

## [1.2.0] — 2026-11-17 — Fonctionnalité
- Répartition des frais : tâche automatique toutes les 10 minutes qui reprend tous les paiements en attente (créations, corrections et suppressions), sans dépendre d'un écran.
- Alerte (notification et badge) à l'Administrateur de l'école et au Super administrateur si un paiement reste en attente plus d'une heure.
- Contrôle chaque nuit : tout l'encaissé doit être réparti au centime près, par école, année et devise ; alerte détaillée au Super administrateur en cas d'écart.
- Garantie testée qu'un paiement n'est jamais réparti deux fois, même si plusieurs reprises se croisent.

## [1.1.1] — 2026-11-17 — Correction
- Procédure de version et de mise en production commune à tous les agents (scripts/release, CHANGELOG.md, AGENTS.md, CLAUDE.md) et contrôle GitHub version-check.

## [1.1.0] — 2026-11-17 — Fonctionnalité
- Répartition des frais : un paiement d'élève n'est plus jamais bloqué ; s'il ne peut pas être réparti tout de suite, il est mis en attente puis repris automatiquement par le serveur (juste après le paiement, avant chaque dépense ou paiement du personnel) (PR #86).
- Suppression de la pause de la répartition (PR #86).
- 11 tests de non-régression des formulaires de dépense et de paiement du personnel (PR #86).

## [1.0.0] — 2026-11-17 — Version de départ
- Numéro de version affiché sous « Déconnexion » dans le Menu de tous les rôles (PR #85).
- Base : lots 20 à 26c déjà en production (messagerie, notifications push, cas sociaux réservés à l'Administrateur, suppression des tiers, correctifs des drawers).

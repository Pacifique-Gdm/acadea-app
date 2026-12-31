// Règle de Pacifique (24/12/2026) : au téléphone, chaque rangée de filtres ou de boutons est dans la barre commune (ButtonBar).
// Ce test lit TOUT le code des écrans. Une rangée nouvelle ou oubliée le rend rouge : la mettre dans <ButtonBar>.
// Une exception se décide avec Pacifique et s'écrit ci-dessous avec sa raison ; une exception devenue inutile le rend rouge aussi.
// Limite connue : des champs simplement empilés, dont la valeur est un brouillon, sont lus comme un formulaire.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scan, scanHtml, type Finding } from "./rangees.testtools";

const EXCEPTIONS: { reason: string; rows: Record<string, string[]> }[] = [
  {
    reason: "Écran Horaires (maquette acceptée le 31/12/2026) : quatre étapes numérotées, deux cartes à choisir et des messages empilés, chacun avec son propre bouton ; ce ne sont pas des rangées.",
    rows: {
      "modules/studies/PublishAtDateDrawer": ["champ jj/mm/aaaa · bouton Montrer moins Voir les … heures"],
      "modules/studies/StudySchedulesModule": [
        "liste Section de l’horaire · liste Horaire affiché · bouton Voir l’horaire en cours Voir le nouvel h · bouton Annuler ce changement · bouton Revenir à l’ancien horaire · bouton {studyDayLabel(item)}",
        "bouton Refaire · bouton Vérifier · bouton Valider · bouton Publier",
        "bouton Modifier l’horaire en cours · bouton Générer un horaire",
      ],
    },
  },
  {
    reason: "Champs d'un formulaire à remplir : tous doivent rester visibles, un champ caché par le défilement serait oublié.",
    rows: {
      "components/AllocationSubRubricSelect": [
        "liste {chosen.sub} · liste {chosen.child ?? \"\"}",
      ],
      "components/discipline/AttendanceSettingsDrawer": [
        "case {schoolDaySet.has(day)}",
        "bouton Réinitialiser ${attendanceSchoolDayLabel · date Heure limite ${attendanceSchoolDayLabels",
      ],
      "components/discipline/ManualAttendanceClassDrawer": [
        "date {date} · liste {status} · liste {reason}",
      ],
      "modules/absence/AbsenceFields": [
        "champ jj/mm/aaaa",
      ],
      "modules/meetings/MeetingForm": [
        "champ jj/mm/aaaa · date {startTime} · date {endTime}",
        "date {startTime} · date {endTime}",
        "case {chosen.includes(person.userId)}",
      ],
      "modules/leave/SchoolLeaveForms": [
        "champ jj/mm/aaaa",
        "case {checked}",
      ],
      "modules/biometrics/StaffManualAttendance": [
        "date {day} · liste {status} · liste {reason}",
      ],
      "modules/biometrics/StaffSchedulePage": [
        "case {days.includes(key)}",
        "date {from} · date {to}",
      ],
      "components/discipline/NewSanctionDrawer": [
        "date {startDate} · champ {duration}",
      ],
      "components/offline/OfflineDraftForms": [
        "liste Cours préchargé · liste Période · liste Élève · liste Statut de la cote · champ Cote locale · champ Confirmation de modification de cote",
      ],
      "components/parents/ParentFormEditor": [
        "champ {compactFor ? label : undefined} · liste Sexe · champ {value} · champ {placeholder} · bouton {isVisible ? \"Masquer le mot de passe\" : · bouton Lier à un élève (facultatif)",
      ],
      "components/pdf/PdfSettingsFields": [
        "liste {value}",
      ],
      "components/personnel/PersonnelPaymentForm": [
        "liste {month} · champ {periodYear}",
      ],
      "components/personnel/PersonnelPayrollHistory": [
        "liste {periodMonth} · champ {periodYear}",
      ],
      "components/ui/PersonNameFields": [
        "champ {compactFor ? label : undefined} · liste Sexe",
      ],
      "components/valves/ValvesDrawerContent": [
        "champ {value} · liste {kind} · liste {visibility} · liste {targetClassKey} · texte Rédigez la publication · bouton Supprimer",
      ],
      "modules/advisors/ClassVisitsContent": [
        "liste {editing.input.classId} · liste {editing.input.teacherId} · liste {editing.input.subjectId} · date {editing.input.visitDate} · texte {editing.input.strengths} · texte {editing.input.improvements}",
      ],
      "modules/control/ControlModule": [
        "liste {studentId} · liste Type de frais · champ {ariaLabel} · texte Description du paiement (facultatif) · bouton Enregistrer",
        "liste {expenseCategory} · champ Ex. : réparation du portail · champ {ariaLabel} · liste {value} · liste {chosen.sub} · liste {chosen.child ?? \"\"}",
        "liste Type d'enregistrement · champ Rechercher par nom, postnom, prénom ou m · bouton | · bouton Modifier la fiche de l’élève · bouton Effacer l’élève sélectionné · liste Type de frais",
      ],
      "modules/coordination/AllocationTemplateEditor": [
        "champ ${label} — montant en ${field === \"usd\"",
        "liste {label} · champ ${label} — montant en ${field === \"usd\" · champ ${name} en pourcentage",
      ],
      "modules/coordination/AllocationTemplateLines": [
        "case Cocher ${label} · texte {label} · bouton Retirer ${label} · bouton % · bouton Fixe · champ ${label} en pourcentage",
      ],
      "modules/coordination/SubCoordinationManagement": [
        "liste École à transférer · liste Sous-coordination cible · bouton Transférer",
      ],
      "modules/menu/FeeAllocationActivation": [
        "case \"proof-mode\" · liste {proofSelected} · texte {proofReason} · liste {declarationCurrency}",
        "case \"proof-mode\"",
      ],
      "modules/menu/FeeAllocationDrawer": [
        "case {targets.length > 0 && selected.length = · case {selected.includes(fee.id)}",
        "champ {rubric.value} · bouton Retirer la ligne",
      ],
      "modules/menu/FeeAllocationSharing": [
        "case {`retrait-${viewer.id}`} · case {picked.includes(id)} · champ Tapez exactement « ${phrase} »",
      ],
      "modules/menu/FeeAllocationSocialPart": [
        "liste Mode ${line.name} · champ Valeur ${line.name} · bouton Retirer la ligne ${line.name}",
        "champ Valeur ${line.name} · bouton Retirer la ligne ${line.name}",
        "liste Frais de la partie 2 · bouton {onCopyPartOne} · champ Montant net du cas social · champ Phrase de confirmation de la partie 2 · bouton Annuler",
      ],
      "modules/menu/MenuModule": [
        "case {schoolFormEducationLevels.includes(leve",
        "champ Nouvelle option · bouton Ajouter · champ Phrase de confirmation de l'ajout de l'o · bouton Annuler · bouton Confirmer l'ajout",
        "liste {personnelCreationKind} · champ {compactFor ? label : undefined} · liste Sexe · champ {value} · liste {jobTitle} · bouton Copié Copier",
      ],
      "modules/menu/PersonnelDrawerContent": [
        "champ {value}",
        "champ {value} · champ jj/mm/aaaa",
        "champ {value}",
        "champ {value}",
      ],
      "modules/menu/SubRubricsPanel": [
        "liste {line.mode} · champ {line.value}",
      ],
      "modules/menu/SocialSubRubrics": [
        "liste Mode ${line.name} · champ Valeur ${line.name} · bouton Retirer la ligne ${line.name}",
        "champ Valeur ${line.name} · bouton Retirer la ligne ${line.name}",
      ],
      "modules/menu/SocialSupportDrawer": [
        "champ {values[p.fee.id]} · champ {ariaLabel}",
      ],
      "modules/messages/AdministrativeRecipientSelector": [
        "case {selectedIds.includes(recipient.uid)}",
      ],
      "modules/messages/MessagesModule": [
        "liste {SEND_TO_LABEL} · liste {question} · champ Rechercher par nom ou fonction · bouton Retirer ${recipient.name} · case {selectedIds.includes(recipient.uid)} · liste {schoolCategoryQuestion(\"parents\")}",
      ],
      "modules/secretary/OutgoingCorrespondenceForm": [
        "liste {value} · champ {value}",
        "liste {value} · champ {value} · texte {value}",
        "liste {value} · champ {value}",
        "champ {value} · bouton Ajouter · champ Intitulé · champ Nombre d’exemplaires · case {entry.includeInPdf} · bouton Retirer",
        "liste {value} · champ {value} · texte {value}",
        "liste {value} · texte {value}",
        "champ Intitulé · champ Nombre d’exemplaires · case {entry.includeInPdf} · bouton Retirer",
        "champ Nom ou fonction · champ Institution · champ Motif · case {entry.includeInPdf} · bouton Retirer",
      ],
      "modules/secretary/SecretaryAiAssistant": [
        "case {caption}",
        "liste {tone} · liste {length}",
        "texte {sections[key] ?? \"\"} · texte {editableSections[key] ?? \"\"}",
        "texte {original} · texte {editableProposal}",
      ],
      "modules/secretary/SecretaryReportsModule": [
        "date {startTime} · date {endTime}",
      ],
      "modules/secretary/SignatoriesEditor": [
        "champ Noms · champ Fonction · bouton Supprimer ${item.name || \"ce signataire\"",
      ],
      "modules/studies/GradePublicationDrawer": [
        "liste Comparaison du pourcentage · champ Valeur du pourcentage",
        "liste Type de frais et comparaison · champ Montant payé",
      ],
      "modules/studies/StudyPeriodsModule": [
        "liste Vacation · liste Jours concernés",
        "date Heure de début · date Heure de fin",
        "case {selectedIds.includes(item.id)}",
        "liste ${operationalClassLabel(item)} — ${DAY_L",
      ],
      "modules/studies/StudyTeachersModule": [
        "liste {teacherId} · bouton {toggleOpen} · bouton {() => toggle(option.value)} · bouton Modifier le nom du cours sélectionné · champ {newSubject} · bouton Ajouter un cours",
        "liste Taille du bloc ${index + 1} · bouton Supprimer le bloc ${index + 1}",
        "champ {renamedSubject} · champ Confirmation du renommage",
      ],
      "modules/studies/TeacherAvailabilityDrawer": [
        "date Début ${DAY_LABELS[day]} ${index + 1} · date Fin ${DAY_LABELS[day]} ${index + 1} · bouton Retirer la plage ${DAY_LABELS[day]} ${in",
      ],
      "modules/teacher/TeacherAvailabilityRequestsDrawer": [
        "date {date} · liste {type} · date {start} · date {end} · texte {reason}",
        "date {start} · date {end}",
      ],
      "modules/teacher/TeacherDocumentsDrawer": [
        "liste {assignmentId} · liste {category} · champ Titre * · champ Chapitre ou thème · texte Description · bouton Ajouter le document",
      ],
      "modules/teacher/TeacherGradingDrawer": [
        "champ Cote maximale · bouton {() => { setEditingMaxScore(true); setCo",
        "champ Cote de ${student.nom} · liste Statut de ${student.nom}",
      ],
      "modules/teacher/TeacherProgressDrawer": [
        "date {plannedAt} · date {taughtAt}",
        "champ {periods} · liste {status}",
      ],
    },
  },
  {
    reason: "Cadre qui contient des parties l'une sous l'autre : ses vraies rangées sont vérifiées chacune à part.",
    rows: {
      // 25/12/2026 (Pacifique, 23 h 31) : « Toutes les fonctions (…) » en pleine largeur sous les boutons, jamais coupé.
      "modules/biometrics/StaffAttendanceSheet": [
        "champ Rechercher un membre du personnel… · date Jour · liste Fonction",
      ],
      "App": [
        "bouton {BACK_LABEL} · bouton Délier le parent · bouton Lier à un parent · pdf Voir le reçu PDF du paiement ${payment.r · champ Rechercher un parent · bouton Téléphone non renseigné · E-mail non ren",
      ],
      "components/AllocationJustifications": [
        "bouton Voir les justifications · lien Voir la photo",
      ],
      "components/messages/MessageDrawerContent": [
        "bouton Détail des transferts ( ) · pdf Télécharger ${attachment.name} · bouton Répondre · bouton Transférer · texte Votre réponse · bouton Envoyer",
      ],
      "components/offline/OfflineQueuePanel": [
        "bouton Fermer · champ Confirmation d'abandon du brouillon · bouton Confirmer l'abandon · bouton Abandonner après vérification · bouton Réessayer la synchronisation · liste Cours préchargé",
      ],
      "components/school/YearScreen": [
        "bouton Déconnexion · bouton Active au",
      ],
      "components/students/StudentDetailPage": [
        "bouton Délier le parent · bouton Lier à un parent",
      ],
      "components/students/StudentsToPlaceDrawer": [
        "case {checked.length === ids.length && ids.le · case Cocher ${fullName(student)} · liste Placer les cochés de ${group.label} dans · bouton Voir les autres · bouton Réduire la liste · bouton Placer ( )",
      ],
      "components/valves/AttachmentViewer": [
        "lien Ouvrir le lien externe · lien Ouvrir le document",
      ],
      "modules/library/LibraryDrawer": [
        "bouton Filtres actifs · bouton Effacer la recherche et les filtres",
      ],
      "modules/parent/ParentPortal": [
        "bouton Retour aux enfants · pdf PDF",
      ],
      "modules/platform/PlatformModule": [
        "bouton Copié Copier · bouton Créer une autre école · bouton Fermer · champ {value} · champ {compactFor ? label : undefined} · liste Sexe",
      ],
      "modules/secretary/SecretaryMedicalTools": [
        "bouton Consulter la fiche médicale de ${student · bouton Créer",
      ],
      "modules/studies/StudyTeachersModule": [
        "bouton Historique des enseignants archivés ( ) · bouton affectation historique affectations hist",
        "bouton Modifier l’affectation · bouton Désactiver",
      ],
      "modules/teacher/TeacherPortal": [
        "bouton ${label} : ouvrir · pdf PDF · champ Rechercher un outil · bouton Effacer la recherche · bouton … sur … · bouton {onClick}",
      ],
    },
  },
  {
    reason: "Cartes ou cases à toucher (visites, écoles, heures, jours du calendrier), pas une rangée de boutons.",
    rows: {
      "components/school/YearScreen": [
        "bouton Active au",
      ],
      "modules/coordination/SubCoordinationManagement": [
        "bouton {() => void changeSchool(school.id, \"add",
      ],
      "modules/studies/BlockedHoursDrawer": [
        "bouton ✓ (pause)",
      ],
      "modules/studies/FreeHourPlacementDrawers": [
        "bouton ✓",
      ],
    },
  },
  {
    reason: "Étiquettes des personnes ou des choix déjà faits, chacune avec sa croix : toutes restent visibles.",
    rows: {
      "components/platform/AdCampaignsDrawer": [
        "bouton Retirer ${schoolNames.get(schoolId) ?? s",
      ],
      "components/ui/MultiSelectDropdown": [
        "bouton Retirer ${option.label}",
      ],
      "modules/control/ControlModule": [
        "bouton Modifier la fiche de l’élève · bouton Effacer l’élève sélectionné",
      ],
      "modules/coordination/AllocationTemplateCategories": [
        "bouton Retirer l'autre nom ${alias}",
      ],
      "modules/messages/AdministrativeRecipientSelector": [
        "bouton Retirer ${recipient.name}",
      ],
      "modules/messages/MessagesModule": [
        "bouton Retirer ${parent.fullName}",
        "bouton Retirer ${parent.fullName}",
      ],
      "modules/platform/PlatformMessages": [
        "bouton ×",
      ],
    },
  },
  {
    reason: "Barre des onglets du bas et bandeau du haut : ils ne changent pas (décision de Pacifique).",
    rows: {
      "components/layout/MobileBottomNavigation": [
        "bouton {shortNavLabel(item.label) ? item.label · bouton Installer Acadéa",
      ],
      "modules/coordination/CoordinationPortal": [
        "bouton {failed && !turning ? \"Actualiser : des · bouton Messagerie",
      ],
      "modules/platform/PlatformModule": [
        "bouton {failed && !turning ? \"Actualiser : des · bouton Messagerie",
      ],
    },
  },
  {
    reason: "Petit bouton posé dans le champ lui-même (œil du mot de passe).",
    rows: {
      "components/auth/LoginScreen": [
        "champ Votre mot de passe · bouton {showPassword ? \"Masquer le mot de passe",
      ],
      "components/ui/PasswordField": [
        "champ {placeholder} · bouton {isVisible ? \"Masquer le mot de passe\" :",
      ],
    },
  },
  {
    reason: "Petites icônes d'action d'une ligne de tableau ou d'une carte, sans texte.",
    rows: {
      "components/valves/ValvesDrawerContent": [
        "bouton Mettre à jour le public · bouton \"Modifier\" · bouton \"Supprimer\"",
      ],
      "modules/parents/ParentsModule": [
        "bouton {() => editParent(parent)} · bouton {() => deleteParent(parent)} · bouton active Désactiver Réactiver",
      ],
      "modules/students/StudentsModule": [
        "bouton {() => onOpenStudent(student.id)} · bouton {() => openReactivateStudentDialog(stude · bouton {() => openEditStudentForm(student)} · bouton {() => removeStudent(student.id)} · bouton Confirmer la fin de scolarité · bouton Réinscrire en 4ème Humanité",
      ],
    },
  },
  {
    reason: "Un seul bouton à la fois (Supprimer ou Consulter), à côté du nom du fichier : pas une rangée ; sa police est à 14 px.",
    rows: {
      "components/valves/AttachmentsList": [
        "bouton Supprimer · bouton Consulter",
      ],
    },
  },
  {
    reason: "Composant qui n'est plus affiché par aucun écran.",
    rows: {
      "components/ArrearsFilterFields": [
        "champ Arriérés ≥ · champ Arriérés <",
      ],
    },
  },
];
/** Téléchargements dont l'icône seule est permise. */
const ICON_ONLY = { "components/messages/MessageAttachments": "Pièce jointe d'un message : ce peut être une photo, pas toujours un PDF." };

const screens = () => Object.fromEntries((readdirSync("src", { recursive: true }) as string[]).filter((path) => path.endsWith(".tsx") && !path.includes(".test."))
  .map((path) => [path.replace(/\\/g, "/").replace(/\.tsx$/, ""), readFileSync(`src/${path}`, "utf8")]));
/** Écrans écrits en texte HTML, hors React : l'aperçu PDF. */
const htmlScreens = () => Object.fromEntries((readdirSync("src", { recursive: true }) as string[]).filter((path) => path.endsWith(".ts") && !path.includes(".test"))
  .map((path) => [path.replace(/\\/g, "/"), readFileSync(`src/${path}`, "utf8")]));
const say = ({ file, line, key }: Finding) => `${file}.tsx:${line} — ${key}`;

/** Rangées hors de la barre et sans exception ; exceptions qui ne correspondent plus à rien. */
function check(sources: Record<string, string>, exceptions = EXCEPTIONS) {
  const found = scan(sources), left = exceptions.flatMap(({ rows }) => Object.entries(rows).flatMap(([file, keys]) => keys.map((key) => `${file}|${key}`)));
  const outside = found.rows.filter((row) => {
    if (row.bar) return false;
    const at = left.indexOf(`${row.file}|${row.key}`);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  return { outside: outside.map(say), unused: left, silentPdf: found.silentPdf.filter(({ file }) => !(file in ICON_ONLY)).map(say), ownFont: found.ownFont.map(say), bars: found.rows.filter((row) => row.bar).length };
}

describe("tous les écrans", () => {
  const all = check(screens());
  it("la lecture du code voit bien les écrans", () => { expect(all.bars).toBeGreaterThan(130); });
  it("chaque rangée de filtres ou de boutons est dans la barre commune, ou dans les exceptions", () => { expect(all.outside).toEqual([]); });
  it("aperçu PDF (écran écrit en texte HTML) : ses boutons sont dans la barre commune", () => {
    const rows = scanHtml(htmlScreens());
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => !row.bar).map(({ file, line, key }) => `${file}:${line} — ${key}`)).toEqual([]);
  });
  it("aucune exception inutile, chacune avec sa raison", () => {
    expect(all.unused).toEqual([]);
    for (const { reason } of EXCEPTIONS) expect(reason.length).toBeGreaterThan(30);
  });
  it("aucun téléchargement en icône seule : « PDF » est écrit", () => { expect(all.silentPdf).toEqual([]); });
  it("téléphone tourné : « PDF » reste écrit", () => {
    const rules = readFileSync("src/styles/barreUneLigne.css", "utf8").split("\n").filter((line) => line.startsWith("html.acadea-lateral") && line.includes(".pdf-export-button {"));
    expect(rules.filter((line) => /font-size: 0|width: 2\.25rem/.test(line))).toEqual([]);
  });
  it("aucune taille de texte propre à un écran dans la barre", () => { expect(all.ownFont).toEqual([]); });
});

describe("preuve : le test devient rouge", () => {
  const screen = (body: string) => check({ "modules/essai/Ecran": `export function Ecran() { return <div className="grid gap-2">${body}</div>; }` }, []);
  const filters = '<select aria-label="Classe" value={classe} /><select aria-label="Section" value={section} />';
  it.each([
    ["rangée de filtres", `<div className="grid grid-cols-2">${filters}</div>`],
    ["filtres empilés au téléphone", `<div className="grid sm:grid-cols-2">${filters}</div>`],
    ["filtres l'un sous l'autre", `<div className="grid">${filters}</div>`],
    ["dates", '<div className="flex"><input type="date" value={du} /><input type="date" value={au} /></div>'],
    ["recherche à côté d'une liste", '<div className="flex"><input placeholder="Rechercher" value={q} /><select value={classe} /></div>'],
    ["deux boutons", '<div className="flex"><button>Annuler</button><button>Enregistrer</button></div>'],
    ["boutons sans disposition écrite", "<p><button>Oui</button><button>Non</button></p>"],
    ["boutons d'une liste", '<div className="flex">{jours.map((jour) => <button key={jour}>{jour}</button>)}</div>'],
    ["bouton oublié à côté de la barre", `<div className="flex"><ButtonBar>${filters}</ButtonBar><button>A</button><button>B</button></div>`],
  ])("%s", (_, body) => { expect(screen(body).outside).toHaveLength(1); });
  it("rangée cachée dans une variable, une condition ou un autre composant", () => {
    expect(check({ "modules/essai/Ecran": 'const Choix = () => <select value={classe} />; export function Ecran() { const pdf = <button>PDF</button>; return ok ? <div className="flex"><Choix />{pdf}</div> : null; }' }, []).outside).toHaveLength(1);
  });
  it("rangée dont la disposition vient d'un autre fichier ou d'un style", () => {
    const two = "<button>Annuler</button><button>Répartir</button>";
    expect(check({ "modules/essai/mots": 'export const BUTTON_ROW = "grid grid-cols-2 gap-2";', "modules/essai/Ecran": `export const Ecran = () => <div className={BUTTON_ROW}>${two}</div>;` }, []).outside).toHaveLength(1);
    expect(screen('<div className="grid gap-1" style={{ gridTemplateColumns: colonnes }}>{jours.map((jour) => <button key={jour}>{jour}</button>)}</div>').outside).toHaveLength(1);
  });
  it("seulement ce que le téléphone montre", () => {
    expect(screen(`<div className="flex">{!phone && <>${filters}</>}<input placeholder="Rechercher" value={q} /></div>`).outside).toEqual([]);
    expect(screen(`<div className="flex">{phone && <>${filters}</>}</div>`).outside).toHaveLength(1);
  });
  it("le cadre autour d'une rangée ne compte pas à sa place", () => {
    const rows = scan({ "modules/essai/Ecran": `export const Ecran = () => <div className="flex"><div className="grid grid-cols-2">${filters}</div></div>;` }).rows;
    expect(rows).toHaveLength(1);
  });
  it("rangée écrite en texte HTML", () => {
    const html = (mark: string) => scanHtml({ "utils/essai.ts": `x.innerHTML = \`<div class="cadre"><div class="actions"${mark}><a href="#">Ouvrir</a><button>Fermer</button></div></div>\`;` }).filter((row) => !row.bar);
    expect(html("")).toHaveLength(1);
    expect(html(" data-button-bar")).toEqual([]);
  });
  it("une rangée de plus dans un écran qui a déjà des exceptions, ou un bouton ajouté à une exception", () => {
    const rule = [{ reason: "essai", rows: { "modules/essai/Ecran": ["bouton A · bouton B"] } }];
    const row = (...names: string[]) => `<div className="flex">${names.map((name) => `<button>${name}</button>`).join("")}</div>`;
    const read = (body: string) => check({ "modules/essai/Ecran": `export const Ecran = () => <main>${body}</main>;` }, rule);
    expect(read(row("A", "B"))).toMatchObject({ outside: [], unused: [] });
    expect(read(row("A", "B") + row("A", "B")).outside).toHaveLength(1);
    expect(read(row("A", "B", "C"))).toMatchObject({ outside: [expect.stringContaining("bouton C")], unused: [expect.any(String)] });
  });
  it.each([
    ['<button aria-label="PDF"><Download /></button>', 1],
    ['<button className="pdf-export-button"><Download /><span className="max-md:sr-only">PDF</span></button>', 1],
    ['<IconButton label="Voir le reçu PDF" icon={FileText} />', 1],
    ['<button className="pdf-export-button"><Download /> PDF</button>', 0],
  ])("PDF en icône seule : %s", (body, count) => { expect(screen(body).silentPdf).toHaveLength(count); });
  it("taille de texte propre à l'écran dans la barre", () => {
    expect(screen('<ButtonBar><button className="max-sm:text-xs">A</button><button style={{ fontSize: 12 }}>B</button><button className="sm:text-xs">C</button></ButtonBar>').ownFont).toHaveLength(2);
  });
  it("reste vert : recherche seule au-dessus, puis la barre", () => {
    expect(screen(`<input placeholder="Rechercher" value={q} /><ButtonBar phoneOnly>${filters}<button>PDF</button></ButtonBar>`).outside).toEqual([]);
    expect(screen(`<div className="sm:flex"><input placeholder="Rechercher" value={q} /><ButtonBar phoneOnly>${filters}</ButtonBar></div>`).outside).toEqual([]);
  });
});

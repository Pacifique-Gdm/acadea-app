// Page d'essai locale (F1, 26/12/2026) : modifier un horaire publié, et le message reçu. Écrans réels, données fictives.
// ?ecran=horaire|message&compte=etudes|prefet|enseignant|parent&etat=libre|prevu|bloque&publie=groupe|brouillon|copie-prevue|copie-utilisee|conflit|vide|ancien-ecole|ancien-section|ancien-groupe|ecole|sections|section-suit-ecole|aucun|chargement&theme=clair|sombre
import { createRoot } from "react-dom/client";
import { AdminDrawer } from "../../src/components/ui/AdminDrawer";
import { MessageDrawerContent } from "../../src/components/messages/MessageDrawerContent";
import { StudySchedulesModule } from "../../src/modules/studies/StudySchedulesModule";
import { withBlocks } from "../../src/modules/studies/blockedHours";
import { timetableSourceFingerprint } from "../../src/modules/studies/scheduleSource";
import { sectionTimetableProblem } from "../../src/modules/studies/sectionTimetable";
import { resolveAllAttendanceSchoolDays } from "../../src/utils/attendance";
import type { ScheduleProblem } from "../../src/modules/studies/studyTypes";
import type { AppUser, School, SchoolYear } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import { startCoupureMots } from "../../src/utils/coupureMots";
startCoupureMots();

const params = new URLSearchParams(location.search), compte = params.get("compte") ?? "etudes", bloque = params.get("etat") === "bloque", prevu = bloque || params.get("etat") === "prevu";
// « publie » : la version 7 est validée, prête à publier ; ce que l'école suit déjà change selon le cas.
const publie = params.get("publie") ?? "", touteEcole = ["ecole", "sections", "ancien-ecole"].includes(publie), seulPrimaire = publie === "ancien-section";
// « samedi=oui » : l’école a cours le samedi. « donnees=changees » : une donnée a changé après « Valider ».
const samedi = params.get("samedi") === "oui", changees = params.get("donnees") === "changees";
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const scope = { schoolId: "s", schoolYearId: "y", createdAt: "n", updatedAt: "n" };
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const school = { id: "s", name: "Complexe Scolaire Essai", educationLevels: ["Primaire", "CTEB", "Secondaire"], timeZone: "Africa/Kinshasa" } as unknown as School;
const year = { id: "y", name: "2026-2027", schoolId: "s", startsAt: "2026-09-07", endsAt: "2027-07-02" } as unknown as SchoolYear;
const user = { id: compte, role: compte === "parent" ? "parent" : compte === "enseignant" ? "teacher" : "study_director", schoolId: "s", name: "Essai", ...(touteEcole ? {} : { sectionIds: seulPrimaire ? ["Primaire"] : ["CTEB", "Secondaire"] }), ...(compte === "prefet" ? { functionName: "Préfet d'études" } : {}) } as unknown as AppUser;

if (params.get("ecran") === "message") {
  const notifications = (window as unknown as { __messages: never[] }).__messages;
  createRoot(document.getElementById("root")!).render(<AdminDrawer title="Messages" closeLabel="Fermer" onClose={() => undefined}><MessageDrawerContent user={user} data={{ users: [] }} school={school} roleLabels={{} as never}
    yearData={{ messages: [], notifications, students: [], parents: [] } as unknown as Parameters<typeof MessageDrawerContent>[0]["yearData"]} notifications={notifications} onOpenSchedule={() => { document.title = "horaire"; }} /></AdminDrawer>);
} else {
  const teachers = [["kab", "Jean KABEYA"], ["mbu", "Alice MBUYI"], ["ntu", "Samuel NTUMBA"], ["ilu", "Marie ILUNGA"]].map(([id, fullName]) => ({ ...scope, id, fullName, userId: `u-${id}`, status: "active" }));
  const classes = [...(seulPrimaire ? [["p5", "5ème Primaire", "Primaire"]] : [["c7", "7ème CTEB", "CTEB"], ["h1", "1ère Humanité", "Secondaire"]])].map(([id, name, section]) => ({ ...scope, id, name, section, active: true, vacation: "morning", ...(samedi ? { saturdayEnabled: true, saturdayVacation: "morning" } : {}) }));
  const subjects = [["math", "Mathématiques"], ["fr", "Français"], ["geo", "Géographie"], ["ang", "Anglais"]].map(([id, name]) => ({ ...scope, id, name, active: true }));
  const hours = [["p1", "07:30", "08:20"], ["p2", "08:20", "09:10"], ["p3", "09:10", "10:00"], ["r", "10:00", "10:20"], ["p4", "10:20", "11:10"], ["p5", "11:10", "12:00"]];
  const periods = hours.map(([id, startTime, endTime], order) => ({ ...scope, id, label: id === "r" ? "Récréation" : `Heure ${order + 1}`, startTime, endTime, order, type: id === "r" ? "break" : "course", vacation: "morning", dayScope: "weekdays", active: true }))
    .concat(samedi ? [["s1", "08:00", "08:50"], ["s2", "08:50", "09:40"]].map(([id, startTime, endTime], order) => ({ ...scope, id, label: `Heure ${order + 1}`, startTime, endTime, order: 20 + order, type: "course", vacation: "morning", dayScope: "saturday", active: true })) : []);
  const courses: [string, string, string, string, number[]][] = [
    ["a1", "kab", "c7", "math", [0, 1, 2, 3, 4]], ["a2", "mbu", "c7", "fr", [0, 1, 2, 3, 4]], ["a3", "ntu", "c7", "geo", [0, 1]], ["a4", "ilu", "c7", "ang", [2, 3, 4]],
    ["b1", "kab", "h1", "math", [0, 1, 2, 3, 4]], ["b2", "mbu", "h1", "fr", [0, 1, 2, 3, 4]], ["b3", "ntu", "h1", "geo", [2, 3]], ["b4", "ilu", "h1", "ang", [0, 1, 4]], ...(seulPrimaire ? [["q1", "kab", "p5", "math", [0, 1, 2]], ["q2", "mbu", "p5", "fr", [0, 3]]] as [string, string, string, string, number[]][] : [])];
  const auSamedi: [string, string, string, string, string][] = samedi ? [["a1", "kab", "c7", "math", "s1"], ["a2", "mbu", "c7", "fr", "s2"], ["b1", "kab", "h1", "math", "s2"], ["b2", "mbu", "h1", "fr", "s1"]] : [];
  const where: Record<string, string> = { a1: "p1", a2: "p2", a3: "p3", a4: "p3", b1: "p2", b2: "p1", b3: "p3", b4: "p4", q1: "p1", q2: "p2" };
  const assignments = courses.map(([id, teacherId, classId, subjectId, days]) => ({ ...scope, id, teacherId, classId, subjectId, weeklyPeriods: days.length + auSamedi.filter((item) => item[0] === id).length, active: true }));
  const entriesOf = (id: string, classId: string, moved = false) => courses.filter((item) => item[2] === classId).flatMap(([assignmentId, teacherId, , subjectId, days]) => days.map((day) => ({ ...scope, id: `${id}-${assignmentId}-${day}`, scheduleId: id, assignmentId, teacherId, classId, subjectId, dayOfWeek: DAYS[day], periodId: moved && assignmentId === "a1" && day === 0 ? "p5" : where[assignmentId], roomId: null, active: true })))
    .concat(auSamedi.filter((item) => item[2] === classId).map(([assignmentId, teacherId, , subjectId, periodId]) => ({ ...scope, id: `${id}-${assignmentId}-6`, scheduleId: id, assignmentId, teacherId, classId, subjectId, dayOfWeek: "saturday", periodId, roomId: null, active: true })));
  const nextChange = { changeId: "ch", scheduleIds: ["v5-c", "v5-s"], version: 5, effectiveFrom: "2027-01-11", startsAt: "2027-01-10T23:00:00.000Z", noticesPending: false };
  const version = (id: string, sectionId: string, number: number, extra = {}) => ({ ...scope, id, version: number, sectionId, sectionGroup: "CTEB+Secondaire", status: "PUBLISHED", activeDraft: false, activePublished: true, persistenceState: "COMPLETE", generationMetadata: { sourceFingerprint: "essai" }, publishedBy: "d", publishedAt: "2026-12-01T08:00:00.000Z", ...extra });
  const planned = { status: "VALID", activePublished: false, changeId: "ch", changeState: "scheduled", effectiveFrom: "2027-01-11", plannedHours: {}, changeNotices: { teachers: 1, parents: 23 }, validatedBy: "d", validatedAt: "2027-01-06T09:00:00.000Z" };
  // « bloque » : le Primaire a prévu de prendre l'heure que ce changement libère (lundi 07 h 30), donc on ne peut plus l'annuler.
  const primaire = { ...scope, id: "p5", name: "5ème Primaire", section: "Primaire", active: true, vacation: "morning" };
  const pair = (number: number, extra = {}) => [version(`v${number}-c`, "CTEB", number, extra), version(`v${number}-s`, "Secondaire", number, extra)];
  const whole = (number: number, extra = {}) => version(`e${number}`, "", number, { sectionId: undefined, sectionGroup: undefined, ...extra });
  const valide = { status: "VALID", activePublished: false, publishedBy: undefined, publishedAt: undefined, validatedBy: "d", validatedAt: "2027-01-05T09:00:00.000Z" };
  // Horaire préparé (7) publié à une date : l’école suit sa copie numérotée (8) ; l’original reste montré dans l’Historique.
  const prepare = pair(7, { ...valide, createdBy: "d", createdAt: "2026-12-28T08:00:00.000Z" }), copieChange = { ...nextChange, scheduleIds: ["v8-c", "v8-s"], version: 8 };
  const copie = (extra: object) => [["c", "CTEB"], ["s", "Secondaire"]].map(([key, section]) => version(`v8-${key}`, section, 8, { ...planned, replaces: [`v5-${key}`], restoredFrom: [`v7-${key}`], ...extra }));
  const aPublier: Record<string, unknown[]> = { groupe: [...pair(2, { ...valide, status: "DRAFT", validatedBy: undefined, createdBy: "d", createdAt: "2026-08-28T08:00:00.000Z" }), ...pair(3, { publishedAt: "2026-09-01T08:00:00.000Z", activePublished: false }), ...pair(4, { ...valide, status: "DRAFT", changeState: "cancelled", createdBy: "d", createdAt: "2026-11-30T08:00:00.000Z" }), ...pair(5, { publishedAt: "2026-09-07T08:00:00.000Z", hourPlan: { blocks: [], free: [] } }), ...pair(7, { ...valide, hourPlan: { blocks: [], free: [] }, createdBy: "d", createdAt: "2027-01-05T08:00:00.000Z" })],
    brouillon: [...pair(5), ...pair(7, { ...valide, status: "DRAFT", activeDraft: true, validatedBy: undefined, createdBy: "d", createdAt: "2027-01-05T08:00:00.000Z" })], aucun: pair(7, valide), vide: [], chargement: [], ecole: [whole(5), whole(7, valide)],
    sections: [...pair(5), version("p6", "Primaire", 6, { sectionGroup: undefined }), whole(7, valide)], "section-suit-ecole": [whole(5), ...pair(7, valide)],
    conflit: [...pair(5), ...pair(7, { ...valide, status: "DRAFT", activeDraft: true, validatedBy: undefined, validatedAt: undefined, createdBy: "d", createdAt: "2027-01-05T08:00:00.000Z" })],
    // Horaires publiés avant ce lot : aucun des nouveaux champs.
    "ancien-ecole": [whole(5)], "ancien-section": [version("p6", "Primaire", 6, { sectionGroup: undefined })], "ancien-groupe": pair(5),
    "copie-prevue": [...pair(5, { publishedAt: "2026-09-07T08:00:00.000Z", nextChange: copieChange }), ...prepare, ...copie({})],
    "copie-utilisee": [...pair(5, { publishedAt: "2026-09-07T08:00:00.000Z", activePublished: false }), ...prepare, ...copie({ status: "PUBLISHED", activePublished: true, changeState: "applied", effectiveFrom: "2027-01-04", publishedAt: "2026-12-29T08:00:00.000Z" })] };
  const data = {
    teachers, classes, sourceClasses: bloque ? [...classes, primaire] : classes, students: [], subjects, rooms: [], assignments, titulars: [], availabilities: [], periods,
    timetables: publie ? aPublier[publie] : [version("v3-c", "CTEB", 3, { activePublished: false, publishedAt: "2026-09-07T08:00:00.000Z" }), version("v3-s", "Secondaire", 3, { activePublished: false, publishedAt: "2026-09-07T08:00:00.000Z" }), version("v4-c", "CTEB", 4, prevu ? { nextChange } : {}), version("v4-s", "Secondaire", 4, prevu ? { nextChange } : {}),
      ...(prevu ? [version("v5-c", "CTEB", 5, { ...planned, replaces: ["v4-c"] }), version("v5-s", "Secondaire", 5, { ...planned, replaces: ["v4-s"] })] : []),
      ...(bloque ? [version("w1", "Primaire", 1, { sectionGroup: undefined }), version("w2", "Primaire", 2, { ...planned, sectionGroup: undefined, changeId: "autre", replaces: ["w1"] })] : [])],
    timetableEntries: publie ? [3, 5, 7, 8].flatMap((number) => [...entriesOf(`v${number}-c`, "c7", number >= 7), ...entriesOf(`v${number}-s`, "h1").map((item) => publie === "conflit" && number === 7 && item.id === "v7-s-b1-0" ? { ...item, periodId: "p5" } : item), ...entriesOf(`e${number}`, "c7"), ...entriesOf(`e${number}`, "h1")]).concat(entriesOf("p6", "p5")) : [...entriesOf("v3-c", "c7", true), ...entriesOf("v3-s", "h1"), ...entriesOf("v4-c", "c7"), ...entriesOf("v4-s", "h1"), ...(prevu ? [...entriesOf("v5-c", "c7", true), ...entriesOf("v5-s", "h1")] : []),
      ...(bloque ? [["w1", 1], ["w2", 0]].map(([id, day]) => ({ ...scope, id: `${id}-1`, scheduleId: id, assignmentId: "z", teacherId: "kab", classId: "p5", subjectId: "math", dayOfWeek: DAYS[Number(day)], periodId: day ? "p5" : "p1", roomId: null, active: true })) : [])],
    attendanceSettings: undefined, sectionScope: touteEcole ? [] : seulPrimaire ? ["Primaire"] : ["CTEB", "Secondaire"], error: "", studentsReady: true, generationReady: true, schedulesReady: publie !== "chargement", workflowReady: true, titularsReady: true, retry: () => undefined,
  } as unknown as Parameters<typeof StudySchedulesModule>[0]["data"];
  // « Valider » écrit l'empreinte des données de l'écran ; sans changement depuis, elle est la même.
  const base = { ...withBlocks({ schoolId: "s", schoolYearId: "y", teachers, subjects, classes, assignments, availabilities: [], periods, rooms: [], days: resolveAllAttendanceSchoolDays(undefined), maxSameAssignmentPeriodsPerDay: 2 } as unknown as ScheduleProblem, []) };
  const sections = touteEcole ? [] : seulPrimaire ? ["Primaire" as const] : ["CTEB" as const, "Secondaire" as const];
  const empreinte = timetableSourceFingerprint(sections.length ? sectionTimetableProblem({ problem: base, section: sections, timetables: data.timetables, entries: data.timetableEntries, classes: base.classes ?? [] }).problem : base);
  if (!changees) data.timetables = data.timetables.map((item) => item.version === 7 && ["VALID", "DRAFT"].includes(item.status) ? { ...item, generationMetadata: { ...item.generationMetadata, sourceFingerprint: empreinte }, ...(item.status === "VALID" ? { validationFingerprint: empreinte } : {}) } : item);
  createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb] px-3 py-5 sm:px-6"><StudySchedulesModule user={user} school={school} year={year} data={data} /></main>);
}

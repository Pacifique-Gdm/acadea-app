import { GradingApiError, studentMatchesAssignment } from "./teacherGrading.js";
import { createClassSectionResolver } from "../../src/utils/classSection.js";
import { calculateConsolidatedReport, GRADE_SLOTS } from "./consolidatedGrading.js";
import { operationalBaseClassId } from "../../src/utils/studentYearTransition.js";
import { canonicalOperationalClasses, openClassCount } from "../../src/utils/operationalClasses.js";
import { authoritySections, comparableSection, teacherSections } from "./studySectionScope.js";
import { getSchoolSections } from "./sectionAuthority.js";
import { absenceCountedOn, NOT_CONNECTED } from "./attendanceConnection.js";
import { loadPresenceContext } from "./presenceDay.js";
import { studentStates } from "./studentPresence.js";
import { NO_SECTION } from "../../src/utils/sectionRoles.js";

// Lot P1 (Préfet d'études) : tableau de pilotage de SES sections.
// Le serveur lit les présences, les cotes et les indisponibilités, puis renvoie SEULEMENT des nombres
// et des pourcentages (aucun nom d'élève, aucun montant). Aucune règle de sécurité ne change.
export const PREFECT_FUNCTION = "prefect_of_studies";
export const DIFFICULTY_THRESHOLD = 50;
const SLOT_LABELS = {
  period_1: "1ère Période", period_2: "2ème Période", semester_1_exam: "Examen 1er Semestre",
  period_3: "3ème Période", period_4: "4ème Période", semester_2_exam: "Examen 2ème Semestre",
};
const fail = (status, message) => { throw new GradingApiError(status, status === 403 ? "permission-denied" : "invalid-argument", message); };
const serialize = (snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
const text = (value, label) => {
  if (typeof value !== "string" || !value.trim()) fail(400, `${label} invalide.`);
  return value.trim();
};
const chunks = (values) => Array.from({ length: Math.ceil(values.length / 30) }, (_, index) => values.slice(index * 30, index * 30 + 30));

/**
 * Règle unique des sections (oui de Pacifique, 14/12/2026), commune à tout l'Accueil du Préfet :
 *  - sections couvrant toutes celles de l'école = toute l'école, y compris les élèves, classes et enseignants SANS section ;
 *  - sinon ses sections seulement (un élève sans section n'est pas compté) ;
 *  - Préfet sans section = rien.
 * Réutilise `authoritySections` (même calcul que les autres rôles à sections).
 */
export function prefectScope(profile, school) {
  const sections = authoritySections(profile, school ?? {});
  if (sections.includes(NO_SECTION)) return { wholeSchool: false, sections: [] };
  if (!sections.length) return { wholeSchool: true, sections: getSchoolSections(school ?? {}) };
  return { wholeSchool: false, sections };
}

/** Vrai si une section (élève, classe, enseignant) est dans le périmètre du Préfet. */
export function sectionInScope({ sections, wholeSchool = false }, section) {
  if (wholeSchool) return true;
  return typeof section === "string" && section !== "" && sections.includes(comparableSection(section));
}

/** Rien à lire : Préfet limité sans aucune section. */
export const emptyPrefectScope = ({ sections, wholeSchool }) => !wholeSchool && !sections.length;

/** Élèves de l'année dans le périmètre : toute l'école sans filtre, sinon par sections (paquets de 30). */
export async function prefectScopedStudents(scoped, scope) {
  const list = scope.wholeSchool ? [await scoped("students").get()]
    : await Promise.all(chunks(scope.sections).map((part) => scoped("students").where("section", "in", part).get()));
  return list.flatMap(serialize).filter((student) => sectionInScope(scope, student.section));
}

/** Compte autorisé : Direction des études, fonction « Préfet d'études », actif, de cette école. */
export async function requirePrefect(db, caller, schoolId, schoolYearId) {
  if (caller?.role !== "study_director" || caller.schoolId !== schoolId) fail(403, "Réservé au Préfet d'études.");
  const [user, school, year] = await Promise.all([
    db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${schoolId}`).get(), db.doc(`schoolYears/${schoolYearId}`).get(),
  ]);
  const profile = user.data();
  if (!user.exists || profile?.role !== "study_director" || profile?.schoolId !== schoolId || profile?.active === false || profile?.status === "inactive"
    || profile?.studyFunction !== PREFECT_FUNCTION) fail(403, "Réservé au Préfet d'études.");
  if (!school.exists || ["suspended", "inactive", "deleting"].includes(school.data()?.status) || !year.exists || year.data()?.schoolId !== schoolId) {
    fail(403, "École ou année scolaire invalide.");
  }
  return { profile, school: school.data(), ...prefectScope(profile, school.data()) };
}

// 11/12/2026 : section CERTAINE d'une classe (champ, parente, nom sans ambiguïté) ; inconnue = jamais dans des sections limitées.
const sectionOfClassIn = (classes) => createClassSectionResolver({ classes });

/** Calcul pur (testable) : effectifs, présence du jour, élèves en difficulté, absences approuvées. */
export function computePrefectDashboard({ connection = NOT_CONNECTED, states = new Map(), sections, wholeSchool = false, today, students, attendance, classes, subjects, assignments, configs, entries, teachers, requests, teacherUsers = [] }) {
  const allowed = new Set(sections), scope = { sections, wholeSchool };
  const scopedStudents = students.filter((student) => sectionInScope(scope, student.section) && (student.status ?? "ACTIVE") === "ACTIVE" && !student.deletedAt);
  const studentIds = new Set(scopedStudents.map((student) => student.id));
  // 14/12/2026 : « classes » = toutes les classes OUVERTES de son périmètre, même calcul que l'Accueil de l'école.
  const { schoolId, schoolYearId } = classes[0] ?? scopedStudents[0] ?? {};
  const openClasses = openClassCount(canonicalOperationalClasses(classes, scopedStudents.map((student) => ({ ...student, className: String(student.className ?? "") })),
    schoolId, schoolYearId, wholeSchool ? undefined : sections.map(comparableSection)), scopedStudents);

  const todayRecords = new Map();
  for (const record of attendance) if (record.attendanceDate === today && studentIds.has(record.studentId)) todayRecords.set(record.studentId, record.status);
  // Règles définitives (25/12/2026), comme l'écran Présence : une absence compte à l'heure du verdict, quand tout est arrivé ;
  // une pause l'efface. « Pas encore arrivé », « En attente » et « À vérifier » ne comptent ni présents ni absents.
  for (const student of scopedStudents) {
    const state = states.get(student.id)?.state, status = todayRecords.get(student.id);
    if (!status && state === "absent") todayRecords.set(student.id, "absent");
    if (state === "paused" && ["absent", "excused"].includes(status)) todayRecords.delete(student.id);
  }
  // 29/12/2026 (Pacifique) : une absence justifiée est comptée à part, hors du taux ; ni présence, ni absence.
  let justified = 0;
  for (const student of scopedStudents) {
    const status = todayRecords.get(student.id);
    if (status !== "excused" && !(states.get(student.id)?.state === "justified" && (!status || status === "absent"))) continue;
    todayRecords.delete(student.id);
    justified += 1;
  }
  const recorded = todayRecords.size;
  const present = [...todayRecords.values()].filter((status) => status === "present" || status === "late").length;
  // 24/12/2026 (Pacifique) : école sans terminal connecté = aucune absence comptée, ni taux qui en dépend.
  const counted = absenceCountedOn(connection, today);
  const presence = { recorded, present, absent: counted ? recorded - present : 0, rate: counted && recorded ? Math.round(present / recorded * 100) : null, ...(counted && justified ? { justified } : {}) };

  const sectionOfClass = sectionOfClassIn(classes);
  const scopedClasses = classes.filter((item) => sectionInScope(scope, sectionOfClass(item)));
  const reports = [];
  for (const schoolClass of scopedClasses) {
    if (!students.some((student) => studentIds.has(student.id) && studentMatchesAssignment(student, { classId: schoolClass.id, schoolId: schoolClass.schoolId, schoolYearId: schoolClass.schoolYearId }, schoolClass, classes.find((item) => item.id === operationalBaseClassId(schoolClass))))) continue;
    try {
      reports.push(calculateConsolidatedReport({ classId: schoolClass.id, students: scopedStudents, classes, subjects, assignments, configs, entries }));
    } catch {
      // Une classe incomplète ne bloque pas le tableau.
    }
  }
  let slot = null;
  for (const candidate of [...GRADE_SLOTS].reverse()) {
    if (reports.some((report) => report.students.some((row) => row.evaluations[candidate]?.complete))) { slot = candidate; break; }
  }
  const evaluated = new Set(), struggling = new Set();
  if (slot) for (const report of reports) for (const row of report.students) {
    const evaluation = row.evaluations[slot];
    if (!evaluation?.complete) continue;
    evaluated.add(row.student.id);
    if (evaluation.percentage < DIFFICULTY_THRESHOLD) struggling.add(row.student.id);
  }

  // Section d'un enseignant : celle de son COMPTE `users` (là où l'application l'enregistre), sinon sa fiche.
  const userById = new Map(teacherUsers.map((item) => [item.id, item]));
  const sectionTeacherIds = new Set(teachers.filter((teacher) => {
    if (wholeSchool || teacherSections(teacher, userById.get(teacher.userId)).some((section) => sectionInScope(scope, section))) return true;
    return assignments.some((assignment) => assignment.teacherId === teacher.id && scopedClasses.some((item) => item.id === assignment.classId));
  }).map((teacher) => teacher.id));
  const teacherName = new Map(teachers.map((teacher) => [teacher.id, String(teacher.fullName ?? `${teacher.lastName ?? ""} ${teacher.firstName ?? ""}`).trim()]));
  const absences = requests.filter((request) => request.status === "APPROVED" && request.requestedDate === today && sectionTeacherIds.has(request.teacherId))
    .map((request) => ({ teacherName: teacherName.get(request.teacherId) || "Enseignant", requestType: request.requestType === "TIME_RANGE" ? "TIME_RANGE" : "FULL_DAY",
      ...(request.requestType === "TIME_RANGE" ? { startTime: request.startTime ?? "", endTime: request.endTime ?? "" } : {}) }))
    .sort((a, b) => a.teacherName.localeCompare(b.teacherName, "fr"));

  return {
    sections: [...allowed], wholeSchool, today,
    enrollment: { students: scopedStudents.length, classes: openClasses.total, ...(openClasses.empty ? { emptyClasses: openClasses.empty } : {}) },
    presence,
    difficulty: { slot, slotLabel: slot ? SLOT_LABELS[slot] : null, threshold: DIFFICULTY_THRESHOLD, evaluated: evaluated.size, count: struggling.size },
    approvedAbsences: { count: absences.length, items: absences },
  };
}

export async function loadPrefectDashboard({ db, caller, body }) {
  const schoolId = text(body.schoolId, "École"), schoolYearId = text(body.schoolYearId, "Année scolaire");
  const today = text(body.today, "Date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) fail(400, "Date invalide.");
  const scope = await requirePrefect(db, caller, schoolId, schoolYearId);
  const { sections, wholeSchool } = scope;
  if (emptyPrefectScope(scope)) return computePrefectDashboard({ sections, today, students: [], attendance: [], classes: [], subjects: [], assignments: [], configs: [], entries: [], teachers: [], requests: [] });
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const [context, passages, students, attendance, classes, subjects, assignments, teachers, requests, teacherUsers] = await Promise.all([
    loadPresenceContext({ db, schoolId, school: scope.school, yearId: schoolYearId }),
    db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", today).get().then(serialize),
    prefectScopedStudents(scoped, scope),
    scoped("attendance").where("attendanceDate", "==", today).get().then(serialize),
    scoped("classes").get().then(serialize),
    scoped("subjects").get().then(serialize),
    scoped("pedagogicalAssignments").where("active", "==", true).get().then(serialize),
    scoped("teachers").get().then(serialize),
    scoped("teacherAvailabilityRequests").where("requestedDate", "==", today).get().then(serialize),
    db.collection("users").where("schoolId", "==", schoolId).where("role", "==", "teacher").get().then(serialize),
  ]);
  const sectionOfClass = sectionOfClassIn(classes);
  const classIds = [...new Set(classes.filter((item) => sectionInScope(scope, sectionOfClass(item))).map((item) => item.id)
    .concat(assignments.filter((item) => classes.some((schoolClass) => schoolClass.id === item.classId && sectionInScope(scope, sectionOfClass(schoolClass)))).map((item) => item.classId)))];
  const byClass = async (name) => (await Promise.all(chunks(classIds).map((part) => scoped(name).where("classId", "in", part).get()))).flatMap(serialize);
  const [configs, entries] = classIds.length ? await Promise.all([byClass("courseGradingConfigs"), byClass("gradeEntries")]) : [[], []];
  const [states] = await studentStates({ db, context, students, days: [{ date: today, passages }] });
  return computePrefectDashboard({ connection: context.connection, states, sections, wholeSchool, today, students, attendance, classes, subjects, assignments, configs, entries, teachers, requests, teacherUsers });
}

import { GradingApiError } from "./teacherGrading.js";
import { calculateConsolidatedReport, GRADE_SLOTS } from "./consolidatedGrading.js";
import { authoritySections, comparableSection, profileSections, teacherInSections, teacherSections } from "./studySectionScope.js";
import { requireActiveSchoolYear } from "./schoolYear.js";
import { createClassSectionResolver, resolveClassSectionWithLookup, sectionInScope } from "../../src/utils/classSection.js";
import { canonicalClassNameFromRecordId } from "../../src/utils/studentYearTransition.js";
import { withoutSubdividedClasses } from "../../src/utils/operationalClasses.js";
import { studentDisplayName, teacherDisplayName } from "../../src/utils/personDisplay.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";

// Lots 10 et 11 : Conseiller pédagogique et Conseiller d'orientation.
// Tout est lu et écrit par le serveur : le navigateur n'a aucun accès direct aux élèves, aux cotes,
// aux fiches de visite ni aux notes de suivi. AUCUN accès à l'argent : aucune donnée de paiement n'est lue ici.
// Règle unique des sections : liste de sections vide = toute l'école (compte sans section, ou qui couvre
// toutes les sections de l'école) ; sinon seulement ses sections.
export const PEDAGOGICAL_ADVISOR = "pedagogical_advisor";
export const ORIENTATION_ADVISOR = "orientation_advisor";
export const ADVISOR_ROLES = [PEDAGOGICAL_ADVISOR, ORIENTATION_ADVISOR];
export const SLOT_LABELS = {
  period_1: "1ère Période", period_2: "2ème Période", semester_1_exam: "Examen 1er Semestre",
  period_3: "3ème Période", period_4: "4ème Période", semester_2_exam: "Examen 2ème Semestre",
};
const MAX_TEXT = 2000;
const fail = (status, message) => { throw new GradingApiError(status, status === 403 ? "permission-denied" : status === 404 ? "not-found" : status === 409 ? "failed-precondition" : "invalid-argument", message); };
const serialize = (snapshot) => (snapshot.docs ?? []).map((item) => ({ id: item.id, ...item.data() }));
const textField = (value) => typeof value === "string" ? value.trim() : "";
const required = (value, label) => {
  if (typeof value !== "string" || !value.trim()) fail(400, `${label} invalide.`);
  return value.trim();
};
const chunks = (values) => Array.from({ length: Math.ceil(values.length / 30) }, (_, index) => values.slice(index * 30, index * 30 + 30));
const inSections = (sections, section) => !sections.length || sections.includes(comparableSection(section));
// 11/12/2026 : le nom de l'enseignant vient de son compte (users.name) ; la fiche `teachers` n'a souvent que userId.
const teacherLabel = (teacher, teacherUser) => teacherDisplayName(teacher, teacherUser);
// 11/12/2026 : section CERTAINE d'une classe (champ `section`, sinon parente, sinon nom sans ambiguïté), jamais
// « Primaire » par défaut. Une classe de section inconnue n'est vue que par un compte de toute l'école.
const classSectionIn = (classes, students = []) => createClassSectionResolver({ classes, students });
const classInSections = (sections, sectionOfClass) => (item) => sectionInScope(sections, sectionOfClass(item));
export const STUDY_DIRECTOR = "study_director";
// 17/12/2026 (lot C) : fonctions de la Direction qui écrivent. Un compte sans fonction est un Directeur des études.
export const DIRECTION_FUNCTION_LABELS = {
  prefect_of_studies: "Préfet d'études", director_of_studies: "Directeur des études",
  primary_director: "Directeur primaire", nursery_director: "Directrice maternelle",
};
export const VISIT_WRITER_FUNCTIONS = ["prefect_of_studies", "director_of_studies", "primary_director", "nursery_director"];
export const NOTE_WRITER_FUNCTIONS = ["prefect_of_studies", "director_of_studies"];
/** Fonction d'un compte de la Direction : vide = Directeur des études ; valeur inconnue = aucune (refus). */
export const directionFunction = (profile) => {
  const value = textField(profile?.studyFunction);
  if (!value) return "director_of_studies";
  return Object.hasOwn(DIRECTION_FUNCTION_LABELS, value) ? value : "";
};
export function requireDirectionWriter(profile, allowed, message) {
  const fn = directionFunction(profile);
  if (!allowed.includes(fn)) fail(403, message);
  return fn;
}
/** Auteur écrit sur une nouvelle fiche ou note : nom, rôle et fonction affichée (« Créé par … »). */
export function authorIdentity(role, profile, allowed, message, advisorLabel) {
  if (role !== STUDY_DIRECTOR) return { authorName: textField(profile?.name) || advisorLabel, authorRole: role, authorFunction: advisorLabel };
  const fn = requireDirectionWriter(profile, allowed, message);
  return { authorName: textField(profile?.name) || DIRECTION_FUNCTION_LABELS[fn], authorRole: STUDY_DIRECTOR, authorFunction: DIRECTION_FUNCTION_LABELS[fn] };
}
const activeProfile = (profile, role, schoolId) => profile?.role === role && profile?.schoolId === schoolId && profile?.active !== false && profile?.status !== "inactive";

/** Lit le compte, l'école et l'année ; refuse tout compte qui n'a pas un des rôles demandés. */
export async function requireSchoolActor(db, caller, schoolId, schoolYearId, roles, deniedMessage = "Accès réservé aux conseillers.") {
  if (!roles.includes(caller?.role) || caller.schoolId !== schoolId) fail(403, deniedMessage);
  const [user, school, year] = await Promise.all([
    db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${schoolId}`).get(), db.doc(`schoolYears/${schoolYearId}`).get(),
  ]);
  const profile = user.data();
  if (!user.exists || !activeProfile(profile, caller.role, schoolId)) fail(403, deniedMessage);
  if (!school.exists || ["suspended", "inactive", "deleting"].includes(school.data()?.status) || !year.exists || year.data()?.schoolId !== schoolId) {
    fail(403, "École ou année scolaire invalide.");
  }
  // Décision de l'utilisateur : un conseiller SANS section n'agit jamais pour toute l'école (il ne voit rien).
  // S'il couvre toutes les sections de l'école, la règle unique s'applique : toute l'école.
  if (ADVISOR_ROLES.includes(caller.role) && !profileSections(profile).length) {
    fail(403, "Aucune section n'est attribuée à votre compte. Demandez à l'administrateur de vous en attribuer une.");
  }
  // Seuls l'administrateur de l'école et les conseillers ne suivent pas forcément des sections :
  // un administrateur agit toujours pour toute l'école.
  const sections = caller.role === "school_admin" || caller.role === "admin" ? [] : authoritySections(profile, school.data());
  return { profile, school: school.data(), sections };
}

/** Calcul pur : enseignants des sections, leurs cours (lecture seule) et les compteurs du Dashboard. */
export function computeAdvisorOverview({ sections, teachers, teacherUsers = [], classes: classRecords, subjects, assignments, students = [] }) {
  // Écoles sans document « classes » : une classe citée par une affectation existe par son identifiant ; son nom vient
  // des élèves (ou de l'identifiant) et sa section de la section enregistrée de ses élèves.
  const known = new Set(classRecords.map((item) => item.id));
  const virtualClasses = [...new Set(assignments.filter((item) => item.active !== false && typeof item.classId === "string" && item.classId && !known.has(item.classId)).map((item) => item.classId))]
    .map((id) => ({ id, name: textField(students.find((student) => student.classId === id || student.subClassId === id)?.className) || canonicalClassNameFromRecordId(id) || "Classe" }));
  const classes = [...classRecords, ...virtualClasses];
  const sectionOfClass = classSectionIn(classes, students);
  // 17/12/2026 : une classe divisée en sous-classes (A, B…) est masquée, sauf si un élève n'a pas de sous-classe ouverte.
  const scopedClasses = new Map(withoutSubdividedClasses(classes, classes, students.filter((student) => !student.deletedAt && (student.status ?? "ACTIVE") === "ACTIVE")).filter((item) => item.active !== false && classInSections(sections, sectionOfClass)(item)).map((item) => [item.id, item]));
  const classSectionById = new Map(classes.map((item) => [item.id, sectionOfClass(item)]));
  const subjectName = new Map(subjects.map((item) => [item.id, textField(item.name)]));
  const userById = new Map(teacherUsers.map((item) => [item.id, item]));
  const activeAssignments = assignments.filter((item) => item.active !== false && scopedClasses.has(item.classId));
  // Conseiller (lecture seule) limité à ses sections : un enseignant sans section n'est montré que s'il a un cours
  // dans une classe de ses sections (sinon il appartiendrait à toutes les sections).
  const coursesInScope = new Set(activeAssignments.map((item) => item.teacherId));
  const rows = teachers.filter((teacher) => teacher.status !== "inactive" && !teacher.deletedAt)
    .filter((teacher) => !sections.length || coursesInScope.has(teacher.id)
      || (teacherSections(teacher, userById.get(teacher.userId)).length > 0
        && teacherInSections({ sections, teacherId: teacher.id, teacher, teacherUser: userById.get(teacher.userId), assignments, classSectionById })))
    .map((teacher) => {
      const courses = activeAssignments.filter((item) => item.teacherId === teacher.id).map((item) => ({
        classId: item.classId, subjectId: item.subjectId,
        subjectName: subjectName.get(item.subjectId) || "Cours",
        className: textField(scopedClasses.get(item.classId)?.name) || "Classe",
        weeklyPeriods: Number.isFinite(item.weeklyPeriods) && item.weeklyPeriods > 0 ? item.weeklyPeriods : 0,
      })).sort((a, b) => a.className.localeCompare(b.className, "fr") || a.subjectName.localeCompare(b.subjectName, "fr"));
      return { id: teacher.id, teacherName: teacherLabel(teacher, userById.get(teacher.userId)), courses, weeklyPeriods: courses.reduce((sum, course) => sum + course.weeklyPeriods, 0) };
    }).sort((a, b) => a.teacherName.localeCompare(b.teacherName, "fr"));
  const classesList = [...scopedClasses.values()].map((item) => ({ id: item.id, name: textField(item.name) || "Classe", section: sectionOfClass(item) ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return {
    sections: [...sections],
    teachers: rows,
    classes: classesList,
    metrics: {
      teachers: rows.length,
      assignments: activeAssignments.length,
      subjects: new Set(activeAssignments.map((item) => item.subjectId)).size,
      workload: rows.reduce((sum, row) => sum + row.weeklyPeriods, 0),
      teachersWithoutAssignment: rows.filter((row) => row.courses.length === 0).length,
    },
  };
}

/** Calcul pur : élèves des sections, SANS aucune donnée d'argent (liste blanche de champs). */
export function computeAdvisorStudents({ sections, students }) {
  return students.filter((student) => !student.deletedAt && inSections(sections, student.section))
    .map((student) => ({
      id: student.id,
      name: studentDisplayName(student),
      matricule: textField(student.matricule),
      className: textField(student.className),
      option: textField(student.option),
      section: comparableSection(student.section) ?? textField(student.section),
      gender: textField(student.gender),
      status: textField(student.status) || "ACTIVE",
    }))
    .sort((a, b) => a.className.localeCompare(b.className, "fr") || a.name.localeCompare(b.name, "fr"));
}

/** Bulletins consolidés des classes des sections (une classe incomplète est ignorée). */
export function advisorReports({ sections, students, classes, subjects, assignments, configs, entries }) {
  const scopedStudents = students.filter((student) => !student.deletedAt && (student.status ?? "ACTIVE") === "ACTIVE" && inSections(sections, student.section));
  const reports = [];
  const sectionOfClass = classSectionIn(classes, students);
  // 17/12/2026 : une classe divisée en sous-classes (A, B…) n'a pas de bulletin à elle, sauf pour les élèves qui n'ont
  // pas de sous-classe ouverte (personne ne disparaît).
  for (const schoolClass of withoutSubdividedClasses(classes, classes, scopedStudents).filter((item) => item.active !== false && classInSections(sections, sectionOfClass)(item))) {
    try {
      const report = calculateConsolidatedReport({ classId: schoolClass.id, students: scopedStudents, classes, subjects, assignments, configs, entries });
      if (report.students.length) reports.push({ schoolClass, report });
    } catch {
      // Une classe incomplète ne bloque pas la lecture des autres.
    }
  }
  return reports;
}

/** Calcul pur : cotes en lecture, par classe et par période (moyenne de la classe, nombre d'élèves évalués). */
export function computeAdvisorGrades(input) {
  const classesOut = advisorReports(input).map(({ schoolClass, report }) => ({
    classId: schoolClass.id,
    className: textField(schoolClass.name) || "Classe",
    section: classSectionIn(input.classes, input.students)(schoolClass) ?? "",
    students: report.students.length,
    slots: GRADE_SLOTS.map((slot) => {
      const complete = report.students.filter((row) => row.evaluations[slot]?.complete);
      return {
        slot, label: SLOT_LABELS[slot], evaluated: complete.length,
        average: complete.length ? Math.round(complete.reduce((sum, row) => sum + row.evaluations[slot].percentage, 0) / complete.length * 10) / 10 : null,
      };
    }).filter((item) => item.evaluated > 0),
  })).sort((a, b) => a.className.localeCompare(b.className, "fr"));
  return { sections: [...input.sections], classes: classesOut };
}

export async function loadGradingSources(db, schoolId, schoolYearId, sections) {
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const [students, classes, subjects, assignments] = await Promise.all([
    scoped("students").get().then(serialize),
    scoped("classes").get().then(serialize),
    scoped("subjects").get().then(serialize),
    scoped("pedagogicalAssignments").where("active", "==", true).get().then(serialize),
  ]);
  const sectionOfClass = classSectionIn(classes, students);
  const classIds = classes.filter((item) => classInSections(sections, sectionOfClass)(item)).map((item) => item.id);
  const byClass = async (name) => (await Promise.all(chunks(classIds).map((part) => scoped(name).where("classId", "in", part).get()))).flatMap(serialize);
  const [configs, entries] = classIds.length ? await Promise.all([byClass("courseGradingConfigs"), byClass("gradeEntries")]) : [[], []];
  return { students, classes, subjects, assignments, configs, entries };
}

export async function loadAdvisorOverview({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  // 17/12/2026 (lot C) : la Direction qui écrit des fiches de visite lit aussi les classes et enseignants de SES sections.
  const { profile, sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, [PEDAGOGICAL_ADVISOR, STUDY_DIRECTOR]);
  if (caller.role === STUDY_DIRECTOR) requireDirectionWriter(profile, VISIT_WRITER_FUNCTIONS, "Votre fonction ne permet pas d'écrire des fiches de visite.");
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const [teachers, teacherUsers, classes, subjects, assignments, students] = await Promise.all([
    scoped("teachers").get().then(serialize),
    db.collection("users").where("schoolId", "==", schoolId).where("role", "==", "teacher").get().then(serialize),
    scoped("classes").get().then(serialize),
    scoped("subjects").get().then(serialize),
    scoped("pedagogicalAssignments").where("active", "==", true).get().then(serialize),
    scoped("students").get().then(serialize),
  ]);
  return computeAdvisorOverview({ sections, teachers, teacherUsers, classes, subjects, assignments, students });
}

export async function listAdvisorStudents({ db, caller, body, roles = [...ADVISOR_ROLES, STUDY_DIRECTOR] }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { profile, sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, roles);
  // 17/12/2026 (lot C) : la Direction ne lit cette liste que pour écrire une note de suivi (Préfet, Directeur des études).
  if (caller.role === STUDY_DIRECTOR) requireDirectionWriter(profile, NOTE_WRITER_FUNCTIONS, "Votre fonction ne permet pas d'écrire des notes de suivi.");
  const students = serialize(await db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get());
  return { sections: [...sections], students: computeAdvisorStudents({ sections, students }) };
}

export async function loadAdvisorGrades({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, [PEDAGOGICAL_ADVISOR]);
  return computeAdvisorGrades({ sections, ...await loadGradingSources(db, schoolId, schoolYearId, sections) });
}

// ---------- Fiches de visite de classe (lot 10) ----------
// Écrites par le Conseiller pédagogique (ses fiches seulement) ; lues par lui, par la Direction des études
// (fiches de ses sections, règle unique) et par l'administrateur de l'école. Collection fermée au navigateur.
// 17/12/2026 (lot C, décision de Pacifique) : beaucoup d'écoles n'ont pas de conseiller. La Direction écrit aussi
// SES fiches, pour SES sections : Préfet d'études, Directeur des études, Directeur primaire, Directrice maternelle.
// Le Conseiller pédagogique voit ses fiches ET celles de la Direction de ses sections.
export const VISIT_READER_ROLES = [PEDAGOGICAL_ADVISOR, "study_director", "school_admin", "admin"];
export const VISIT_WRITER_ROLES = [PEDAGOGICAL_ADVISOR, STUDY_DIRECTOR];
const date = (value, label, optional = false) => {
  const raw = textField(value);
  if (!raw && optional) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) fail(400, `${label} invalide.`);
  return raw;
};
const longText = (value, label) => {
  const raw = textField(value);
  if (raw.length > MAX_TEXT) fail(400, `${label} : ${MAX_TEXT} caractères au plus.`);
  return raw;
};

/** Calcul pur : contrôle et nettoie le contenu d'une fiche envoyée par l'écran. */
export function normalizeVisitInput(input = {}) {
  const visit = {
    classId: required(input.classId, "Classe"),
    teacherId: textField(input.teacherId),
    subjectId: textField(input.subjectId),
    visitDate: date(input.visitDate, "Date de la visite"),
    strengths: longText(input.strengths, "Points forts"),
    improvements: longText(input.improvements, "À améliorer"),
    advice: longText(input.advice, "Conseils"),
    nextVisitDate: date(input.nextVisitDate, "Date de la prochaine visite", true),
  };
  if (!visit.strengths && !visit.improvements && !visit.advice) fail(400, "Écrivez au moins un point fort, un point à améliorer ou un conseil.");
  return visit;
}

/** Calcul pur : fiches visibles par un compte. */
export function visibleVisits({ role, uid, sections, visits }) {
  return visits.filter((visit) => {
    if (role === PEDAGOGICAL_ADVISOR) return visit.authorId === uid || (visit.authorRole === STUDY_DIRECTOR && inSections(sections, visit.section));
    // 15/12/2026 (décision de Pacifique) : l'enseignant voit SEULEMENT ses fiches, et seulement une fois envoyées.
    if (role === "teacher") return Boolean(uid) && visit.teacherUserId === uid && Boolean(visit.sentAt);
    if (role === "study_director") return inSections(sections, visit.section);
    return role === "school_admin" || role === "admin";
  }).sort((a, b) => String(b.visitDate ?? "").localeCompare(String(a.visitDate ?? "")) || String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
}

const visitView = (visit) => ({
  id: visit.id, classId: visit.classId, className: visit.className, section: visit.section,
  teacherId: visit.teacherId ?? "", teacherName: visit.teacherName ?? "", subjectId: visit.subjectId ?? "", subjectName: visit.subjectName ?? "",
  visitDate: visit.visitDate, strengths: visit.strengths ?? "", improvements: visit.improvements ?? "", advice: visit.advice ?? "",
  nextVisitDate: visit.nextVisitDate ?? "", authorId: visit.authorId, authorName: visit.authorName ?? "", createdAt: visit.createdAt, updatedAt: visit.updatedAt,
  // 17/12/2026 : « Créé par [nom, fonction] ». Les anciennes fiches sont toutes du Conseiller pédagogique.
  authorRole: visit.authorRole || PEDAGOGICAL_ADVISOR, authorFunction: textField(visit.authorFunction) || "Conseiller pédagogique",
  // 15/12/2026 : envoi à l'enseignant et sa réponse.
  sentAt: visit.sentAt ?? "", teacherReadAt: visit.teacherReadAt ?? "",
  replyText: visit.replyText ?? "", replySentAt: visit.replySentAt ?? "", replyUpdatedAt: visit.replyUpdatedAt ?? "",
});

export async function listClassVisits({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, VISIT_READER_ROLES, "Fiches de visite non autorisées.");
  // Le Conseiller lit aussi les fiches de la Direction de ses sections : le tri se fait dans visibleVisits.
  const visits = serialize(await db.collection("classVisits").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get());
  return { visits: visibleVisits({ role: caller.role, uid: caller.uid, sections, visits }).map(visitView) };
}

/**
 * 28/12/2026 (chantier F5) : message dans la cloche de l'enseignant quand une fiche lui est envoyée.
 * Un seul par fiche (l'identifiant vient de la fiche). Aucun contenu, classe ni nom d'auteur dans le texte :
 * le détail se lit dans la fiche, que le serveur ne donne qu'à son enseignant.
 */
const visitNoticePath = (visitId) => `notifications/class_visit_sent_${visitId}`;
const visitNotice = ({ visitId, schoolId, schoolYearId, recipientUserId, createdAt }) => ({
  id: `class_visit_sent_${visitId}`, schoolId, schoolYearId, recipientUserId, visitId, type: "class_visit",
  title: "Nouvelle fiche de visite",
  body: "Une fiche de visite vous a été envoyée. Ouvrez-la pour la lire et y répondre.",
  createdAt, read: false,
});

export async function saveClassVisit({ db, caller, body, now = () => new Date().toISOString() }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { profile, sections } = await requireSchoolActor(db, caller, schoolId, schoolYearId, VISIT_WRITER_ROLES, "Seuls le Conseiller pédagogique et la Direction écrivent les fiches de visite.");
  const author = authorIdentity(caller.role, profile, VISIT_WRITER_FUNCTIONS, "Votre fonction ne permet pas d'écrire des fiches de visite.", "Conseiller pédagogique");
  await requireActiveSchoolYear(db, schoolId, schoolYearId).catch((error) => fail(error?.statusCode === 409 ? 409 : 400, error?.message || "Année scolaire invalide."));
  const input = normalizeVisitInput(body.visit);
  const [classSnap, teacherSnap, subjectSnap] = await Promise.all([
    db.doc(`classes/${input.classId}`).get(),
    input.teacherId ? db.doc(`teachers/${input.teacherId}`).get() : Promise.resolve(null),
    input.subjectId ? db.doc(`subjects/${input.subjectId}`).get() : Promise.resolve(null),
  ]);
  const schoolClass = classSnap.exists ? classSnap.data() : undefined;
  if (!schoolClass || schoolClass.schoolId !== schoolId || schoolClass.schoolYearId !== schoolYearId) fail(400, "Classe introuvable dans cette année scolaire.");
  const classSection = await resolveClassSectionWithLookup({ ...schoolClass, id: input.classId }, async (id) => {
    const snapshot = await db.doc(`classes/${id}`).get();
    return snapshot.exists ? { ...snapshot.data(), id } : undefined;
  });
  if (!sectionInScope(sections, classSection)) fail(403, "Cette classe n'est pas dans vos sections.");
  const teacher = teacherSnap?.exists ? teacherSnap.data() : undefined;
  const teacherUserSnap = teacher?.userId ? await db.doc(`users/${teacher.userId}`).get() : null;
  if (input.teacherId && (!teacher || teacher.schoolId !== schoolId || teacher.schoolYearId !== schoolYearId)) fail(400, "Enseignant introuvable dans cette année scolaire.");
  // 15/12/2026 : « Envoyer » = l'enseignant voit la fiche. Il faut un enseignant choisi qui a un compte de CETTE école.
  const send = body.send === true;
  const teacherUser = teacherUserSnap?.exists ? teacherUserSnap.data() : undefined;
  const teacherUserId = teacher?.userId && teacherUser?.role === "teacher" && teacherUser?.schoolId === schoolId ? teacher.userId : "";
  if (send && !input.teacherId) fail(400, "Choisissez l'enseignant avant d'envoyer la fiche.");
  if (send && !teacherUserId) fail(400, "Cet enseignant n'a pas de compte Acadéa : la fiche ne peut pas lui être envoyée.");
  const subject = subjectSnap?.exists ? subjectSnap.data() : undefined;
  if (input.subjectId && (!subject || subject.schoolId !== schoolId || subject.schoolYearId !== schoolYearId)) fail(400, "Cours introuvable dans cette année scolaire.");
  const stamp = now();
  const content = {
    ...input,
    className: textField(schoolClass.name) || "Classe",
    section: classSection ?? "",
    teacherName: teacher ? teacherLabel(teacher, teacherUserSnap?.exists ? teacherUserSnap.data() : undefined) : "",
    subjectName: subject ? textField(subject.name) : "",
    teacherUserId,
    updatedAt: stamp,
  };
  const sending = send ? { sentAt: stamp, sentBy: caller.uid } : {};
  const visitId = textField(body.visitId);
  if (!visitId) {
    const ref = db.collection("classVisits").doc();
    const visit = { ...content, ...sending, schoolId, schoolYearId, authorId: caller.uid, ...author, createdAt: stamp };
    // Fiche et message écrits ensemble : jamais l'un sans l'autre.
    if (send) await db.runTransaction(async (transaction) => {
      transaction.set(ref, visit);
      transaction.set(db.doc(visitNoticePath(ref.id)), visitNotice({ visitId: ref.id, schoolId, schoolYearId, recipientUserId: teacherUserId, createdAt: stamp }));
    });
    else await ref.set(visit);
    return { visit: visitView({ id: ref.id, ...visit }) };
  }
  const ref = db.doc(`classVisits/${visitId}`);
  const saved = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : undefined;
    if (!current || current.schoolId !== schoolId || current.schoolYearId !== schoolYearId) fail(404, "Fiche de visite introuvable.");
    if (current.authorId !== caller.uid) fail(403, "Vous ne pouvez modifier que vos propres fiches.");
    // Une fiche déjà envoyée reste à SON enseignant : sinon un autre enseignant lirait la réponse du premier.
    if (current.sentAt && (current.teacherId ?? "") !== content.teacherId) fail(409, "Cette fiche a déjà été envoyée : l'enseignant ne peut plus être changé.");
    const next = { ...current, ...content, ...(current.sentAt ? {} : sending) };
    transaction.set(ref, next);
    // Seulement au premier envoi : corriger ou renvoyer une fiche déjà envoyée ne prévient pas une deuxième fois.
    if (send && !current.sentAt) transaction.set(db.doc(visitNoticePath(visitId)), visitNotice({ visitId, schoolId, schoolYearId, recipientUserId: teacherUserId, createdAt: stamp }));
    return next;
  });
  return { visit: visitView({ id: visitId, ...saved }) };
}

// ---------- 15/12/2026 : suppression, envoi à l'enseignant et réponse (décisions de Pacifique) ----------
// Suppression : par l'auteur (Conseiller pédagogique) ET par l'administrateur de l'école ; notée dans l'Historique
// (qui, quand, quelle fiche, quel enseignant) SANS le contenu. Année archivée : lecture et PDF seulement.
// 17/12/2026 : la Direction supprime aussi SES fiches (jamais celles d'un autre).
export const VISIT_DELETER_ROLES = [PEDAGOGICAL_ADVISOR, STUDY_DIRECTOR, "school_admin", "admin"];
const SCHOOL_ADMIN_ROLES = ["school_admin", "admin"];
export const dayLabel = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? "")) ? String(value).split("-").reverse().join("/") : "";
const activeYearOrFail = (db, schoolId, schoolYearId) => requireActiveSchoolYear(db, schoolId, schoolYearId)
  .catch((error) => fail(error?.statusCode === 409 ? 409 : 400, error?.message || "Année scolaire invalide."));

/** Calcul pur : ce qui est écrit dans l'Historique quand une fiche est supprimée (jamais le contenu). */
export function visitDeletionAuditDetails(visit) {
  const what = [textField(visit.className) || "Classe", textField(visit.subjectName)].filter(Boolean).join(" · ");
  return [`Fiche de visite : ${what}`, visit.visitDate ? `visite du ${dayLabel(visit.visitDate)}` : "",
    `Enseignant : ${textField(visit.teacherName) || "non précisé"}`, visit.replySentAt ? "avec la réponse de l'enseignant" : ""].filter(Boolean).join(" · ");
}

export async function deleteClassVisit({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  const { profile } = await requireSchoolActor(db, caller, schoolId, schoolYearId, VISIT_DELETER_ROLES, "Seuls l'auteur de la fiche et l'administrateur peuvent la supprimer.");
  await activeYearOrFail(db, schoolId, schoolYearId);
  const visitId = required(body.visitId, "Fiche de visite");
  const ref = db.doc(`classVisits/${visitId}`);
  const auditRef = db.collection("auditLogs").doc();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : undefined;
    if (!current || current.schoolId !== schoolId || current.schoolYearId !== schoolYearId) fail(404, "Fiche de visite introuvable.");
    if (!SCHOOL_ADMIN_ROLES.includes(caller.role) && current.authorId !== caller.uid) fail(403, "Vous ne pouvez supprimer que vos propres fiches.");
    transaction.delete(ref);
    // La fiche n'existe plus : son message dans la cloche s'en va avec elle (il n'ouvrirait plus rien).
    transaction.delete(db.doc(visitNoticePath(visitId)));
    transaction.create(auditRef, { ...buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.CLASS_VISIT_DELETED, actor: { ...caller, name: textField(profile?.name) || undefined },
      schoolId, schoolYearId, resourceType: "classVisit", resourceId: visitId,
      metadata: { className: textField(current.className), subjectName: textField(current.subjectName), visitDate: textField(current.visitDate), teacherName: textField(current.teacherName), authorName: textField(current.authorName), withReply: Boolean(current.replySentAt) } }),
    details: visitDeletionAuditDetails(current) });
  });
  return { deleted: visitId };
}

/** Enseignant : ses fiches envoyées seulement (jamais celles d'un autre, jamais une fiche pas encore envoyée). */
export async function listTeacherVisits({ db, caller, body }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  await requireSchoolActor(db, caller, schoolId, schoolYearId, ["teacher"], "Fiches de visite non autorisées.");
  const visits = serialize(await db.collection("classVisits").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("teacherUserId", "==", caller.uid).get());
  const mine = visibleVisits({ role: "teacher", uid: caller.uid, sections: [], visits }).map(visitView);
  return { visits: mine, unread: mine.filter((visit) => !visit.teacherReadAt).length };
}

async function teacherVisitTransaction(db, caller, body, change) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  await requireSchoolActor(db, caller, schoolId, schoolYearId, ["teacher"], "Fiches de visite non autorisées.");
  const visitId = required(body.visitId, "Fiche de visite");
  const ref = db.doc(`classVisits/${visitId}`);
  const saved = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : undefined;
    // Même réponse pour « n'existe pas » et « pas la vôtre » : rien n'est dévoilé.
    if (!current || current.schoolId !== schoolId || current.schoolYearId !== schoolYearId || current.teacherUserId !== caller.uid || !current.sentAt) fail(404, "Fiche de visite introuvable.");
    const patch = change(current);
    if (!patch) return current;
    const next = { ...current, ...patch };
    transaction.set(ref, next);
    return next;
  });
  return { visit: visitView({ id: visitId, ...saved }) };
}

/** L'enseignant a ouvert la fiche : elle n'est plus comptée « à lire ». */
export function markTeacherVisitRead({ db, caller, body, now = () => new Date().toISOString() }) {
  return teacherVisitTransaction(db, caller, body, (current) => current.teacherReadAt ? null : { teacherReadAt: now() });
}

/** Réponse de l'enseignant ; corrigible après l'envoi, marquée « modifiée le … à … ». */
export async function saveTeacherVisitReply({ db, caller, body, now = () => new Date().toISOString() }) {
  const schoolId = required(body.schoolId, "École"), schoolYearId = required(body.schoolYearId, "Année scolaire");
  await requireSchoolActor(db, caller, schoolId, schoolYearId, ["teacher"], "Fiches de visite non autorisées.");
  await activeYearOrFail(db, schoolId, schoolYearId);
  const text = longText(body.reply, "Réponse");
  if (!text) fail(400, "Écrivez votre réponse.");
  return teacherVisitTransaction(db, caller, body, (current) => {
    const stamp = now();
    return current.replySentAt
      ? { replyText: text, replyUpdatedAt: stamp, teacherReadAt: current.teacherReadAt || stamp }
      : { replyText: text, replySentAt: stamp, replyUpdatedAt: "", teacherReadAt: current.teacherReadAt || stamp };
  });
}

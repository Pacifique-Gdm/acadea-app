import { randomUUID } from "node:crypto";
import { GradingApiError, loadConsolidatedSchoolClass, teacherIdentity } from "./teacherGrading.js";
import { operationalSchoolClasses } from "../../src/utils/operationalClasses.js";
import { createClassSectionResolver, sectionInScope } from "../../src/utils/classSection.js";
import { authoritySections } from "./studySectionScope.js";
import { calculateConsolidatedReport } from "./consolidatedGrading.js";
import { PUBLICATION_SLOTS } from "./gradePublicationCriteria.js";
import { staffFunctionLabel, staffLabels } from "./staffLabels.js";
import { activeTeachers, assignmentCoversClass, classAssignments, knownClassSection, loadClassTitular, resolveClassTitular, singleTeacherSection } from "./classTitular.js";
import { DIRECTION_MARK, TITULAR_MARK, courseProgress, expectedMark, reportFingerprint, validationId, validationState } from "./gradeValidation.js";

// Validation des cotes par le titulaire (point d'entrée existant api/manage-teacher-grading.js,
// préfixe « grades- » : aucun nouveau fichier api/).
//  Enseignant :
//  - grades-validation-classes  : les classes dont il est titulaire.
//  - grades-validation-status   : ses cours encodés ou manquants et l'état de la validation, par période.
//  - grades-validation-report   : la fiche de sa classe.
//  - grades-validation-validate / grades-validation-cancel.
//  Direction des études (Directeur ou Préfet, dans ses sections) :
//  - grades-validation-status   : lecture de l'état (avec les cours si la classe n'a pas de titulaire).
//  - grades-validation-validate / grades-validation-cancel : seulement pour une classe SANS titulaire (choix B).
//  - grades-titular-candidates / grades-titular-set : désigner le titulaire d'une classe qui n'en a pas.
//  - grades-classes-status      : état de plusieurs classes pour une période (écran de publication).

const MAX_STATUS_CLASSES = 120;
const NOT_TITULAR = "Réservé au titulaire de cette classe.";
const HAS_TITULAR = "Cette classe a un titulaire : lui seul valide les cotes.";
export const SLOT_LABELS = {
  period_1: "1ère Période", period_2: "2ème Période", semester_1_exam: "Examen 1er Semestre",
  period_3: "3ème Période", period_4: "4ème Période", semester_2_exam: "Examen 2ème Semestre",
};
const rows = (snapshot) => snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));
const identifier = (value, label) => {
  if (typeof value !== "string" || !value.trim() || value.includes("/") || value.length > 300) throw new GradingApiError(400, "invalid-argument", `${label} invalide.`);
  return value.trim();
};
const slotOf = (body) => {
  if (!PUBLICATION_SLOTS.includes(body.slot)) throw new GradingApiError(400, "invalid-argument", "Période invalide.");
  return body.slot;
};
const denied = (message = "Accès non autorisé.") => new GradingApiError(403, "permission-denied", message);
const courseId = (item) => JSON.stringify([item.classId, item.subjectId]);

/** École et année : les mêmes contrôles pour l'enseignant et la Direction des études. */
async function schoolContext(db, schoolId, schoolYearId, write) {
  const [schoolSnap, yearSnap] = await Promise.all([db.doc(`schools/${schoolId}`).get(), db.doc(`schoolYears/${schoolYearId}`).get()]);
  const school = schoolSnap.data(), year = yearSnap.data();
  if (!schoolSnap.exists || ["suspended", "inactive", "deleting"].includes(school?.status) || !yearSnap.exists || year?.schoolId !== schoolId) {
    throw denied("Compte, école ou année scolaire invalide.");
  }
  if (write && (year.status !== "active" || school.activeSchoolYearId !== schoolYearId)) throw denied("Une année archivée est en consultation uniquement.");
  return school;
}

async function ownClass(db, schoolId, schoolYearId, classId) {
  const snapshot = await db.doc(`classes/${classId}`).get();
  const data = snapshot.exists ? snapshot.data() : undefined;
  if (!data || data.schoolId !== schoolId || data.schoolYearId !== schoolYearId) throw denied("Classe hors établissement.");
  const schoolClass = { ...data, id: classId };
  return { schoolClass, section: await knownClassSection(db, schoolClass) };
}

/** Compte de la Direction des études (Directeur ou Préfet) et ses sections ([] = toute l'école). */
async function director(db, caller, schoolId, school) {
  if (caller?.role !== "study_director" || caller.schoolId !== schoolId) throw denied();
  const snapshot = await db.doc(`users/${caller.uid}`).get();
  const user = snapshot.exists ? snapshot.data() : undefined;
  if (!user || user.role !== "study_director" || user.schoolId !== schoolId || user.active === false || user.status === "inactive") throw denied("Compte, école ou année scolaire invalide.");
  return { user, sections: authoritySections(user, school) };
}

async function directorClass(db, caller, schoolId, schoolYearId, school, classId) {
  const { user, sections } = await director(db, caller, schoolId, school);
  const found = await ownClass(db, schoolId, schoolYearId, classId);
  if (!sectionInScope(sections, found.section)) throw denied("Section hors du périmètre autorisé.");
  return { ...found, user };
}

/** Trace lisible dans l'Historique. */
export const gradeActivity = ({ schoolId, schoolYearId, uid, name, role, action, details, resourceType, resourceId, now }) => ({
  id: `grade_activity_${randomUUID()}`, schoolId, schoolYearId, subjectUserId: uid, actorId: uid, actorName: name, actorRole: role,
  action, details, resourceType, resourceId, createdAt: now, source: "server",
});

async function recordedStates(db, schoolId, schoolYearId, classId, report, titular) {
  const records = await Promise.all(PUBLICATION_SLOTS.map((slot) => db.doc(`gradeValidations/${validationId(schoolId, schoolYearId, classId, slot)}`).get()));
  const states = Object.fromEntries(PUBLICATION_SLOTS.map((slot, index) => {
    const fingerprint = reportFingerprint(report, slot);
    return [slot, { ...validationState(records[index].exists ? records[index].data() : null, fingerprint, expectedMark(titular)), fingerprint }];
  }));
  const authors = await staffLabels(db, schoolId, Object.values(states).map((state) => state.validatedBy).filter(Boolean));
  return Object.fromEntries(Object.entries(states).map(([slot, { validatedBy, ...state }]) => [slot, {
    ...state, ...(validatedBy && authors[validatedBy] ? { validatedByName: authors[validatedBy].name } : {}),
  }]));
}

/** Titulaire et état par période, pour l'écran de publication. `schoolClass` porte son `id`. */
export async function publicationValidations({ db, schoolId, schoolYearId, schoolClass, report }) {
  const titular = await loadClassTitular(db, schoolId, schoolYearId, schoolClass, await knownClassSection(db, schoolClass));
  return { titular: titular ? { name: titular.name } : null, validations: await recordedStates(db, schoolId, schoolYearId, schoolClass.id, report, titular) };
}

/** Ce qui empêche encore de valider la période (vide = possible). Maternelle et Primaire : un seul enseignant, pas de cours à attendre. */
function missingCourseNames(report, slot, section) {
  return singleTeacherSection(section) ? [] : courseProgress(report, slot).filter((course) => !course.encoded).map((course) => course.name);
}
const hasCompleteStudent = (report, slot) => report.students.some((row) => row.evaluations[slot]?.complete);
const missingMessage = (names) => names.length === 1 ? `Il manque 1 cours : ${names[0]}.`
  : `Il manque ${names.length} cours : ${names.slice(0, -1).join(", ")} et ${names.at(-1)}.`;

/** Cours de chaque période, avec le nom de leur enseignant. */
async function periodCourses(db, schoolId, schoolYearId, source, report, section) {
  const teacherOf = new Map(source.assignments.map((item) => [courseId(item), item.teacherId]));
  const teachers = await activeTeachers(db, schoolId, schoolYearId, [...teacherOf.values()]);
  return Object.fromEntries(PUBLICATION_SLOTS.map((slot) => [slot, {
    courses: courseProgress(report, slot).map((course) => ({ name: course.name, encoded: course.encoded, teacherName: teachers.get(teacherOf.get(courseId(course)))?.name ?? "" })),
    canValidate: hasCompleteStudent(report, slot) && !missingCourseNames(report, slot, section).length,
  }]));
}

/** L'enseignant connecté est-il le titulaire de cette classe ? Sinon : refus. */
async function titularAccess(db, caller, schoolId, schoolYearId, classId) {
  if (caller?.role !== "teacher") throw denied(NOT_TITULAR);
  const teacher = await teacherIdentity(db, caller, schoolId, schoolYearId);
  const { schoolClass, section } = await ownClass(db, schoolId, schoolYearId, classId);
  const titular = await loadClassTitular(db, schoolId, schoolYearId, schoolClass, section);
  if (!titular || titular.teacherId !== teacher.id) throw denied(NOT_TITULAR);
  return { schoolClass, section, titular };
}

/** Classes dont l'enseignant est le titulaire : désigné, ou seul enseignant en Maternelle et au Primaire. */
async function titularClasses(db, caller, schoolId, schoolYearId) {
  const teacher = await teacherIdentity(db, caller, schoolId, schoolYearId);
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const [titulars, assignments, allClasses] = await Promise.all([
    scoped("classTitulars").where("teacherId", "==", teacher.id).get().then(rows),
    scoped("pedagogicalAssignments").where("teacherId", "==", teacher.id).get().then(rows),
    scoped("classes").get().then(rows),
  ]);
  const sectionOf = createClassSectionResolver({ classes: allClasses });
  const candidates = operationalSchoolClasses(allClasses, schoolId, schoolYearId).map((schoolClass) => ({ schoolClass, section: sectionOf(schoolClass) }))
    .filter(({ schoolClass, section }) => titulars.some((item) => item.active === true && item.classId === schoolClass.id)
      || (singleTeacherSection(section) && assignments.some((item) => assignmentCoversClass(item, schoolClass))));
  const found = await Promise.all(candidates.map(async ({ schoolClass, section }) => {
    const titular = await loadClassTitular(db, schoolId, schoolYearId, schoolClass, section);
    return titular?.teacherId === teacher.id ? { id: schoolClass.id, name: schoolClass.name, section: section ?? null, designated: titular.designated } : undefined;
  }));
  return { classes: found.filter(Boolean) };
}

/** Enseignants actifs qui ont un cours dans la classe : les seuls proposés comme titulaire. */
async function titularCandidates(db, schoolId, schoolYearId, schoolClass) {
  const assignments = await classAssignments(db, schoolId, schoolYearId, schoolClass);
  const teachers = await activeTeachers(db, schoolId, schoolYearId, assignments.map((item) => item.teacherId));
  return [...teachers].map(([id, teacher]) => ({ id, name: teacher.name, assignmentId: assignments.find((item) => item.teacherId === id).id }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

async function setTitular(db, caller, schoolId, schoolYearId, { schoolClass, user }, teacherId) {
  const candidate = (await titularCandidates(db, schoolId, schoolYearId, schoolClass)).find((item) => item.id === teacherId);
  if (!candidate) throw new GradingApiError(409, "failed-precondition", "Choisissez un enseignant actif qui a un cours dans cette classe.");
  const id = `${schoolId}__${schoolYearId}__${schoolClass.id}`;
  const ref = db.doc(`classTitulars/${id}`), assignmentRef = db.doc(`pedagogicalAssignments/${candidate.assignmentId}`);
  const now = new Date().toISOString();
  await db.runTransaction(async (transaction) => {
    const [current, course] = await Promise.all([transaction.get(ref), transaction.get(assignmentRef)]);
    if (current.exists && current.data()?.active === true) {
      const [active] = (await activeTeachers(db, schoolId, schoolYearId, [current.data().teacherId])).values();
      if (active) throw new GradingApiError(409, "already-modified", `${active.name} est déjà titulaire de cette classe. Rechargez.`);
    }
    if (!course.exists || course.data()?.active !== true || course.data()?.teacherId !== teacherId) throw new GradingApiError(409, "already-modified", "Les affectations ont changé. Rechargez.");
    transaction.set(ref, { id, schoolId, schoolYearId, classId: schoolClass.id, teacherId, assignmentId: candidate.assignmentId, active: true, updatedAt: now, updatedBy: caller.uid });
    // Même repère que l'écran des affectations, sans effacer une autre classe déjà inscrite sur ce cours.
    if (!course.data()?.titularClassId) transaction.update(assignmentRef, { titularClassId: schoolClass.id, updatedAt: now, updatedBy: caller.uid });
    const trace = gradeActivity({ schoolId, schoolYearId, uid: caller.uid, name: user.name ?? staffFunctionLabel(user), role: "study_director", action: "Titulaire désigné",
      details: `Classe : ${schoolClass.name ?? "Classe"} · Titulaire : ${candidate.name}`, resourceType: "classTitular", resourceId: id, now });
    transaction.set(db.doc(`pedagogicalActivityLogs/${trace.id}`), trace);
  });
  return { ok: true, titular: { name: candidate.name } };
}

/**
 * Écran de publication : pour chaque classe, titulaire, validation et dernière publication de la période.
 * Peu de lectures : les cotes ne sont pas relues ; elles sont seulement comptées, cours par cours, pour les
 * classes qui attendent leur validation. La vérification exacte reste faite à l'ouverture et à la publication.
 */
async function classesStatus(db, schoolId, schoolYearId, sections, body) {
  const slot = slotOf(body);
  if (!Array.isArray(body.classIds) || body.classIds.length > MAX_STATUS_CLASSES) throw new GradingApiError(400, "invalid-argument", "Liste de classes invalide.");
  const wanted = new Set(body.classIds.map((id) => identifier(id, "Classe")));
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const [allClasses, titulars, assignments, runs] = await Promise.all([
    scoped("classes").get().then(rows), scoped("classTitulars").get().then(rows),
    scoped("pedagogicalAssignments").where("active", "==", true).get().then(rows), scoped("gradePublicationRuns").get().then(rows),
  ]);
  const sectionOf = createClassSectionResolver({ classes: allClasses });
  const classes = allClasses.filter((item) => wanted.has(item.id) && sectionInScope(sections, sectionOf(item)));
  const coursesOf = new Map(classes.map((item) => [item.id, assignments.filter((assignment) => assignmentCoversClass(assignment, item))]));
  const teachers = await activeTeachers(db, schoolId, schoolYearId, [
    ...titulars.filter((item) => item.active === true && coursesOf.has(item.classId)),
    ...classes.filter((item) => singleTeacherSection(sectionOf(item))).flatMap((item) => coursesOf.get(item.id)),
  ].map((item) => item.teacherId));
  const activeTeacherIds = new Set(teachers.keys());
  const states = await Promise.all(classes.map(async (schoolClass) => {
    const section = sectionOf(schoolClass);
    const titular = resolveClassTitular({ schoolClass, section, titulars, assignments: coursesOf.get(schoolClass.id), activeTeacherIds });
    const snapshot = await db.doc(`gradeValidations/${validationId(schoolId, schoolYearId, schoolClass.id, slot)}`).get();
    const record = snapshot.exists ? snapshot.data() : undefined;
    const validated = record?.status === "validated" && record.validatedAs === expectedMark(titular);
    const [run] = runs.filter((item) => item.classId === schoolClass.id && item.slot === slot && item.status === "published").sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
    return { schoolClass, section, titular, record, validated, run };
  }));
  // Un cours commun à plusieurs classes n'est compté qu'une fois.
  const toCount = new Map(states.filter((state) => !state.validated && !singleTeacherSection(state.section))
    .flatMap((state) => coursesOf.get(state.schoolClass.id)).map((course) => [courseId(course), course]));
  const counts = new Map(await Promise.all([...toCount].map(async ([key, course]) => [key, (await scoped("gradeEntries").where("classId", "==", course.classId)
    .where("subjectId", "==", course.subjectId).where("gradingSlot", "==", slot).where("status", "in", ["graded", "absent"]).count().get()).data().count])));
  const authors = await staffLabels(db, schoolId, states.flatMap((state) => [state.run?.publishedBy, state.validated && !state.titular ? state.record.validatedBy : undefined]).filter(Boolean));
  return { classes: states.map(({ schoolClass, titular, record, validated, run }) => ({
    id: schoolClass.id, titular: titular ? { name: teachers.get(titular.teacherId).name } : null, validated,
    ...(validated ? { validatedAt: record.validatedAt } : {}),
    ...(validated && !titular ? { withoutTitular: true, ...(authors[record.validatedBy] ? { validatedByName: authors[record.validatedBy].name } : {}) } : {}),
    ...(run ? { publication: { publicationId: run.id, publishedAt: run.publishedAt,
      ...(authors[run.publishedBy] ? { publishedByName: authors[run.publishedBy].name, publishedByFunction: authors[run.publishedBy].functionLabel } : {}) } } : {}),
    // Cours où AUCUNE cote n'est encodée : certain, même pour un cours partagé entre plusieurs classes.
    emptySubjectIds: [...new Set(coursesOf.get(schoolClass.id).filter((course) => counts.get(courseId(course)) === 0).map((course) => course.subjectId))],
  })) };
}

export async function executeGradeValidation({ db, caller, body, action, schoolId, schoolYearId }) {
  const write = ["grades-validation-validate", "grades-validation-cancel", "grades-titular-set"].includes(action);
  const school = await schoolContext(db, schoolId, schoolYearId, write);
  if (action === "grades-validation-classes") return titularClasses(db, caller, schoolId, schoolYearId);
  if (action === "grades-classes-status") return classesStatus(db, schoolId, schoolYearId, (await director(db, caller, schoolId, school)).sections, body);

  const classId = identifier(body.classId, "Classe");
  if (action === "grades-titular-candidates") {
    const { schoolClass } = await directorClass(db, caller, schoolId, schoolYearId, school, classId);
    return { candidates: (await titularCandidates(db, schoolId, schoolYearId, schoolClass)).map(({ id, name }) => ({ id, name })) };
  }
  if (action === "grades-titular-set") {
    return setTitular(db, caller, schoolId, schoolYearId, await directorClass(db, caller, schoolId, schoolYearId, school, classId), identifier(body.teacherId, "Enseignant"));
  }
  if (action === "grades-validation-status" && caller?.role === "study_director") {
    const { schoolClass, section } = await directorClass(db, caller, schoolId, schoolYearId, school, classId);
    const source = await loadConsolidatedSchoolClass(db, schoolId, schoolYearId, classId);
    const report = calculateConsolidatedReport(source);
    const state = await publicationValidations({ db, schoolId, schoolYearId, schoolClass, report });
    return state.titular ? state : { ...state, singleTeacher: singleTeacherSection(section), periods: await periodCourses(db, schoolId, schoolYearId, source, report, section) };
  }
  if (!["grades-validation-status", "grades-validation-report", "grades-validation-validate", "grades-validation-cancel"].includes(action)) {
    throw new GradingApiError(400, "invalid-argument", "Action inconnue.");
  }

  // Le reste appartient au titulaire de la classe. Sans titulaire, le Directeur de la section ou le Préfet valide à sa place.
  const direction = caller?.role === "study_director" && ["grades-validation-validate", "grades-validation-cancel"].includes(action)
    ? await directorClass(db, caller, schoolId, schoolYearId, school, classId) : undefined;
  const { schoolClass, section, titular } = direction
    ? { ...direction, titular: await loadClassTitular(db, schoolId, schoolYearId, direction.schoolClass, direction.section) }
    : await titularAccess(db, caller, schoolId, schoolYearId, classId);
  if (direction && titular) throw denied(HAS_TITULAR);
  const authorName = direction ? direction.user.name ?? staffFunctionLabel(direction.user) : titular.name;
  const now = new Date().toISOString();
  const recordId = (slot) => validationId(schoolId, schoolYearId, classId, slot);
  const save = async (slot, label, record, options) => {
    const trace = gradeActivity({ schoolId, schoolYearId, uid: caller.uid, name: authorName, role: direction ? "study_director" : "teacher", action: label,
      details: `${direction && record.status === "validated" ? `Validé sans titulaire, par ${authorName} · ` : ""}Classe : ${schoolClass.name ?? "Classe"} · Période : ${SLOT_LABELS[slot]}`, resourceType: "gradeValidation", resourceId: recordId(slot), now });
    const write = (target) => {
      target.set(db.doc(`gradeValidations/${recordId(slot)}`), { schoolId, schoolYearId, classId, slot, ...record }, options);
      target.set(db.doc(`pedagogicalActivityLogs/${trace.id}`), trace);
    };
    if (!direction) {
      const batch = db.batch();
      write(batch);
      await batch.commit();
      return;
    }
    // Contrôle au moment de l'enregistrement : la fiche du titulaire est lue dans la transaction. Si un titulaire est
    // nommé entre-temps, la transaction recommence et refuse.
    await db.runTransaction(async (transaction) => {
      await transaction.get(db.doc(`classTitulars/${schoolId}__${schoolYearId}__${classId}`));
      if (await loadClassTitular(db, schoolId, schoolYearId, schoolClass, section)) throw denied(HAS_TITULAR);
      write(transaction);
    });
  };
  if (action === "grades-validation-cancel") {
    await save(slotOf(body), "Validation des cotes annulée", { status: "cancelled", cancelledAt: now, cancelledBy: caller.uid }, { merge: true });
    return { ok: true, validated: false };
  }
  const source = await loadConsolidatedSchoolClass(db, schoolId, schoolYearId, classId);
  const report = calculateConsolidatedReport(source);
  if (action === "grades-validation-report") return { report };
  if (action === "grades-validation-status") {
    const [validations, periods] = await Promise.all([recordedStates(db, schoolId, schoolYearId, classId, report, titular), periodCourses(db, schoolId, schoolYearId, source, report, section)]);
    return { titular: { name: titular.name }, singleTeacher: singleTeacherSection(section), validations, periods };
  }
  const slot = slotOf(body);
  const fingerprint = reportFingerprint(report, slot);
  // Le titulaire valide ce qu'il a vu : si les cotes ont changé depuis son affichage, il recharge.
  if (typeof body.expectedFingerprint === "string" && body.expectedFingerprint !== fingerprint) {
    throw new GradingApiError(409, "already-modified", "Les cotes ont changé depuis l'affichage : rechargez avant de valider.");
  }
  const missing = missingCourseNames(report, slot, section);
  if (missing.length) throw new GradingApiError(409, "courses-missing", missingMessage(missing));
  if (!hasCompleteStudent(report, slot)) throw new GradingApiError(409, "failed-precondition", "Aucun élève n'a de résultat complet pour cette période.");
  await save(slot, direction ? "Cotes validées sans titulaire" : "Cotes validées par le titulaire", { status: "validated", fingerprint, validatedAt: now, validatedBy: caller.uid, validatedAs: direction ? DIRECTION_MARK : TITULAR_MARK }, {});
  return { ok: true, validated: true, validatedAt: now };
}

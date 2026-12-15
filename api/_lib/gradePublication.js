import { authoritySectionsFor } from "./studySectionScope.js";
import { resolveClassSectionWithLookup, sectionInScope } from "../../src/utils/classSection.js";
import { createHash } from "node:crypto";
import { GradingApiError, loadConsolidatedSchoolClass } from "./teacherGrading.js";
import { calculateConsolidatedReport } from "./consolidatedGrading.js";
import { PUBLICATION_SLOTS, publicationFeeGroups, qualifiesForPublication, validatedFeePaidMinor, validatePublicationCriteria } from "./gradePublicationCriteria.js";
import { publicationReader, runPublicationTransaction, validatePublicationWrites } from "./publicationTransaction.js";
import { staffFunctionLabel, staffLabels } from "./staffLabels.js";
import { alreadyDoneText } from "../../src/utils/schoolTime.js";
import { SLOT_LABELS, executeGradeValidation, gradeActivity, publicationValidations } from "./gradeValidationActions.js";
import { assertPublicationValidated } from "./gradeValidation.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const required = (value, label) => {
  if (typeof value !== "string" || !value.trim()) throw new GradingApiError(400, "invalid-argument", `${label} invalide.`);
  return value.trim();
};
const serialize = (snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
const scopeId = (schoolId, schoolYearId, studentId, slot) => `published_grade_${digest(JSON.stringify([schoolId, schoolYearId, studentId, slot]))}`;
const publicationId = (schoolId, schoolYearId, classId, slot, requestId) => `grade_publication_${digest(JSON.stringify([schoolId, schoolYearId, classId, slot, requestId]))}`;

async function actorContext(db, caller, schoolId, schoolYearId, role, write = false) {
  if (caller.role !== role || caller.schoolId !== schoolId) throw new GradingApiError(403, "permission-denied", "Accès non autorisé.");
  const [user, school, year] = await Promise.all([
    db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${schoolId}`).get(), db.doc(`schoolYears/${schoolYearId}`).get(),
  ]);
  if (!user.exists || user.data()?.role !== role || user.data()?.schoolId !== schoolId || user.data()?.active === false || user.data()?.status === "inactive"
    || !school.exists || ["suspended", "inactive", "deleting"].includes(school.data()?.status)
    || !year.exists || year.data()?.schoolId !== schoolId) throw new GradingApiError(403, "permission-denied", "Compte, école ou année scolaire invalide.");
  if (write && (year.data()?.status !== "active" || school.data()?.activeSchoolYearId !== schoolYearId)) {
    throw new GradingApiError(403, "permission-denied", "Une année archivée est en consultation uniquement.");
  }
  return { user: user.data(), school: school.data(), year: year.data() };
}

async function classReport(db, schoolId, schoolYearId, classId) {
  const source = await loadConsolidatedSchoolClass(db, schoolId, schoolYearId, classId);
  return calculateConsolidatedReport(source);
}

async function authorizedDirectorClass(db, schoolId, schoolYearId, classId, user) {
  const snapshot = await db.doc(`classes/${classId}`).get();
  if (!snapshot.exists || snapshot.data()?.schoolId !== schoolId || snapshot.data()?.schoolYearId !== schoolYearId) {
    throw new GradingApiError(403, "permission-denied", "Classe hors établissement.");
  }
  // Règle unique des sections : un compte qui couvre toute l'école n'est pas limité.
  const permittedSections = await authoritySectionsFor(db, user, schoolId);
  // 11/12/2026 : section certaine de la classe ; une classe sans section connue n'est publiée que par un compte de toute l'école.
  // Section transmise par les classes ascendantes (niveau → option → sous-classe).
  const section = permittedSections.length ? await resolveClassSectionWithLookup({ ...snapshot.data(), id: classId }, async (id) => { const snap = await db.doc(`classes/${id}`).get(); return snap.exists ? { ...snap.data(), id } : undefined; }) : undefined;
  if (!sectionInScope(permittedSections, section)) {
    throw new GradingApiError(403, "permission-denied", "Section hors du périmètre autorisé.");
  }
  return snapshot;
}

function individualSnapshot(row, courses, slot) {
  return {
    courses: courses.filter((course) => row.statuses[course.key]?.[slot] !== undefined).map((course) => ({
      classId: course.classId, subjectId: course.subjectId, name: course.name,
      score: row.scores[course.key]?.[slot] ?? null,
      maximum: row.maxima[course.key]?.[slot] ?? null,
      status: row.statuses[course.key]?.[slot] ?? "not_graded",
    })),
    percentage: row.evaluations[slot].percentage,
    rank: row.evaluations[slot].rank,
  };
}

async function linkedParentUsers(db, schoolId, schoolYearId, studentId) {
  // Query on the indexed child identifier, then enforce tenant/year on the server.
  // This avoids requiring a new composite index for a protected publication path.
  const parentSnapshot = await db.collection("parents").where("studentIds", "array-contains", studentId).get();
// Lot 26b : la fiche parent est commune à l'école (elle garde l'année de sa création) ; la portée annuelle est prouvée par l'élève.
  const parents = serialize(parentSnapshot).filter((item) => item.schoolId === schoolId && item.status === "active" && Array.isArray(item.studentIds) && item.studentIds.includes(studentId));
  if (!parents.length) return [];
  const parentIds = parents.map((item) => item.id);
  const chunks = Array.from({ length: Math.ceil(parentIds.length / 30) }, (_, index) => parentIds.slice(index * 30, index * 30 + 30));
  const users = (await Promise.all(chunks.map((chunk) => db.collection("users").where("parentId", "in", chunk).get()))).flatMap(serialize);
  return users.filter((item) => item.schoolId === schoolId && item.role === "parent" && item.status !== "inactive" && item.active !== false && parentIds.includes(item.parentId));
}

async function parentProfile(db, caller, schoolId, schoolYearId) {
  const { user } = await actorContext(db, caller, schoolId, schoolYearId, "parent");
  const parentId = required(user.parentId, "Profil Parent");
  const profile = await db.doc(`parents/${parentId}`).get();
// Lot 26b : la fiche parent est commune à l'école (elle garde l'année de sa création) ; la portée annuelle est prouvée par l'élève.
  if (!profile.exists || profile.data()?.schoolId !== schoolId
    || profile.data()?.status !== "active" || !Array.isArray(profile.data()?.studentIds)) {
    throw new GradingApiError(403, "permission-denied", "Profil Parent introuvable pour cette année.");
  }
  return { parentId, studentIds: profile.data().studentIds };
}

async function authorizedChild(db, schoolId, schoolYearId, parentId, studentIds, studentId, listing = false) {
  if (!studentIds.includes(studentId)) throw new GradingApiError(403, "permission-denied", "Élève non lié au Parent.");
  const student = await db.doc(`students/${studentId}`).get();
  // A current parent profile can retain archived child links. They are not
  // current-year results, but must not make the whole current list fail.
  if (listing && student.exists && student.data()?.schoolId === schoolId && student.data()?.schoolYearId !== schoolYearId) return null;
  if (!student.exists || student.data()?.schoolId !== schoolId || student.data()?.schoolYearId !== schoolYearId) {
    throw new GradingApiError(403, "permission-denied", "Élève hors du périmètre autorisé.");
  }
  // The profile's current studentIds is authoritative; a stale direct student.parentId
  // cannot re-grant access after the parent profile has been unlinked.
  return { id: studentId, ...student.data(), parentId };
}

async function readPublishedGrade(db, schoolId, schoolYearId, studentId, slot) {
  const access = await db.doc(`publishedGradeResults/${scopeId(schoolId, schoolYearId, studentId, slot)}`).get();
  if (!access.exists || access.data()?.status !== "published" || access.data()?.studentId !== studentId
    || access.data()?.schoolId !== schoolId || access.data()?.schoolYearId !== schoolYearId || access.data()?.slot !== slot) return null;
  const run = await db.doc(`gradePublicationRuns/${access.data().publicationId}`).get();
  if (!run.exists || run.data()?.status !== "published" || run.data()?.schoolId !== schoolId || run.data()?.schoolYearId !== schoolYearId) return null;
  return access.data();
}

export async function executeGradePublication({ db, caller, body }) {
  const action = required(body.action, "Action");
  const schoolId = required(body.schoolId, "École");
  const schoolYearId = required(body.schoolYearId, "Année scolaire");
  if (action === "grades-parent-list" || action === "grades-parent-read") {
    const { parentId, studentIds } = await parentProfile(db, caller, schoolId, schoolYearId);
    if (action === "grades-parent-read") {
      const studentId = required(body.studentId, "Élève");
      const slot = required(body.slot, "Période");
      if (!PUBLICATION_SLOTS.includes(slot)) throw new GradingApiError(400, "invalid-argument", "Période invalide.");
      await authorizedChild(db, schoolId, schoolYearId, parentId, studentIds, studentId);
      const result = await readPublishedGrade(db, schoolId, schoolYearId, studentId, slot);
      if (!result) throw new GradingApiError(404, "not-found", "Ces cotes ne sont pas publiées pour cet enfant.");
      // Never send recipients, publication criteria or administrative metadata
      // to the parent, even when several parents are linked to the same child.
      return { result: {
        id: result.id, studentId: result.studentId, studentName: result.studentName,
        schoolYearId: result.schoolYearId, className: result.className, yearName: result.yearName,
        slot: result.slot, publishedAt: result.publishedAt, result: result.result,
      } };
    }
    if (studentIds.length > 30) throw new GradingApiError(400, "failed-precondition", "Trop de liens enfants : contactez l’établissement.");
    const children = [];
    for (const studentId of [...new Set(studentIds)]) {
      const student = await authorizedChild(db, schoolId, schoolYearId, parentId, studentIds, studentId, true);
      if (!student) continue;
      const publications = (await Promise.all(PUBLICATION_SLOTS.map((slot) => readPublishedGrade(db, schoolId, schoolYearId, studentId, slot))))
        .filter(Boolean).map(({ slot, publicationId, publishedAt }) => ({ slot, publicationId, publishedAt }));
      if (publications.length) children.push({ studentId, studentName: [student.nom, student.postnom, student.prenom].filter(Boolean).join(" "), className: student.className, publications });
    }
    return { children };
  }

  if (action === "grades-publish") {
    return runPublicationTransaction(db, (transaction) => publishGrades(db, transaction, caller, body, schoolId, schoolYearId));
  }
  // Validation des cotes par le titulaire, désignation du titulaire, état des classes.
  if (action.startsWith("grades-validation-") || action.startsWith("grades-titular-") || action === "grades-classes-status") return executeGradeValidation({ db, caller, body, action, schoolId, schoolYearId });
  const write = action === "grades-withdraw";
  const { user, school, year } = await actorContext(db, caller, schoolId, schoolYearId, "study_director", write);
  if (action === "grades-options") {
    const classId = required(body.classId, "Classe");
    const classSnapshot = await authorizedDirectorClass(db, schoolId, schoolYearId, classId, user);
    const report = await classReport(db, schoolId, schoolYearId, classId);
    const fees = await db.collection("feeTypes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get();
    const currency = year.currency === "USD" || year.currency === "CDF" ? year.currency : school.currency === "CDF" ? "CDF" : "USD";
    // Lot R1 : dernière publication par période, avec son auteur (nom, fonction, date).
    const runs = await classPublications(db, schoolId, schoolYearId, classId);
    const authors = await staffLabels(db, schoolId, runs.map((run) => run.publishedBy));
    const described = (run) => ({ publicationId: run.id, publishedAt: run.publishedAt,
      ...(authors[run.publishedBy] ? { publishedByName: authors[run.publishedBy].name, publishedByFunction: authors[run.publishedBy].functionLabel } : {}) });
    const publications = Object.fromEntries(Object.entries(latestOf(runs)).map(([slot, run]) => [slot, { ...described(run), own: run.publishedBy === caller.uid }]));
    // Toutes les publications, de la plus récente à la plus ancienne : republier n'efface pas la trace.
    const history = runs.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))).map((run) => ({ ...described(run), slot: run.slot, withdrawn: run.status === "withdrawn" }));
    // Titulaire de la classe et sa validation, par période (accord du 15/12/2026).
    const { titular, validations } = await publicationValidations({ db, schoolId, schoolYearId, schoolClass: { ...classSnapshot.data(), id: classId }, report });
    return { currency, feeTypes: publicationFeeGroups(serialize(fees), report.students.map((row) => row.student)).map(({ id, name }) => ({ id, name })), publications, history, titular, validations };
  }
  if (action === "grades-report") {
    const classId = required(body.classId, "Classe");
    await authorizedDirectorClass(db, schoolId, schoolYearId, classId, user);
    return { report: await classReport(db, schoolId, schoolYearId, classId) };
  }
  if (action === "grades-withdraw") {
    const runId = required(body.publicationId, "Publication");
    return db.runTransaction(async (transaction) => {
      const ref = db.doc(`gradePublicationRuns/${runId}`);
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists || snapshot.data()?.schoolId !== schoolId || snapshot.data()?.schoolYearId !== schoolYearId) {
        throw new GradingApiError(404, "not-found", "Publication introuvable.");
      }
      if (snapshot.data().status === "withdrawn") return { ok: true, alreadyWithdrawn: true };
      if (snapshot.data().status !== "published") throw new GradingApiError(409, "failed-precondition", "Publication non retirable.");
      const accessIds = snapshot.data().accessIds ?? [];
      if (!Array.isArray(accessIds) || accessIds.length > 400) throw new GradingApiError(409, "failed-precondition", "Publication trop volumineuse pour un retrait atomique.");
      const accessSnapshots = await Promise.all(accessIds.map((id) => transaction.get(db.doc(`publishedGradeResults/${id}`))));
      transaction.update(ref, { status: "withdrawn", withdrawnAt: new Date().toISOString(), withdrawnBy: caller.uid });
      accessIds.forEach((id, index) => {
        if (accessSnapshots[index].exists && accessSnapshots[index].data()?.publicationId === runId) {
          transaction.update(db.doc(`publishedGradeResults/${id}`), { status: "withdrawn" });
        }
      });
      return { ok: true, withdrawn: true };
    });
  }
  throw new GradingApiError(400, "invalid-argument", "Action inconnue.");
}

async function classPublications(db, schoolId, schoolYearId, classId) {
  return serialize(await db.collection("gradePublicationRuns").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("classId", "==", classId).get())
    .filter((run) => ["published", "withdrawn"].includes(run.status) && typeof run.slot === "string");
}
/** Dernière publication encore en place, par période. */
function latestOf(runs) {
  const latest = {};
  for (const run of runs) if (run.status === "published" && (!latest[run.slot] || String(run.publishedAt) > String(latest[run.slot].publishedAt))) latest[run.slot] = run;
  return latest;
}

async function publishGrades(writer, transaction, caller, body, schoolId, schoolYearId) {
  const db = publicationReader(writer, transaction);
  const { user, school, year } = await actorContext(db, caller, schoolId, schoolYearId, "study_director", true);
  let criteria;
  try { criteria = validatePublicationCriteria(body); } catch (error) { throw new GradingApiError(400, "invalid-argument", error.message); }
  const classId = required(body.classId, "Classe");
  const requestId = required(body.requestId, "Identifiant de demande");
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(requestId)) throw new GradingApiError(400, "invalid-argument", "Identifiant de demande invalide.");
  const runId = publicationId(schoolId, schoolYearId, classId, criteria.slot, requestId);
  const runRef = writer.doc(`gradePublicationRuns/${runId}`);
  const classSnapshot = await authorizedDirectorClass(db, schoolId, schoolYearId, classId, user);
  const prior = await db.doc(`gradePublicationRuns/${runId}`).get();
  // Le Préfet et le Directeur peuvent publier tous les deux : si l'autre l'a déjà fait, le second est prévenu et
  // choisit Arrêter ou Continuer. « Continuer » (republish) vaut pour la publication qu'il a vue, pas pour une plus récente.
  const current = prior.exists ? undefined : latestOf(await classPublications(db, schoolId, schoolYearId, classId))[criteria.slot];
  if (current && current.publishedBy !== caller.uid && !(body.republish === true && body.expectedPublicationId === current.id)) {
    const author = (await staffLabels(db, schoolId, [current.publishedBy]))[current.publishedBy];
    throw new GradingApiError(409, "already-published", alreadyDoneText("publié", { ...author, at: current.publishedAt, timeZone: school.timeZone }));
  }
  const criteriaHash = digest(JSON.stringify([criteria, caller.uid]));
  if (prior.exists) {
    if (prior.data()?.criteriaHash !== criteriaHash) throw new GradingApiError(409, "conflict", "Cette demande a déjà été utilisée avec d’autres critères.");
    if (prior.data()?.status !== "published") throw new GradingApiError(409, "failed-precondition", "Cette publication a été retirée.");
    return { ok: true, publicationId: runId, publishedCount: prior.data()?.publishedCount ?? 0, notificationCount: prior.data()?.notificationCount ?? 0, repeated: true };
  }
  const report = await classReport(db, schoolId, schoolYearId, classId);
  // La classe a un titulaire, et il a validé ces cotes.
  await assertPublicationValidated({ db, schoolId, schoolYearId, schoolClass: { ...classSnapshot.data(), id: classId }, slot: criteria.slot, report });
  if (report.students.length > 150) throw new GradingApiError(409, "failed-precondition", "Classe trop volumineuse pour une publication atomique.");
  let feeTypeIds, currency;
  if (criteria.fee) {
    const fees = await db.collection("feeTypes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get();
    const group = publicationFeeGroups(serialize(fees), report.students.map((row) => row.student)).find((item) => item.id === criteria.fee.feeTypeId);
    if (!group) throw new GradingApiError(400, "invalid-argument", "Frais non applicable à la classe ou à l’option.");
    feeTypeIds = group.feeTypeIds;
    currency = year.currency === "USD" || year.currency === "CDF" ? year.currency : school.currency === "CDF" ? "CDF" : "USD";
  }
  const selected = [];
  for (const row of report.students) {
    let paidMinor = null;
    if (criteria.fee && row.evaluations[criteria.slot].complete) {
      const payments = (await Promise.all(feeTypeIds.map((id) => db.collection("payments").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId)
        .where("studentId", "==", row.student.id).where("feeTypeId", "==", id).get()))).flatMap(serialize);
      try { paidMinor = validatedFeePaidMinor(payments, { schoolId, schoolYearId, studentId: row.student.id, feeTypeId: criteria.fee.feeTypeId, feeTypeIds, currency }); }
      catch (error) { throw new GradingApiError(409, "failed-precondition", error.message); }
    }
    if (!qualifiesForPublication(row.evaluations[criteria.slot], criteria, paidMinor)) continue;
    const recipients = await linkedParentUsers(db, schoolId, schoolYearId, row.student.id);
    if (recipients.length) selected.push({ row, recipients });
  }
  const writeCount = 2 + selected.length + selected.reduce((sum, item) => sum + item.recipients.length, 0);
  if (writeCount > 400) throw new GradingApiError(409, "failed-precondition", "Publication trop volumineuse pour une opération atomique.");
  const now = new Date().toISOString();
  const accessRecords = selected.map(({ row, recipients }) => ({
    id: scopeId(schoolId, schoolYearId, row.student.id, criteria.slot),
    schoolId, schoolYearId, classId, studentId: row.student.id, slot: criteria.slot, publicationId: runId,
    status: "published", publishedAt: now, publishedBy: caller.uid, studentName: [row.student.nom, row.student.postnom, row.student.prenom].filter(Boolean).join(" "),
    className: classSnapshot.data()?.name ?? row.student.className, yearName: year.name,
    result: individualSnapshot(row, report.courses, criteria.slot), recipients: recipients.map((item) => item.id),
  }));
  const notifications = selected.flatMap(({ row, recipients }) => recipients.map((recipient) => ({
    id: `grade_notice_${digest(JSON.stringify([runId, row.student.id, recipient.id]))}`,
    schoolId, schoolYearId, recipientRole: "parent", recipientUserId: recipient.id, parentId: recipient.parentId,
    studentId: row.student.id, type: "grade_publication", module: "grades", event: "grades_published", destination: "/dashboard",
    publicationId: runId, slot: criteria.slot, title: "Publication des cotes",
    body: `Madame, Monsieur,\n\nNous vous informons que les cotes de votre enfant ${[row.student.nom, row.student.postnom, row.student.prenom].filter(Boolean).join(" ")}, inscrit(e) en ${classSnapshot.data()?.name ?? row.student.className}, pour la ${SLOT_LABELS[criteria.slot]}, sont désormais disponibles.\n\nNous vous invitons à les consulter dans votre espace « Cotes de mes enfants » sur Acadéa.\n\nLa Direction des études.`,
    createdAt: now, read: false,
  })));
  const run = {
      id: runId, schoolId, schoolYearId, classId, slot: criteria.slot, status: "published", criteriaHash,
      criteria, publishedAt: now, publishedBy: caller.uid, publishedCount: accessRecords.length,
      notificationCount: notifications.length, accessIds: accessRecords.map((item) => item.id),
      ...(current ? { republishedFrom: current.id } : {}),
  };
  const trace = gradeActivity({ schoolId, schoolYearId, uid: caller.uid, name: user.name ?? staffFunctionLabel(user), role: "study_director",
    action: current ? "Cotes publiées à nouveau" : "Cotes publiées", details: `Classe : ${classSnapshot.data()?.name ?? "Classe"} · Période : ${SLOT_LABELS[criteria.slot]}`,
    resourceType: "gradePublication", resourceId: runId, now });
  validatePublicationWrites([run, trace, ...accessRecords, ...notifications]);
  transaction.create(runRef, run);
  transaction.set(writer.doc(`pedagogicalActivityLogs/${trace.id}`), trace);
  accessRecords.forEach((record) => transaction.set(writer.doc(`publishedGradeResults/${record.id}`), record));
  notifications.forEach((record) => transaction.set(writer.doc(`notifications/${record.id}`), record));
  return { ok: true, publicationId: runId, publishedCount: accessRecords.length, notificationCount: notifications.length, repeated: false };
}

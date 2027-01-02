import { createHash } from "node:crypto";
import { createClassSectionResolver, sectionInScope } from "../../src/utils/classSection.js";
import { GradingApiError } from "./teacherGrading.js";
import { publicationReader, runPublicationTransaction } from "./publicationTransaction.js";
import { canManageSections, resolveSectionAuthority } from "./sectionAuthority.js";
import { validateTimetable, logicalStudyClasses, userSectionIds, resolveAllAttendanceSchoolDays, classesWithSectionSchoolDays, timetableSection, activePublishedTimetables, scheduledTimetables, sectionTimetableProblem, validateSectionTimetable, timetableHourPlan, withBlocks, timetableGroup, groupMembers, scopeSections, sectionScheduleProblem, applyNextHours, awaitsTimetable, periodPublications, periodsForDraft } from "./timetableValidationBundle.js";
import { blocksDocumentPath, storedBlocks } from "./timetableBlocks.js";
import { shortDay } from "./timetableChangeDates.js";

const fail = (status, code, message) => { throw new GradingApiError(status, code, message); };
const id = (value) => typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("/");
export const rows = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })).sort((a, b) => a.id.localeCompare(b.id));
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value;
export const digest = (value) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");

/** Lot R5 : celui qui agit sur la section (règle unique des sections, fonction
 * commune de R4). 17/12/2026 : plus de responsable désigné : le Directeur des études
 * ET le Préfet d'études de la section la règlent tous les deux. */
export function timetableAuthority(actor, uid, school) {
  return resolveSectionAuthority({ ...actor, id: uid, uid }, school);
}

/** Compte, école et année : les mêmes refus pour valider, publier, prévoir ou annuler un changement. */
export function requireStudyScope({ actor, school, year, schoolId }) {
  if (!actor || actor.role !== "study_director" || actor.schoolId !== schoolId || actor.active === false || actor.status === "inactive"
    || !school || ["suspended", "inactive", "deleting"].includes(school.status)) fail(403, "permission-denied", "Compte ou établissement indisponible.");
  if (!year || year.schoolId !== schoolId || year.status !== "active") fail(403, "permission-denied", "L’année scolaire doit être active dans cet établissement.");
}

/** Toutes les sources d'un horaire, lues dans la transaction. */
export async function readTimetableSources(reader, schoolId, schoolYearId) {
  const scoped = (collection) => reader.collection(collection).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get().then(rows);
  const [teachers, users, subjects, sourceClasses, assignments, availabilities, periods, rooms, settings, schedules] = await Promise.all([
    scoped("teachers"), reader.collection("users").where("schoolId", "==", schoolId).where("role", "==", "teacher").get().then(rows),
    scoped("subjects"), scoped("classes"), scoped("pedagogicalAssignments"), scoped("teacherAvailabilities"), scoped("schedulePeriods"),
    scoped("rooms"), scoped("attendanceSettings"), scoped("timetables"),
  ]);
  const classes = [...new Map([...sourceClasses, ...logicalStudyClasses(sourceClasses)].map((item) => [item.id, item])).values()];
  return { teachers, users, subjects, classes, assignments, availabilities, periods, rooms, settings, schedules };
}

/** Droits sur cet horaire : règle unique des sections. */
export function requireTimetableAuthority({ actor, uid, school, section, group, groupSections, assignments, classes }) {
  const sections = userSectionIds(actor);
  // Horaire de section : celui qui agit sur cette section le valide et le publie.
  // Horaire de toute l'école : réservé à un compte qui agit pour toute l'école.
  const authority = timetableAuthority(actor, uid, school);
  if (group && !canManageSections(authority, groupSections)) fail(403, "permission-denied", "L’horaire CTEB + Secondaire se prépare par un compte qui a les deux sections.");
  if (!canManageSections(authority, section ? [section] : [])) fail(403, "permission-denied", section ? "Cet horaire concerne une section hors de votre périmètre." : "Votre périmètre ne couvre pas toutes les sections de cet horaire d’établissement.");
  // Whole-school timetable: a section-limited director may not replace the
  // other sections' active timetable (unchanged check, kept).
  const sectionOfClass = createClassSectionResolver({ classes });
  if (!section && sections.length && assignments.filter((item) => item.active).some((item) => {
    const schoolClass = classes.find((row) => row.id === item.classId);
    return !schoolClass || !sections.includes(sectionOfClass(schoolClass));
  })) fail(403, "permission-denied", "Votre périmètre ne couvre pas toutes les sections de cet horaire d’établissement.");
}

/** Problème de l'horaire en préparation, avant la limite à ses sections. */
export function timetableProblem({ sources, groupSections, blocksSnapshot, schoolId, schoolYearId }) {
  const { teachers, users, subjects, classes, assignments, availabilities, periods, rooms, settings } = sources;
  if (settings.length > 1) fail(409, "failed-precondition", "Plusieurs configurations de jours scolaires existent. Faites corriger cette ambiguïté.");
  const effectiveTeachers = teachers.map((teacher) => {
    const account = users.find((user) => user.id === teacher.userId);
    return { ...teacher, status: teacher.status !== "active" || teacher.userId && (!account || account.status === "inactive" || account.active === false) ? "inactive" : "active" };
  });
  // Heures réservées : lues ici, jamais reçues du navigateur. Sans blocage, le problème est le même qu'avant.
  return withBlocks({ schoolId, schoolYearId, teachers: effectiveTeachers, subjects, classes: classesWithSectionSchoolDays(classes, settings[0]), assignments, availabilities,
    // F3 : la nouvelle heure en attente vaut pour cet horaire ; les autres sections gardent l'heure en vigueur.
    periods: periodsForDraft(periods, classes, groupSections), rooms,
    days: resolveAllAttendanceSchoolDays(settings[0]), maxSameAssignmentPeriodsPerDay: 2 }, storedBlocks(blocksSnapshot, schoolId, schoolYearId));
}

/** F3 : heures que cet horaire met en vigueur ; refus si l'une change aussi l'horaire publié d'une autre section. */
export function newHoursOf({ periods, classes, groupSections, after }) {
  const newHours = periods.filter((item) => awaitsTimetable(item, classes, groupSections));
  for (const period of newHours) if (periodPublications(period, classes, after).length > 1) {
    fail(409, "shared-hour", `La nouvelle heure de « ${period.label} » changerait aussi l’horaire publié d’une autre section. Remettez son ancienne heure dans « Périodes & tranches horaires », ou publiez un même horaire pour toute l’école.`);
  }
  return newHours;
}

/** Lot R5 : horaire publié des autres sections, lu dans la même transaction. `from` : date de départ d'un changement. */
export async function sectionValidationContext({ reader, schoolId, schoolYearId, section, sections = [section], schedules, classes, problem, from }) {
  // F1 : le changement prévu d'une autre section compte aussi.
  const publishedIds = [...activePublishedTimetables(schedules), ...scheduledTimetables(schedules)].map((item) => item.id).sort();
  const [publishedEntries, stateSnapshot] = await Promise.all([
    publishedIds.length ? reader.collection("timetableEntries").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId)
      .where("scheduleId", "in", publishedIds.slice(0, 30)).get().then(rows) : [],
    reader.doc(`timetablePublicationStates/${digest([schoolId, schoolYearId, section])}`).get(),
  ]);
  if (publishedIds.length > 30) fail(409, "ambiguous-publication", "Trop de publications actives existent. Aucune publication n’a été modifiée.");
  const scoped = sectionTimetableProblem({ problem, section: sections, timetables: schedules, entries: publishedEntries.filter((item) => item.active !== false), classes, from });
  return { ...scoped, stateSnapshot };
}

/** Empreinte de « Valider » : les données, les cours, et les horaires des autres sections. Une seule recette pour « Publier », tout de suite ou à une date. */
export const timetableDigest = ({ problem, entries, sectionContext }) => digest(sectionContext ? { problem, entries, foreignEntries: sectionContext.foreignEntries } : { problem, entries });
export const digestEntries = (entries) => entries.filter((item) => item.active !== false).sort((a, b) => a.id.localeCompare(b.id));

/** All source queries, even empty ones, and the per-year publication lock are
 * read in the SAME serializable server transaction. No client source is trusted.
 * Bounded reads fail closed; maxAttempts=1 exposes contention instead of silently
 * validating different data. No change is made to legacy documents not selected.
 */
export async function executeTimetableWorkflow({ db, caller, body }) {
  const { action, schoolId, schoolYearId, scheduleId, expectedUpdatedAt, requestId } = body;
  if (!["timetable-validate", "timetable-publish"].includes(action) || ![schoolId, schoolYearId, scheduleId, requestId].every(id)
      || typeof expectedUpdatedAt !== "string" || expectedUpdatedAt.length > 100) fail(400, "invalid-argument", "Demande d’horaire invalide.");
  if (caller.role !== "study_director" || caller.schoolId !== schoolId) fail(403, "permission-denied", "Périmètre pédagogique non autorisé.");
  const publishing = action === "timetable-publish";
  // 31/12/2026 : des données ont changé après « Valider » : l'écran demande de valider à nouveau, avec exactement les mêmes contrôles.
  const again = action === "timetable-validate" && body.again === true;
  const { sourceFingerprint } = body;
  if (sourceFingerprint !== undefined && !/^v1-[0-9a-f]{16}$/.test(sourceFingerprint ?? "")) fail(400, "invalid-argument", "Demande d’horaire invalide.");
  return runPublicationTransaction(db, async (transaction) => {
    const reader = publicationReader(db, transaction);
    const [actorSnapshot, schoolSnapshot, yearSnapshot, scheduleSnapshot, stateSnapshot, blocksSnapshot] = await Promise.all([
      reader.doc(`users/${caller.uid}`).get(), reader.doc(`schools/${schoolId}`).get(), reader.doc(`schoolYears/${schoolYearId}`).get(),
      reader.doc(`timetables/${scheduleId}`).get(), reader.doc(`timetablePublicationStates/${digest([schoolId, schoolYearId])}`).get(),
      reader.doc(blocksDocumentPath(schoolId, schoolYearId)).get(),
    ]);
    const actor = actorSnapshot.data(), school = schoolSnapshot.data(), year = yearSnapshot.data(), schedule = scheduleSnapshot.data();
    requireStudyScope({ actor, school, year, schoolId });
    if (!schedule || schedule.schoolId !== schoolId || schedule.schoolYearId !== schoolYearId || schedule.persistenceState === "PENDING") fail(409, "failed-precondition", "Horaire absent ou incomplet.");
    // Lot R5 : horaire d'une section (sectionId) ; sans sectionId, horaire de toute l'école comme avant.
    const section = timetableSection(schedule);
    if (schedule.sectionId !== undefined && !section) fail(409, "failed-precondition", "Section de l’horaire invalide.");
    // Lot 4 : document d'un horaire CTEB + Secondaire : les deux documents sont vérifiés et changés ENSEMBLE.
    const group = timetableGroup(schedule);
    if (schedule.sectionGroup !== undefined && !group) fail(409, "failed-precondition", "Groupe de l’horaire invalide.");
    const groupSections = group ? scopeSections(group) : section ? [section] : [];
    const [sources, allEntries] = await Promise.all([readTimetableSources(reader, schoolId, schoolYearId), reader.collection("timetableEntries").where("scheduleId", "==", scheduleId).get().then(rows)]);
    const { classes, assignments, periods, schedules } = sources;
    requireTimetableAuthority({ actor, uid: caller.uid, school, section, group, groupSections, assignments, classes });
    // Groupe : les deux documents de la même version, dans le même état, complets.
    const members = group ? groupMembers(schedules, schedule) : [];
    if (group && (members.length !== groupSections.length || members.some((item) => item.schoolId !== schoolId || item.schoolYearId !== schoolYearId
      || item.persistenceState === "PENDING" || item.status !== schedule.status))) fail(409, "failed-precondition", "L’horaire CTEB + Secondaire est incomplet. Générez un nouveau brouillon.");
    const partnerIds = members.map((item) => item.id).filter((item) => item !== scheduleId);
    const partnerEntries = partnerIds.length ? await reader.collection("timetableEntries").where("scheduleId", "in", partnerIds).get().then(rows) : [];
    const operationField = publishing ? "publicationRequestId" : "validationRequestId";
    const targetStatus = publishing ? "PUBLISHED" : "VALID";
    // A lost response can be retried without changing timestamps or publications.
    if (schedule[operationField] === requestId && schedule[`${operationField}Actor`] === caller.uid && schedule.status === targetStatus) {
      return { ok: true, status: schedule.status, replayed: true };
    }
    if (schedule.status !== (publishing || again ? "VALID" : "DRAFT") || schedule.updatedAt !== expectedUpdatedAt) {
      // Aucun changement écrasé en silence : le refus dit qui a modifié en dernier (« Déjà modifié par … »).
      const modifiedBy = schedule.publishedBy ?? schedule.validatedBy ?? schedule.createdBy;
      throw Object.assign(new GradingApiError(409, "schedule-conflict", "La version a changé. Rechargez les horaires et réessayez."), typeof modifiedBy === "string" && modifiedBy ? { modifiedBy } : {});
    }
    // F1 : un changement prévu se publie ou s'annule par « Modifier », jamais par ces deux boutons.
    if (schedule.changeState) fail(409, "failed-precondition", "Cette version vient d’une modification de l’horaire publié. Utilisez « Modifier » sur l’horaire publié.");
    const memberIds = group ? members.map((item) => item.id) : [scheduleId];
    const entries = digestEntries([...allEntries, ...partnerEntries].filter((item) => memberIds.includes(item.scheduleId)));
    const problem = timetableProblem({ sources, groupSections, blocksSnapshot, schoolId, schoolYearId });
    // Section : ses classes seulement, en respectant l'horaire publié des autres sections.
    const sectionContext = section ? await sectionValidationContext({ reader, schoolId, schoolYearId, section, sections: groupSections, schedules, classes: problem.classes, problem }) : undefined;
    const scopedProblem = sectionContext?.problem ?? problem;
    const report = sectionContext ? validateSectionTimetable(scopedProblem, entries, sectionContext.foreignEntries) : validateTimetable(problem, entries);
    if (!report.valid) {
      const error = new GradingApiError(409, "invalid-timetable", "L’horaire comporte des erreurs. Consultez le rapport et régénérez le brouillon.");
      error.report = report;
      throw error;
    }
    const sourceDigest = timetableDigest({ problem: scopedProblem, entries, sectionContext });
    if (publishing && (!schedule.validationDigest || schedule.validationDigest !== sourceDigest)) fail(409, "stale-timetable", "Les sources ont changé ou cette ancienne validation n’est pas certifiée. Générez et validez un nouveau brouillon.");
    const allActive = activePublishedTimetables(schedules);
    // Une publication active par périmètre : toute l'école, et au plus une par section.
    const previousOf = (scope) => allActive.filter((item) => (timetableSection(item) ?? null) === (scope ?? null));
    const previous = previousOf(section);
    if (previous.length > 1 || groupSections.some((item) => previousOf(item).length > 1)) fail(409, "ambiguous-publication", "Plusieurs publications actives historiques existent. Aucune publication n’a été modifiée.");
    if (publishing && (!Array.isArray(body.expectedPublishedIds) || JSON.stringify([...body.expectedPublishedIds].sort()) !== JSON.stringify(allActive.map((item) => item.id).sort()))) {
      fail(409, "publication-conflict", "La publication active a changé. Rechargez les horaires avant de réessayer.");
    }
    const now = new Date().toISOString();
    // Toute l'école : remplace toutes les publications (comme avant). Section : seulement la sienne.
    // Toutes les lectures avant la première écriture de la transaction.
    const states = !section ? [] : group ? await Promise.all(groupSections.map(async (item) => ({ section: item,
      snapshot: item === section ? sectionContext.stateSnapshot : await reader.doc(`timetablePublicationStates/${digest([schoolId, schoolYearId, item])}`).get() })))
      : [{ section, snapshot: sectionContext.stateSnapshot }];
    // Groupe : publications précédentes de CTEB et de Secondaire remplacées ensemble.
    const replaced = !section ? allActive : group ? groupSections.flatMap(previousOf) : previous;
    // F1 : un seul changement prévu à la fois. Publier tout de suite effacerait celui que les familles ont déjà reçu.
    const planned = publishing ? replaced.find((item) => item.nextChange) : undefined;
    if (planned) fail(409, "change-planned", `Un changement est déjà prévu le ${shortDay(planned.nextChange.effectiveFrom)}. Annulez-le d’abord sur l’écran Horaires, puis publiez.`);
    const after = schedules.map((item) => memberIds.includes(item.id) ? { ...item, status: "PUBLISHED", activePublished: true }
      : replaced.some((old) => old.id === item.id) ? { ...item, activePublished: false } : item);
    // F3 : cet horaire publié met ses nouvelles heures en vigueur. Les horaires publiés avant gardent les leurs, jamais réécrits.
    const newHours = publishing ? newHoursOf({ periods, classes, groupSections, after }) : [];
    for (const period of newHours) transaction.set(db.doc(`schedulePeriods/${period.id}`), { ...applyNextHours(period, schedules), updatedAt: now });
    if (publishing) for (const item of replaced) transaction.update(db.doc(`timetables/${item.id}`), { activePublished: false, updatedAt: now });
    // Groupe : chaque document reçoit ses heures (celles de sa section) ; même empreinte pour les deux.
    const targets = group ? members.map((item) => ({ id: item.id, section: timetableSection(item) })) : [{ id: scheduleId, section }];
    for (const target of targets) {
      const ownEntries = group ? entries.filter((item) => item.scheduleId === target.id) : entries;
      const ownProblem = group ? sectionScheduleProblem(scopedProblem, target.section) : scopedProblem;
      transaction.update(db.doc(`timetables/${target.id}`), {
        status: targetStatus, activeDraft: false, activePublished: publishing, updatedAt: now, workflowVersion: 1, validationDigest: sourceDigest,
        [publishing ? "publishedAt" : "validatedAt"]: now, [publishing ? "publishedBy" : "validatedBy"]: caller.uid,
        // Heures réservées et heures libres figées à la validation ; un ancien horaire déjà validé reste tel quel.
        ...(publishing ? {} : { hourPlan: timetableHourPlan(ownProblem, ownEntries), ...(sourceFingerprint ? { validationFingerprint: sourceFingerprint } : {}) }),
        [operationField]: requestId, [`${operationField}Actor`]: caller.uid,
      });
    }
    if (section) {
      for (const state of states) {
        const own = targets.find((item) => item.section === state.section)?.id ?? scheduleId;
        transaction.set(db.doc(`timetablePublicationStates/${digest([schoolId, schoolYearId, state.section])}`), {
          schoolId, schoolYearId, sectionId: state.section, revision: (state.snapshot.data()?.revision ?? 0) + 1,
          activeScheduleId: publishing ? own : previousOf(state.section)[0]?.id ?? null, updatedAt: now, updatedBy: caller.uid,
        });
      }
    } else transaction.set(db.doc(`timetablePublicationStates/${digest([schoolId, schoolYearId])}`), {
      schoolId, schoolYearId, revision: (stateSnapshot.data()?.revision ?? 0) + 1,
      activeScheduleId: publishing ? scheduleId : previous[0]?.id ?? null, updatedAt: now, updatedBy: caller.uid,
    });
    return { ok: true, status: targetStatus, report, replayed: false };
  });
}

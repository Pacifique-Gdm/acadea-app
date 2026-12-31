// Modifier un horaire déjà publié (F1, réponses de Pacifique du 26/12/2026) : prévoir, annuler, puis mettre en place à la date de départ.
// L'horaire publié reste vrai jusqu'à la veille : la nouvelle version attend, « Validée », avec sa date. Aucun nouvel espace de données.
import { canManageSections } from "./sectionAuthority.js";
import { resolveSchoolTimeZone, wallTimeToInstant } from "./biometricSync.js";
import { schoolToday } from "./leaveRules.js";
import { publicationReader, runPublicationTransaction } from "./publicationTransaction.js";
import { GradingApiError } from "./teacherGrading.js";
import { blocksDocumentPath } from "./timetableBlocks.js";
import { departureError, shortDay } from "./timetableChangeDates.js";
import { sendCancelNotices, sendChangeNotices } from "./timetableChangeNotices.js";
import { digest, digestEntries, newHoursOf, readTimetableSources, requireStudyScope, requireTimetableAuthority, rows, sectionValidationContext, timetableAuthority, timetableDigest, timetableProblem } from "./timetableWorkflow.js";
import { activePublishedTimetables, applyNextHours, applyPlacements, buildSessions, checkChange, classSectionResolver, clashesWithoutChange, groupMembers, operationalClassLabel, readyToPublish, scheduledTimetables, scopeSections, sectionScheduleProblem, sessionEntries, sessionsToPlace, timetableGroup, timetableHourPlan, timetableSection, waitingClashText } from "./timetableValidationBundle.js";

const fail = (status, code, message, extra = {}) => { throw Object.assign(new GradingApiError(status, code, message), extra); };
const id = (value) => typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("/");
const ids = (value, max) => Array.isArray(value) && value.length > 0 && value.length <= max && value.every(id) && new Set(value).size === value.length;
const statePath = (schoolId, schoolYearId, section) => `timetablePublicationStates/${digest(section ? [schoolId, schoolYearId, section] : [schoolId, schoolYearId])}`;
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** Minuit, à l'heure de l'école. */
const startOfDay = (date, timeZone) => { const [year, month, day] = date.split("-").map(Number); return wallTimeToInstant({ year, month, day, hour: 0, minute: 0, second: 0 }, timeZone); };

export const TIMETABLE_CHANGE_ACTIONS = new Set(["timetable-change-publish", "timetable-change-cancel"]);

export async function executeTimetableChange({ db, caller, body, nowMs = Date.now() }) {
  const { action, schoolId, schoolYearId, requestId } = body;
  if (!TIMETABLE_CHANGE_ACTIONS.has(action) || ![schoolId, schoolYearId, requestId].every(id)) fail(400, "invalid-argument", "Demande de changement d’horaire invalide.");
  if (caller.role !== "study_director" || caller.schoolId !== schoolId) fail(403, "permission-denied", "Périmètre pédagogique non autorisé.");
  return action === "timetable-change-publish" ? publishChange({ db, caller, body, nowMs }) : cancelChange({ db, caller, body, nowMs });
}

async function readActors(reader, caller, schoolId, schoolYearId) {
  const [actorSnapshot, schoolSnapshot, yearSnapshot] = await Promise.all([reader.doc(`users/${caller.uid}`).get(), reader.doc(`schools/${schoolId}`).get(), reader.doc(`schoolYears/${schoolYearId}`).get()]);
  const actor = actorSnapshot.data(), school = schoolSnapshot.data(), year = yearSnapshot.data();
  requireStudyScope({ actor, school, year, schoolId });
  return { actor, school, year };
}

/** L'horaire publié que l'on modifie : une section, CTEB + Secondaire ensemble, ou toute l'école. */
function publishedBase(schedules, baseIds) {
  const active = activePublishedTimetables(schedules), base = baseIds.map((item) => active.find((schedule) => schedule.id === item));
  if (base.some((item) => !item)) fail(409, "publication-conflict", "La publication active a changé. Rechargez les horaires avant de réessayer.");
  const section = timetableSection(base[0]), group = timetableGroup(base[0]);
  const members = group ? groupMembers(active, base[0]) : [base[0]];
  if (members.length !== base.length || members.some((item) => !baseIds.includes(item.id)) || group && members.length !== scopeSections(group).length) fail(409, "failed-precondition", "L’horaire CTEB + Secondaire est incomplet. Rechargez les horaires.");
  if (!section && active.length > 1) fail(409, "failed-precondition", "Des sections ont leur propre horaire publié. Modifiez l’horaire de chaque section.");
  return { members, active, section, group, groupSections: group ? scopeSections(group) : section ? [section] : [] };
}

/**
 * L'ancien horaire reste plus longtemps en place (changement annulé, ou reporté à `until`) : refus si une autre section a pris une heure
 * qu'il devait libérer. Rien de plus n'est lu quand aucune autre section n'a de changement prévu.
 */
async function requireNoWaitingClash({ reader, schoolId, schoolYearId, schedules, changeId, classes, periods, until }) {
  const scheduled = scheduledTimetables(schedules);
  if (!scheduled.some((item) => item.changeId !== changeId)) return;
  const scoped = (name) => reader.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const inPlace = [...activePublishedTimetables(schedules), ...scheduled].map((item) => item.id).sort();
  if (inPlace.length > 30) fail(409, "ambiguous-publication", "Trop de publications actives existent. Aucune publication n’a été modifiée.");
  const [entries, allClasses, allPeriods] = await Promise.all([scoped("timetableEntries").where("scheduleId", "in", inPlace).get().then(rows), classes ?? scoped("classes").get().then(rows), periods ?? scoped("schedulePeriods").get().then(rows)]);
  const clash = clashesWithoutChange({ changeId, timetables: schedules, entries: entries.filter((item) => item.active !== false), classes: allClasses, periods: allPeriods, until })[0];
  if (!clash) return;
  const { entry } = clash, own = allClasses.find((item) => item.id === entry.classId);
  const [subject, teacher, room] = await Promise.all([`subjects/${entry.subjectId}`, `teachers/${entry.teacherId}`, clash.kind === "room" && `rooms/${entry.roomId}`].map((path) => path ? reader.doc(path).get().then((item) => item.data()) : undefined));
  fail(409, "other-section-depends", waitingClashText(clash, { subject: subject?.name, className: own && operationalClassLabel(own), teacher: teacher?.fullName, room: room?.name }, Boolean(until)));
}

async function publishChange({ db, caller, body, nowMs }) {
  const { schoolId, schoolYearId, requestId, baseIds, effectiveFrom, placements, expectedPublishedIds, expectedUpdatedAt, sourceFingerprint, restoreIds = [], replaceChangeId } = body;
  if (!ids(baseIds, 2) || !Array.isArray(placements) || !placements.length || placements.length > 1200
    || placements.some((item) => !item || !id(item.sessionId) || !DAYS.includes(item.day) || !ids(item.periodIds, 6))
    || !Array.isArray(expectedPublishedIds) || !expectedUpdatedAt || typeof expectedUpdatedAt !== "object"
    || !/^v1-[0-9a-f]{16}$/.test(sourceFingerprint ?? "") || restoreIds.length && !ids(restoreIds, 2) || replaceChangeId !== undefined && !id(replaceChangeId)) fail(400, "invalid-argument", "Demande de changement d’horaire invalide.");
  const result = await runPublicationTransaction(db, async (transaction) => {
    const reader = publicationReader(db, transaction);
    const [{ actor, school, year }, blocksSnapshot, sources] = await Promise.all([readActors(reader, caller, schoolId, schoolYearId), reader.doc(blocksDocumentPath(schoolId, schoolYearId)).get(), readTimetableSources(reader, schoolId, schoolYearId)]);
    const { classes, assignments, periods, schedules } = sources;
    // Réponse perdue puis redemandée : rien n'est refait.
    const done = schedules.find((item) => item.changeId && item.publicationRequestId === requestId && item.publicationRequestIdActor === caller.uid);
    if (done) return { ok: true, replayed: true, changeId: done.changeId, version: done.version, effectiveFrom: done.effectiveFrom };
    const { members, active, section, group, groupSections } = publishedBase(schedules, baseIds);
    requireTimetableAuthority({ actor, uid: caller.uid, school, section, group, groupSections, assignments, classes });
    if (JSON.stringify([...expectedPublishedIds].sort()) !== JSON.stringify(active.map((item) => item.id).sort())) fail(409, "publication-conflict", "La publication active a changé. Rechargez les horaires avant de réessayer.");
    const modified = members.find((item) => item.updatedAt !== expectedUpdatedAt[item.id]);
    if (modified) fail(409, "schedule-conflict", "La version a changé. Rechargez les horaires et réessayez.", { modifiedBy: modified.nextChange?.scheduledBy ?? modified.publishedBy });
    const previousChange = members[0].nextChange;
    if (previousChange && previousChange.changeId !== replaceChangeId) fail(409, "change-planned", `Un changement est déjà prévu le ${shortDay(previousChange.effectiveFrom)}. Confirmez son remplacement, ou annulez-le.`);
    const timeZone = resolveSchoolTimeZone(school.timeZone), dateError = departureError(effectiveFrom, schoolToday(nowMs, timeZone), year.endsAt);
    if (dateError) fail(409, "invalid-date", dateError);
    if (previousChange && Date.parse(previousChange.startsAt) <= nowMs) fail(409, "publication-conflict", "Le changement prévu commence maintenant. Réessayez dans quelques minutes.");
    if (previousChange) await requireNoWaitingClash({ reader, schoolId, schoolYearId, schedules, changeId: previousChange.changeId, classes, periods, until: effectiveFrom });
    // Version à reprendre : de cette école, de cette année et du même périmètre.
    const restored = restoreIds.map((item) => schedules.find((schedule) => schedule.id === item));
    if (restored.some((item) => !item || !groupSections.includes(timetableSection(item)) && (section || timetableSection(item)))) fail(409, "failed-precondition", "Cette ancienne version ne peut pas être reprise ici.");
    // 31/12/2026 : comme « Publier » tout de suite, un horaire préparé doit d'abord être validé. Un ancien horaire publié se reprend comme avant.
    if (restored.some((item) => !["VALID", "PUBLISHED"].includes(item.status))) fail(409, "not-validated", "Cet horaire n’est pas encore validé. Validez-le avant de le publier.");
    const sourceIds = restoreIds.length ? restoreIds : members.map((item) => item.id);
    // Le changement que l'on remplace ne compte plus dans les contrôles.
    const others = schedules.filter((item) => !previousChange || item.changeId !== previousChange.changeId);
    const problem = timetableProblem({ sources, groupSections, blocksSnapshot, schoolId, schoolYearId });
    // Comme à l'écran : seules les attributions actives d'un enseignant actif donnent des cours.
    const teachers = new Set(problem.teachers.filter((item) => item.status === "active").map((item) => item.id));
    const own = { ...problem, assignments: problem.assignments.filter((item) => item.active && teachers.has(item.teacherId)) };
    const [context, sourceEntries, ...stateSnapshots] = await Promise.all([
      section ? sectionValidationContext({ reader, schoolId, schoolYearId, section, sections: groupSections, schedules: others, classes: own.classes, problem: own, from: effectiveFrom }) : { problem: own, foreignEntries: [] },
      reader.collection("timetableEntries").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("scheduleId", "in", sourceIds).get().then(rows),
      ...(groupSections.length ? groupSections : [null]).map((item) => reader.doc(statePath(schoolId, schoolYearId, item)).get()),
    ]);
    // Horaire préparé : même empreinte que « Publier » tout de suite. Une donnée changée depuis « Valider » arrête tout, sans rien écrire.
    if (restored.some((item) => item.status === "VALID")) {
      const checked = section ? await sectionValidationContext({ reader, schoolId, schoolYearId, section, sections: groupSections, schedules, classes: problem.classes, problem }) : undefined;
      const now = timetableDigest({ problem: checked?.problem ?? problem, entries: digestEntries(sourceEntries), sectionContext: checked });
      if (restored.some((item) => item.validationDigest !== now)) fail(409, "stale-timetable", "Des données ont changé depuis la vérification. Vérifiez et validez à nouveau cet horaire, puis publiez-le.");
    }
    const sessions = applyPlacements(buildSessions(context.problem, sourceEntries.filter((item) => item.active !== false)).sessions, placements);
    if (!sessions) fail(409, "stale-timetable", "Les attributions ont changé pendant votre travail. Fermez, rouvrez « Modifier » et vérifiez les cours.");
    const report = checkChange(context, sessions), waiting = sessionsToPlace(sessions).length;
    if (!readyToPublish(sessions, report)) fail(409, "invalid-timetable", waiting ? "Des cours n’ont pas encore de place. L’horaire se publie seulement quand tout est placé." : "Des conflits restent à régler avant de publier.", { report });

    const now = new Date(nowMs).toISOString(), version = Math.max(0, ...schedules.map((item) => item.version ?? 0)) + 1;
    const changeId = digest([schoolId, schoolYearId, requestId, caller.uid]).slice(0, 32);
    const entries = sessionEntries(context.problem, sessions, true), sectionOf = classSectionResolver(context.problem.classes);
    const parts = members.map((base) => {
      const ownSection = timetableSection(base), target = [schoolId, schoolYearId, ...(ownSection ? [ownSection] : []), `v${version}`].join("__");
      return { base, id: target, section: ownSection, entries: group ? entries.filter((item) => sectionOf(item.classId) === ownSection) : entries, problem: group ? sectionScheduleProblem(context.problem, ownSection) : context.problem };
    });
    if (parts.reduce((total, part) => total + part.entries.length, 0) !== entries.length || parts.some((part) => schedules.some((item) => item.id === part.id))) fail(409, "failed-precondition", "Un cours de l’horaire concerne une classe hors de ses sections. Vérifiez la section de la classe.");
    const after = others.map((item) => members.some((old) => old.id === item.id) ? { ...item, activePublished: false } : item)
      .concat(parts.map((part) => ({ ...part.base, id: part.id, version, status: "PUBLISHED", activePublished: true })));
    // Nouvelle heure d'une période (F3) : elle attend ici la date de départ, et non la publication.
    const plannedHours = Object.fromEntries(newHoursOf({ periods, classes, groupSections, after }).map((item) => [item.id, item.nextHours]));
    const nextChange = { changeId, scheduleIds: parts.map((part) => part.id), version, effectiveFrom, startsAt: new Date(startOfDay(effectiveFrom, timeZone)).toISOString(), scheduledBy: caller.uid, scheduledAt: now, noticesPending: true };
    const validationDigest = digest({ problem: context.problem, entries, foreignEntries: context.foreignEntries });
    for (const part of parts) {
      transaction.create(db.doc(`timetables/${part.id}`), { id: part.id, schoolId, schoolYearId, version, status: "VALID", activeDraft: false, activePublished: false, persistenceState: "COMPLETE",
        ...(part.section ? { sectionId: part.section } : {}), ...(group ? { sectionGroup: group } : {}), createdBy: caller.uid, createdAt: now, updatedAt: now, validatedBy: caller.uid, validatedAt: now, workflowVersion: 1, validationDigest,
        hourPlan: timetableHourPlan(part.problem, part.entries), generationMetadata: { algorithm: "deterministic-backtracking", exploredBranches: 0, durationMs: 0, maxSameAssignmentPeriodsPerDay: 2, sourceFingerprint },
        changeId, changeState: "scheduled", effectiveFrom, replaces: [part.base.id], plannedHours, ...(restoreIds.length ? { restoredFrom: restoreIds } : {}), noticesPending: true, publicationRequestId: requestId, publicationRequestIdActor: caller.uid });
      for (const entry of part.entries) transaction.create(db.doc(`timetableEntries/${part.id}__${entry.id}`), { ...entry, id: `${part.id}__${entry.id}`, scheduleId: part.id, createdAt: now, updatedAt: now });
      transaction.update(db.doc(`timetables/${part.base.id}`), { nextChange, updatedAt: now, ...(previousChange ? { cancelNotices: [...(part.base.cancelNotices ?? []), cancelledChange(previousChange)] } : {}) });
    }
    if (previousChange) for (const item of schedules) if (item.changeId === previousChange.changeId && item.changeState === "scheduled") transaction.update(db.doc(`timetables/${item.id}`), cancelledVersion(caller, now));
    // Même verrou que « Valider » et « Publier » : deux comptes ne publient jamais en même temps.
    parts.forEach((part, index) => transaction.set(db.doc(statePath(schoolId, schoolYearId, part.section)), { schoolId, schoolYearId, ...(part.section ? { sectionId: part.section } : {}), revision: (stateSnapshots[index].data()?.revision ?? 0) + 1, activeScheduleId: part.base.id, updatedAt: now, updatedBy: caller.uid }));
    return { ok: true, replayed: false, changeId, version, effectiveFrom };
  });
  const notices = await notifyPlanned({ db, schoolId, schoolYearId, nowMs });
  return { ...result, notices };
}

const cancelledChange = (change) => ({ changeId: change.changeId, effectiveFrom: change.effectiveFrom });
/** Rien n'est effacé : la version annulée reste dans la liste, sans jamais servir. */
const cancelledVersion = (caller, now) => ({ status: "DRAFT", activeDraft: false, activePublished: false, changeState: "cancelled", noticesPending: false, cancelledBy: caller.uid, cancelledAt: now, updatedAt: now });

async function cancelChange({ db, caller, body, nowMs }) {
  const { schoolId, schoolYearId, changeId } = body;
  if (!id(changeId)) fail(400, "invalid-argument", "Demande d’annulation invalide.");
  const result = await runPublicationTransaction(db, async (transaction) => {
    const reader = publicationReader(db, transaction);
    const { actor, school } = await readActors(reader, caller, schoolId, schoolYearId);
    const schedules = await reader.collection("timetables").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get().then(rows);
    const planned = schedules.filter((item) => item.changeId === changeId), bases = schedules.filter((item) => item.nextChange?.changeId === changeId);
    if (!planned.length) fail(404, "not-found", "Ce changement n’existe plus. Rechargez les horaires.");
    const sections = [...new Set(planned.map(timetableSection).filter(Boolean))];
    if (!canManageSections(timetableAuthority(actor, caller.uid, school), sections)) fail(403, "permission-denied", "Cet horaire concerne une section hors de votre périmètre.");
    if (planned.every((item) => item.changeState === "cancelled")) return { ok: true, replayed: true };
    if (!bases.length || planned.some((item) => item.changeState !== "scheduled") || Date.parse(bases[0].nextChange.startsAt) <= nowMs) fail(409, "change-started", "Le nouvel horaire a déjà commencé. Choisissez l’ancienne version, puis « Reprendre cet horaire ».");
    await requireNoWaitingClash({ reader, schoolId, schoolYearId, schedules, changeId });
    const now = new Date(nowMs).toISOString();
    for (const item of planned) transaction.update(db.doc(`timetables/${item.id}`), cancelledVersion(caller, now));
    for (const item of bases) transaction.update(db.doc(`timetables/${item.id}`), { nextChange: null, cancelNotices: [...(item.cancelNotices ?? []), cancelledChange(item.nextChange)], updatedAt: now });
    return { ok: true, replayed: false };
  });
  const notices = await notifyPlanned({ db, schoolId, schoolYearId, nowMs });
  return { ...result, notices };
}

/** Messages en attente d'une école. Un échec n'annule rien : le programme de 10 minutes les renvoie. */
async function notifyPlanned({ db, schoolId, schoolYearId, nowMs }) {
  try {
    const active = await db.collection("timetables").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("status", "==", "PUBLISHED").where("activePublished", "==", true).get().then(rows);
    return await sendWaiting({ db, timetables: active, nowMs });
  } catch (error) {
    console.error("Messages d’un changement d’horaire à renvoyer.", { schoolId, code: error?.code });
    return { waiting: true };
  }
}

/** Changements et annulations dont les messages attendent. Rien à lire quand rien n'attend. */
async function sendWaiting({ db, timetables, nowMs }) {
  const changes = new Set(), cancelled = new Map();
  for (const item of timetables) {
    if (item.nextChange?.noticesPending) changes.add(item.nextChange.changeId);
    if (item.noticesPending && item.changeId) changes.add(item.changeId);
    for (const change of item.cancelNotices ?? []) cancelled.set(change.changeId, { ...change, schoolId: item.schoolId });
  }
  let sent = { teachers: 0, parents: 0 };
  for (const changeId of changes) sent = await sendChangeNotices({ db, changeId, nowMs });
  for (const change of cancelled.values()) await sendCancelNotices({ db, change, nowMs });
  return sent;
}

/**
 * Appelé par le programme de 10 minutes, avant les rappels : il lit déjà tous les horaires publiés, donc aucune lecture de plus
 * les jours normaux. Le jour venu, à minuit heure de l'école, la nouvelle version prend la place de l'ancienne, une seule fois.
 * Rend la liste des horaires publiés, à jour.
 */
export async function applyDueTimetableChanges({ db, timetables, nowMs = Date.now() }) {
  let current = timetables;
  const due = new Map(timetables.filter((item) => item.nextChange && Date.parse(item.nextChange.startsAt) <= nowMs).map((item) => [item.nextChange.changeId, item]));
  for (const [changeId, base] of due) {
    try {
      const applied = await applyChange({ db, changeId, base, nowMs });
      const replaced = new Set(applied.flatMap((item) => item.replaces));
      current = [...current.filter((item) => !replaced.has(item.id)), ...applied];
    } catch (error) { console.error("Changement d’horaire à mettre en place au prochain passage.", { changeId, code: error?.code }); }
  }
  for (const schoolId of new Set(current.filter((item) => item.nextChange?.noticesPending || item.noticesPending || item.cancelNotices?.length).map((item) => item.schoolId))) {
    try { await sendWaiting({ db, timetables: current.filter((item) => item.schoolId === schoolId), nowMs }); } catch (error) { console.error("Messages d’un changement d’horaire à renvoyer.", { schoolId, code: error?.code }); }
  }
  return current;
}

async function applyChange({ db, changeId, base, nowMs }) {
  const { schoolId, schoolYearId } = base;
  return db.runTransaction(async (transaction) => {
    const scoped = (name) => transaction.get(db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId)).then(rows);
    const [schedules, periods] = await Promise.all([scoped("timetables"), scoped("schedulePeriods")]);
    const next = schedules.filter((item) => item.changeId === changeId), bases = schedules.filter((item) => item.nextChange?.changeId === changeId);
    // Déjà en place (deux passages en même temps) ou annulé entre-temps : rien à écrire.
    if (!bases.length) return next.filter((item) => item.changeState === "applied" && item.activePublished);
    if (next.length !== base.nextChange.scheduleIds.length || next.some((item) => item.changeState !== "scheduled")) throw Object.assign(new Error("Changement incomplet."), { code: "incomplete-change" });
    const states = await Promise.all(next.map((item) => transaction.get(db.doc(statePath(schoolId, schoolYearId, timetableSection(item))))));
    const now = new Date(nowMs).toISOString();
    for (const period of periods) {
      const hours = next[0].plannedHours?.[period.id];
      if (hours) transaction.set(db.doc(`schedulePeriods/${period.id}`), { ...applyNextHours({ ...period, nextHours: hours }, schedules), updatedAt: now });
    }
    for (const item of bases) transaction.update(db.doc(`timetables/${item.id}`), { activePublished: false, nextChange: null, cancelNotices: [], updatedAt: now });
    const applied = next.map((item, index) => {
      const values = { status: "PUBLISHED", activePublished: true, changeState: "applied", publishedBy: item.validatedBy, publishedAt: item.validatedAt, appliedAt: now, updatedAt: now,
        // Annulation pas encore envoyée : la nouvelle version la garde, le prochain passage l'envoie.
        ...(index === 0 ? { cancelNotices: bases.flatMap((row) => row.cancelNotices ?? []) } : {}) };
      transaction.update(db.doc(`timetables/${item.id}`), values);
      const section = timetableSection(item);
      transaction.set(db.doc(statePath(schoolId, schoolYearId, section)), { schoolId, schoolYearId, ...(section ? { sectionId: section } : {}), revision: (states[index].data()?.revision ?? 0) + 1, activeScheduleId: item.id, updatedAt: now, updatedBy: item.validatedBy });
      return { ...item, ...values };
    });
    return applied;
  });
}

import { authoritySections, teacherInSectionsWithReads, teacherUserIdsInSections } from "./studySectionScope.js";
import { resolveSchoolTimeZone } from "./biometricSync.js";
import { schoolToday, validDay } from "./leaveRules.js";
import { countPublishedCourses, timetablePublishedForTeacher } from "./teacherUnavailability.js";
import { SINGLE_DATE, WEEKLY, WEEKLY_CLOSED_DIRECTOR, WEEKLY_CLOSED_TEACHER, recurrenceOf } from "./unavailabilityCourses.js";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export class AvailabilityRequestApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const fail = (status, code, message) => { throw new AvailabilityRequestApiError(status, code, message); };
const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const frenchDay = (date) => date.split("-").reverse().join("/");
/** « le 12/01/2027, toute la journée » ou « le 12/01/2027, de 08:00 à 10:00 ». */
const singleDateText = (request) => `le ${frenchDay(request.requestedDate)}, ${request.requestType === "TIME_RANGE" ? `de ${request.startTime} à ${request.endTime}` : "toute la journée"}`;
const isSunday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay() === 0;
const activeUser = (value) => value && value.status !== "inactive" && value.active !== false;
const availabilityNotification = ({ id, schoolId, schoolYearId, recipientUserId, requestId, title, body, createdAt }) => ({
  id, schoolId, schoolYearId, recipientUserId, requestId, type: "availability", title, body, createdAt, read: false,
});
const activity = ({ id, schoolId, schoolYearId, subjectUserId, actorId, actorName, action, details, resourceId, createdAt }) => ({
  id, schoolId, schoolYearId, subjectUserId, actorId, actorName, actorRole: actorId === subjectUserId ? "teacher" : "study_director",
  action, details, resourceType: "teacherAvailabilityRequest", resourceId, createdAt, source: "server",
});

export async function createAvailabilityRequest({ db, caller, request, nowMs = Date.now() }) {
  if (caller.role !== "teacher" || !caller.schoolId || caller.schoolId !== request.schoolId) fail(403, "permission-denied", "Seul un enseignant de l’établissement peut envoyer une demande.");
  if (!request.id || !request.teacherId || request.userId !== caller.uid || request.createdBy !== caller.uid) fail(400, "invalid-argument", "Demande d’indisponibilité invalide.");
  if (request.status !== "PENDING" || !request.createdAt) fail(400, "invalid-argument", "Statut de demande invalide.");
  if (request.requestType === "FULL_DAY" && ("startTime" in request || "endTime" in request)) fail(400, "invalid-argument", "Plage horaire inattendue.");
  if (request.requestType === "TIME_RANGE" && (!request.startTime || !request.endTime)) fail(400, "invalid-argument", "Plage horaire incomplète.");
  if (!["FULL_DAY", "TIME_RANGE"].includes(request.requestType)) fail(400, "invalid-argument", "Type d’indisponibilité invalide.");
  if (request.recurrence !== undefined && ![WEEKLY, SINGLE_DATE].includes(request.recurrence)) fail(400, "invalid-argument", "Choisissez « Chaque semaine » ou « Une seule date ».");
  const singleDate = recurrenceOf(request) === SINGLE_DATE;
  const validation = validDay(request.requestedDate) && request.reason?.trim() && request.reason.trim().length <= 1000 ? "" : "La date et le motif sont invalides.";
  if (validation) fail(400, "invalid-argument", validation);
  if (request.requestType === "TIME_RANGE" && request.startTime >= request.endTime) fail(400, "invalid-argument", "L’heure de fin doit être postérieure à l’heure de début.");
  if (singleDate && request.requestType === "TIME_RANGE" && !(TIME.test(request.startTime) && TIME.test(request.endTime))) fail(400, "invalid-argument", "Les heures sont invalides.");
  if (singleDate && isSunday(request.requestedDate)) fail(400, "invalid-argument", "Il n’y a pas cours le dimanche : choisissez un autre jour.");
  // La demande part même si l'horaire publié n'a pas pu être lu : le message ne parle alors pas des cours.
  const courses = await countPublishedCourses({ db, schoolId: caller.schoolId, request }).catch((error) => {
    console.error("[Acadéa indisponibilités] Horaire publié non lu.", { code: typeof error?.code === "string" ? error.code : "internal" });
    return 0;
  });
  const coursesText = courses ? ` ${courses} cours de l'horaire publié ${courses > 1 ? "sont concernés" : "est concerné"}.` : "";
  const requestRef = db.collection("teacherAvailabilityRequests").doc(request.id);
  return db.runTransaction(async transaction => {
    const [existing, yearSnapshot, teacherSnapshot, userSnapshot, directorsSnapshot, schoolSnapshot] = await Promise.all([
      transaction.get(requestRef),
      transaction.get(db.collection("schoolYears").doc(request.schoolYearId)),
      transaction.get(db.collection("teachers").doc(request.teacherId)),
      transaction.get(db.collection("users").doc(caller.uid)),
      transaction.get(db.collection("users").where("schoolId", "==", caller.schoolId).where("role", "==", "study_director")),
      transaction.get(db.collection("schools").doc(caller.schoolId)),
    ]);
    const school = schoolSnapshot?.exists ? schoolSnapshot.data() : {};
    // Jour en cours à l'école (Kinshasa ou Lubumbashi), pas celui de Londres.
    if (request.requestedDate < schoolToday(nowMs, resolveSchoolTimeZone(school.timeZone))) fail(400, "invalid-argument", "La date doit être aujourd’hui ou une date future.");
    if (existing.exists) fail(409, "already-exists", "Une demande identique existe déjà.");
    const year = yearSnapshot.data(); const teacher = teacherSnapshot.data(); const user = userSnapshot.data();
    if (!yearSnapshot.exists || year?.schoolId !== caller.schoolId || year?.status !== "active" || year.id !== request.schoolYearId) fail(403, "permission-denied", "Année scolaire invalide.");
    if (!teacherSnapshot.exists || teacher?.schoolId !== caller.schoolId || teacher?.schoolYearId !== request.schoolYearId || teacher?.userId !== caller.uid || teacher?.status === "inactive") fail(403, "permission-denied", "Profil Enseignant invalide.");
    if (!userSnapshot.exists || !activeUser(user) || user?.schoolId !== caller.schoolId || user?.role !== "teacher") fail(403, "permission-denied", "Compte Enseignant inactif ou incohérent.");
    // « Chaque semaine » se règle avant la génération de l'horaire : refusée dès qu'un horaire publié concerne l'enseignant.
    if (!singleDate && await timetablePublishedForTeacher({ db, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, teacherId: request.teacherId, teacher, teacherUser: user, read: (target) => transaction.get(target) })) fail(409, "timetable-published", WEEKLY_CLOSED_TEACHER);
    const activeDirectors = (directorsSnapshot.docs ?? []).filter(item => {
      const director = item.data();
      return activeUser(director) && director.schoolId === caller.schoolId;
    });
    // Lot R2 : seuls les comptes dont les sections couvrent l'enseignant sont prévenus (toute l'école : toujours).
    // Si aucun compte ne couvre l'enseignant, tous sont prévenus, comme avant.
    const coveringDirectors = [];
    for (const directorSnapshot of activeDirectors) {
      const sections = authoritySections(directorSnapshot.data(), school);
      if (!sections.length || await teacherInSectionsWithReads({ db, read: (target) => transaction.get(target), sections,
        schoolId: caller.schoolId, schoolYearId: request.schoolYearId, teacherId: request.teacherId, teacher, teacherUser: user })) coveringDirectors.push(directorSnapshot);
    }
    const directors = coveringDirectors.length ? coveringDirectors : activeDirectors;
    transaction.create(requestRef, request);
    const activityId = `availability_submitted_${request.id}`;
    transaction.create(db.collection("pedagogicalActivityLogs").doc(activityId), activity({
      id: activityId, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, subjectUserId: caller.uid,
      actorId: caller.uid, actorName: user.name || "Enseignant", action: "Demande d’indisponibilité soumise",
      details: `Date : ${request.requestedDate}${request.requestType === "TIME_RANGE" ? ` · ${request.startTime}–${request.endTime}` : " · journée entière"}`,
      resourceId: request.id, createdAt: request.createdAt,
    }));
    for (const directorSnapshot of directors) {
      const notificationId = `availability_request_${request.id}_${directorSnapshot.id}`;
      transaction.set(db.collection("notifications").doc(notificationId), availabilityNotification({
        id: notificationId, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, recipientUserId: directorSnapshot.id, requestId: request.id,
        title: "Nouvelle demande d'indisponibilité", body: singleDate
          ? `L'enseignant(e) ${user.name || "Enseignant"} demande à être indisponible une seule fois, ${singleDateText(request)}.${coursesText} Veuillez consulter cette demande et prendre une décision.`
          : `L'enseignant(e) ${user.name || "Enseignant"} a soumis une demande d'indisponibilité pour la période du ${request.requestedDate} au ${request.requestedDate}.${coursesText} Veuillez consulter cette demande afin de l'examiner et de prendre une décision.`, createdAt: request.createdAt,
      }));
    }
    return request;
  });
}

export async function reviewAvailabilityRequest({ db, caller, requestId, action, reviewComment = "" }) {
  if (caller.role !== "study_director" || !caller.schoolId) fail(403, "permission-denied", "Seule la Direction des études peut traiter cette demande.");
  if (!requestId || !["APPROVE", "REJECT"].includes(action)) fail(400, "invalid-argument", "Action de décision invalide.");
  if (action === "REJECT" && !reviewComment.trim()) fail(400, "invalid-argument", "Le motif du refus est obligatoire.");
  const requestRef = db.collection("teacherAvailabilityRequests").doc(requestId);
  return db.runTransaction(async transaction => {
    const requestSnapshot = await transaction.get(requestRef);
    if (!requestSnapshot.exists) fail(404, "not-found", "Demande introuvable.");
    const request = requestSnapshot.data();
    if (request.schoolId !== caller.schoolId) fail(403, "permission-denied", "Demande hors établissement.");
    if (request.status !== "PENDING") fail(409, "failed-precondition", "Cette demande a déjà été traitée.");
    const [yearSnapshot, teacherSnapshot, userSnapshot, directorSnapshot, schoolSnapshot] = await Promise.all([
      transaction.get(db.collection("schoolYears").doc(request.schoolYearId)),
      transaction.get(db.collection("teachers").doc(request.teacherId)),
      transaction.get(db.collection("users").doc(request.userId)),
      transaction.get(db.collection("users").doc(caller.uid)),
      transaction.get(db.collection("schools").doc(caller.schoolId)),
    ]);
    const year = yearSnapshot.data(); const teacher = teacherSnapshot.data(); const teacherUser = userSnapshot.data(); const director = directorSnapshot.data();
    if (!directorSnapshot.exists || director?.role !== "study_director" || director?.schoolId !== caller.schoolId || director?.status === "inactive" || director?.active === false) fail(403, "permission-denied", "Compte Direction des études inactif ou incohérent.");
    if (!yearSnapshot.exists || year?.schoolId !== caller.schoolId || year?.status !== "active") fail(403, "permission-denied", "Année scolaire inactive ou hors établissement.");
    if (!teacherSnapshot.exists || teacher?.schoolId !== caller.schoolId || teacher?.schoolYearId !== request.schoolYearId || teacher?.userId !== request.userId) fail(409, "failed-precondition", "Profil Enseignant incohérent.");
    if (!userSnapshot.exists || teacherUser?.schoolId !== caller.schoolId || teacherUser?.role !== "teacher" || teacherUser?.status === "inactive" || teacherUser?.active === false || teacher?.status === "inactive") fail(409, "failed-precondition", "Un enseignant archivé ne peut recevoir une nouvelle disponibilité.");
    // Lot R2 + règle unique : un compte limité ne traite que les enseignants de ses sections (toute l'école : tout).
    const directorSections = authoritySections(director, schoolSnapshot?.exists ? schoolSnapshot.data() : {});
    if (directorSections.length && !(await teacherInSectionsWithReads({ db, read: (target) => transaction.get(target), sections: directorSections,
      schoolId: caller.schoolId, schoolYearId: request.schoolYearId, teacherId: request.teacherId, teacher, teacherUser }))) {
      fail(403, "permission-denied", "Cette demande concerne un enseignant hors de vos sections.");
    }
    const now = new Date().toISOString();
    const nextStatus = action === "REJECT" ? "REJECTED" : "APPROVED";
    const nextComment = action === "REJECT" ? reviewComment.trim() : undefined;
    const activityId = `availability_decision_${requestId}`;
    const decisionActivity = activity({
      id: activityId, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, subjectUserId: request.userId,
      actorId: caller.uid, actorName: director.name || "Direction des études",
      action: action === "REJECT" ? "Demande d’indisponibilité refusée" : "Demande d’indisponibilité validée",
      details: `Enseignant : ${teacherUser.name || "Enseignant"} · Date : ${request.requestedDate}`,
      resourceId: requestId, createdAt: now,
    });
    const reviewer = { reviewedByName: director.name ?? "", reviewedByFunction: "Directeur des études" };
    if (action === "REJECT") {
      transaction.create(db.collection("pedagogicalActivityLogs").doc(activityId), decisionActivity);
      transaction.update(requestRef, { status: nextStatus, reviewedAt: now, reviewedBy: caller.uid, ...reviewer, reviewComment: nextComment });
      const notificationId = `availability_review_${requestId}_${request.userId}_${nextStatus}`;
      transaction.set(db.collection("notifications").doc(notificationId), availabilityNotification({ id: notificationId, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, recipientUserId: request.userId, requestId, title: "Demande d'indisponibilité refusée", body: "Votre demande d'indisponibilité n'a pas été validée par la Direction des études. Veuillez consulter votre espace pour prendre connaissance de la décision et des éventuelles observations.", createdAt: now }));
      return { ...request, status: nextStatus, reviewedAt: now, reviewedBy: caller.uid, ...reviewer, reviewComment: nextComment };
    }
    if (recurrenceOf(request) === SINGLE_DATE) {
      // Une seule date : aucune indisponibilité « chaque semaine » n'est créée, l'horaire et sa construction ne changent pas.
      const decision = { status: nextStatus, reviewedAt: now, reviewedBy: caller.uid, ...reviewer, reviewComment: reviewComment.trim() };
      transaction.create(db.collection("pedagogicalActivityLogs").doc(activityId), decisionActivity);
      transaction.update(requestRef, decision);
      const notificationId = `availability_review_${requestId}_${request.userId}_${nextStatus}`;
      transaction.set(db.collection("notifications").doc(notificationId), availabilityNotification({ id: notificationId, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, recipientUserId: request.userId, requestId, title: "Demande d'indisponibilité validée", body: `Votre indisponibilité est validée ${singleDateText(request)}. Vous n'êtes pas attendu à vos cours de ces heures ; vos autres cours restent normaux.`, createdAt: now }));
      return { ...request, ...decision };
    }
    const dayOfWeek = DAYS[new Date(`${request.requestedDate}T12:00:00Z`).getUTCDay()];
    if (dayOfWeek === "sunday") fail(400, "invalid-argument", "Le dimanche ne fait pas partie des jours pédagogiques configurables.");
    // « Chaque semaine » en attente à la publication : plus jamais validée, seulement refusée (Pacifique, 25/12/2026). Relu au moment de valider.
    if (await timetablePublishedForTeacher({ db, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, teacherId: request.teacherId, teacher, teacherUser, read: (target) => transaction.get(target) })) fail(409, "timetable-published", WEEKLY_CLOSED_DIRECTOR);
    const availabilityQuery = db.collection("teacherAvailabilities").where("schoolId", "==", request.schoolId).where("schoolYearId", "==", request.schoolYearId).where("teacherId", "==", request.teacherId).where("dayOfWeek", "==", dayOfWeek).where("active", "==", true);
    const availabilitySnapshot = await transaction.get(availabilityQuery);
    const active = availabilitySnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    const fullDay = request.requestType === "FULL_DAY";
    const satisfied = active.find(item => item.status === "rest" || (item.status === "unavailable" && (!item.startTime || fullDay || (item.startTime <= request.startTime && item.endTime >= request.endTime))));
    if (!satisfied && !fullDay && active.some(item => item.startTime && overlaps(item.startTime, item.endTime, request.startTime, request.endTime))) fail(409, "failed-precondition", "La plage demandée entre en conflit avec une disponibilité officielle existante.");
    transaction.create(db.collection("pedagogicalActivityLogs").doc(activityId), decisionActivity);
    const availabilityId = satisfied?.id ?? `${request.schoolId}__${request.schoolYearId}__${request.teacherId}__request__${requestId}`;
    if (!satisfied) transaction.set(db.collection("teacherAvailabilities").doc(availabilityId), { id: availabilityId, schoolId: request.schoolId, schoolYearId: request.schoolYearId, teacherId: request.teacherId, dayOfWeek, status: "unavailable", ...(fullDay ? {} : { startTime: request.startTime, endTime: request.endTime }), active: true, sourceRequestId: requestId, createdBy: caller.uid, createdAt: now, updatedAt: now });
    const decisionComment = satisfied ? (reviewComment.trim() || "Contrainte déjà existante.") : reviewComment.trim();
    transaction.update(requestRef, { status: nextStatus, reviewedAt: now, reviewedBy: caller.uid, ...reviewer, reviewComment: decisionComment, appliedAvailabilityIds: [availabilityId] });
    const notificationId = `availability_review_${requestId}_${request.userId}_${nextStatus}`;
    transaction.set(db.collection("notifications").doc(notificationId), availabilityNotification({ id: notificationId, schoolId: caller.schoolId, schoolYearId: request.schoolYearId, recipientUserId: request.userId, requestId, title: "Demande d'indisponibilité validée", body: "Votre demande d'indisponibilité a été validée par la Direction des études. Veuillez consulter votre espace pour prendre connaissance de la décision.", createdAt: now }));
    return { ...request, status: "APPROVED", reviewedAt: now, reviewedBy: caller.uid, ...reviewer, reviewComment: decisionComment, appliedAvailabilityIds: [availabilityId] };
  });
}

/**
 * Lot B (R2 côté serveur) : liste des demandes de l'année pour la Direction des études.
 * Règle unique des sections : un compte qui agit pour toute l'école (sans section, ou couvrant
 * toutes les sections de l'école) voit toutes les demandes ; sinon seulement celles des
 * enseignants de SES sections (même règle que la décision : section, enseignant sans section, ou affectation).
 */
export async function listAvailabilityRequests({ db, caller, schoolYearId }) {
  if (caller.role !== "study_director" || !caller.schoolId) fail(403, "permission-denied", "Seule la Direction des études peut consulter ces demandes.");
  if (typeof schoolYearId !== "string" || !schoolYearId) fail(400, "invalid-argument", "Année scolaire invalide.");
  const [yearSnapshot, directorSnapshot, schoolSnapshot, requestsSnapshot] = await Promise.all([
    db.collection("schoolYears").doc(schoolYearId).get(),
    db.collection("users").doc(caller.uid).get(),
    db.collection("schools").doc(caller.schoolId).get(),
    db.collection("teacherAvailabilityRequests").where("schoolId", "==", caller.schoolId).where("schoolYearId", "==", schoolYearId).get(),
  ]);
  const director = directorSnapshot.data();
  if (!directorSnapshot.exists || director?.role !== "study_director" || director?.schoolId !== caller.schoolId || !activeUser(director)) fail(403, "permission-denied", "Compte Direction des études inactif ou incohérent.");
  if (!yearSnapshot.exists || yearSnapshot.data()?.schoolId !== caller.schoolId) fail(403, "permission-denied", "Année scolaire hors établissement.");
  let requests = (requestsSnapshot.docs ?? []).map((item) => ({ id: item.id, ...item.data() }))
    .filter((item) => item.schoolId === caller.schoolId && item.schoolYearId === schoolYearId);
  const sections = authoritySections(director, schoolSnapshot.exists ? schoolSnapshot.data() : {});
  if (sections.length) {
    const allowedUserIds = await teacherUserIdsInSections({ db, sections, schoolId: caller.schoolId, schoolYearId });
    requests = requests.filter((item) => allowedUserIds.has(item.userId));
  }
  // « Chaque semaine » encore en attente : l'écran sait si un horaire publié empêche de la valider.
  const waiting = requests.filter((item) => item.status === "PENDING" && recurrenceOf(item) === WEEKLY);
  const closed = new Map(await Promise.all([...new Map(waiting.map((item) => [item.teacherId, item.userId]))].map(async ([teacherId, userId]) => {
    const [teacher, teacherUser] = await Promise.all([db.collection("teachers").doc(teacherId).get(), db.collection("users").doc(userId).get()]);
    return [teacherId, await timetablePublishedForTeacher({ db, schoolId: caller.schoolId, schoolYearId, teacherId, teacher: teacher.data(), teacherUser: teacherUser.data() })];
  })));
  requests = requests.map((item) => (waiting.includes(item) && closed.get(item.teacherId) ? { ...item, weeklyClosed: true } : item));
  return requests.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
}

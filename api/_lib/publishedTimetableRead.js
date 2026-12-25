import { resolveSchoolTimeZone } from "./biometricSync.js";
import { schoolToday } from "./leaveRules.js";
import { readLeaves } from "./schoolLeave.js";
import { AWAY_LABEL, schoolWeekDate, teacherAway } from "./teacherAway.js";
import { readUnavailabilities } from "./teacherUnavailability.js";
import { FREE_HOUR_LABEL, composePublishedEntries, timetableSection } from "./timetableValidationBundle.js";
import { createClassSectionResolver, sectionInScope } from "../../src/utils/classSection.js";
import { entryClasses, publishedBlockedHours, publishedFreeHours, publishedHourPlans } from "./publishedHourPlan.js";
import { authoritySectionsFor, profileSections } from "./studySectionScope.js";

const MAX_ACTIVE_PUBLICATIONS = 5;
const READER_ROLES = new Set(["school_admin", "secretary", "discipline_director", "study_director", "teacher", "pedagogical_advisor"]);
const SECTION_LIMITED_ROLES = new Set(["study_director", "discipline_director", "pedagogical_advisor"]);
const DAY_ORDER = new Map(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((day, index) => [day, index]));

export class PublishedTimetableReadError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new PublishedTimetableReadError(status, code, message); };
const identifier = (value) => typeof value === "string" && value.length > 0 && value.length <= 200 && !value.includes("/");
const scoped = (data, schoolId, schoolYearId) => data?.schoolId === schoolId && data?.schoolYearId === schoolYearId;
const text = (value) => typeof value === "string" ? value.trim() : "";
const time = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : "";
const teacherName = (data) => [text(data?.firstName), text(data?.lastName)].filter(Boolean).join(" ") || text(data?.fullName);
const normalized = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
function className(data) {
  const name = text(data?.name), option = text(data?.option), subclass = text(data?.subClassLabel);
  if (!name) return "";
  const base = option ? name.replace(/\s+Humanit[ée]s?$/i, "").trim() || name : name;
  return [base, option && !normalized(base).includes(normalized(option)) ? option : "", subclass && !normalized(name).endsWith(normalized(subclass)) ? subclass : ""].filter(Boolean).join(" ");
}

async function officialReference(db, collection, id, schoolId, schoolYearId) {
  if (!identifier(id)) return undefined;
  const snapshot = await db.collection(collection).doc(id).get();
  return snapshot.exists && scoped(snapshot.data(), schoolId, schoolYearId) ? snapshot.data() : undefined;
}

/** Absences de la semaine en cours, pour écrire « Enseignant en congé » sur ses cours. Non lues : l'horaire s'affiche quand même. */
async function weekAbsences(db, schoolId, nowMs) {
  try {
    const [school, leaves, requests] = await Promise.all([db.collection("schools").doc(schoolId).get(), readLeaves(db, schoolId), readUnavailabilities(db, schoolId)]);
    const cards = [...leaves.map(({ personId, from, to }) => ({ personId, from, to })), ...requests.map((request) => ({ kind: "unavailability", personId: request.userId, from: request.requestedDate, to: request.requestedDate,
      ...(request.requestType === "TIME_RANGE" ? { startTime: request.startTime, endTime: request.endTime } : {}) }))];
    const today = schoolToday(nowMs, resolveSchoolTimeZone(school.data()?.timeZone));
    return (userId, dayOfWeek, hours) => AWAY_LABEL[teacherAway(cards, userId, schoolWeekDate(today, dayOfWeek), hours)] ?? "";
  } catch (error) {
    console.error("[Acadéa horaire publié] Congés non lus.", { code: typeof error?.code === "string" ? error.code : "internal" });
    return () => "";
  }
}

export async function readPublishedTimetable({ db, caller, schoolYearId, nowMs = Date.now() }) {
  if (!READER_ROLES.has(caller?.role) || !identifier(caller?.schoolId) || !identifier(caller?.uid)) fail(403, "permission-denied", "Consultation de l’horaire non autorisée.");
  if (!identifier(schoolYearId)) fail(400, "invalid-argument", "Année scolaire invalide.");
  const schoolId = caller.schoolId;
  const [userSnapshot, yearSnapshot] = await Promise.all([
    db.collection("users").doc(caller.uid).get(),
    db.collection("schoolYears").doc(schoolYearId).get(),
  ]);
  const profile = userSnapshot.data();
  if (!userSnapshot.exists || profile?.role !== caller.role || profile?.schoolId !== schoolId || profile?.status === "inactive" || profile?.active === false || profile?.archivedAt) fail(403, "permission-denied", "Compte hors périmètre ou inactif.");
  if (!yearSnapshot.exists || yearSnapshot.data()?.schoolId !== schoolId) fail(403, "permission-denied", "Année scolaire hors établissement.");

  // 11/12/2026 : Directeurs et Conseiller pédagogique limités à leurs sections ne voient que les créneaux des classes
  // de ces sections (section certaine ; classe inconnue = compte de toute l'école seulement).
  // Un Conseiller sans section ne voit rien (décision de Pacifique, lot 10).
  if (caller.role === "pedagogical_advisor" && !profileSections(profile).length) fail(403, "permission-denied", "Aucune section n'est attribuée à votre compte.");
  const sectionScope = SECTION_LIMITED_ROLES.has(caller.role) ? await authoritySectionsFor(db, profile, schoolId) : [];
  let teacherId;
  if (caller.role === "teacher") {
    const teachers = await db.collection("teachers").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("userId", "==", caller.uid).limit(2).get();
    const teacher = teachers.docs[0]?.data();
    if (teachers.docs.length !== 1 || !scoped(teacher, schoolId, schoolYearId) || teacher.userId !== caller.uid || teacher.status === "inactive") fail(403, "permission-denied", "Profil pédagogique indisponible.");
    teacherId = teachers.docs[0].id;
  }

  // Lot R5 : une publication active pour toute l'école et au plus une par section.
  const published = await db.collection("timetables").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("status", "==", "PUBLISHED").where("activePublished", "==", true).limit(MAX_ACTIVE_PUBLICATIONS + 1).get();
  if (!published.docs.length) return null;
  const scopes = published.docs.map((snapshot) => timetableSection(snapshot.data()) ?? "");
  if (published.docs.length > MAX_ACTIVE_PUBLICATIONS || new Set(scopes).size !== scopes.length) fail(409, "failed-precondition", "Plusieurs horaires publiés actifs existent.");
  if (published.docs.some((snapshot) => !scoped(snapshot.data(), schoolId, schoolYearId) || snapshot.data()?.status !== "PUBLISHED" || snapshot.data()?.activePublished !== true
    || (snapshot.data()?.sectionId !== undefined && !timetableSection(snapshot.data())))) fail(409, "failed-precondition", "Horaire publié incohérent.");
  const timetableIds = new Set(published.docs.map((snapshot) => snapshot.id));
  const snapshots = await Promise.all(published.docs.map((timetable) => db.collection("timetableEntries").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("scheduleId", "==", timetable.id).limit(1001).get()));
  if (snapshots.reduce((total, snapshot) => total + snapshot.docs.length, 0) > 1000) fail(409, "failed-precondition", "Horaire trop volumineux pour la consultation.");
  const allEntries = snapshots.flatMap((snapshot) => snapshot.docs.map((item) => item.data())).filter((entry) => entry?.active !== false && (!teacherId || entry.teacherId === teacherId));
  if (allEntries.some((entry) => !scoped(entry, schoolId, schoolYearId) || !timetableIds.has(entry.scheduleId))) fail(409, "failed-precondition", "Entrée d’horaire hors périmètre.");
  // Sans publication de section : exactement les créneaux de l'horaire de l'école.
  const sectionPublished = scopes.some(Boolean);
  const composedEntries = sectionPublished ? composePublishedEntries({
    published: published.docs.map((snapshot) => ({ id: snapshot.id, sectionId: snapshot.data()?.sectionId })), entries: allEntries,
    classes: (await db.collection("classes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get()).docs.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id })),
  }) : allEntries;
  let entries = composedEntries;
  if (sectionScope.length) {
    const classRows = (await db.collection("classes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get()).docs.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id }));
    // Écoles sans document « classes » : la section enregistrée des élèves de la classe décide.
    const studentRows = (await db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get()).docs.map((snapshot) => snapshot.data());
    const sectionOfClass = createClassSectionResolver({ classes: classRows, students: studentRows });
    const sectionOfClassId = (classId) => sectionOfClass(classId);
    entries = composedEntries.filter((entry) => sectionInScope(sectionScope, sectionOfClassId(entry.classId)));
  }
  // Heures réservées et heures libres : seulement les horaires qui portent leur copie figée (14/12/2026).
  const publishedRows = published.docs.map((snapshot) => ({ id: snapshot.id, sectionId: snapshot.data()?.sectionId, hourPlan: snapshot.data()?.hourPlan }));
  const hourPlans = publishedHourPlans(publishedRows);
  const planIds = new Set(hourPlans.map((item) => item.id));
  const planClasses = hourPlans.length ? (await db.collection("classes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get()).docs.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id })) : [];
  const wholeSchool = published.docs.find((snapshot) => !timetableSection(snapshot.data()));
  const timetable = wholeSchool ?? [...published.docs].sort((left, right) => (right.data()?.version ?? 0) - (left.data()?.version ?? 0))[0];

  const references = new Map();
  const reference = (collection, id) => {
    const key = `${collection}:${id}`;
    if (!references.has(key)) references.set(key, officialReference(db, collection, id, schoolId, schoolYearId));
    return references.get(key);
  };
  let operationalClasses;
  const operationalLabels = async (entry, schoolClass) => {
    if (schoolClass?.active === false) return "";
    if (schoolClass?.subClassLabel || schoolClass?.option || schoolClass?.classOptionKey) return className(schoolClass);
    if (!Array.isArray(entry.targetOptionIds) || !entry.targetOptionIds.length) return className(schoolClass);
    operationalClasses ??= db.collection("classes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get();
    const scopedClasses = (await operationalClasses).docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
    const labels = entry.targetOptionIds.map((id) => {
      const optionClass = scopedClasses.find((item) => item.id === id || item.classOptionKey === id);
      return optionClass && scoped(optionClass, schoolId, schoolYearId) && optionClass.active !== false ? className(optionClass) : "";
    });
    return labels.every(Boolean) ? [...new Set(labels)].join(" + ") : "";
  };
  const resolvedTeacherName = async (teacher) => {
    if (!teacher) return "";
    if (identifier(teacher.userId)) {
      const linkedUser = await db.collection("users").doc(teacher.userId).get();
      const user = linkedUser.data();
      if (linkedUser.exists && user?.schoolId === schoolId && user?.role === "teacher" && text(user.name)) return text(user.name);
    }
    return teacherName(teacher);
  };
  const absenceOf = await weekAbsences(db, schoolId, nowMs);
  const rows = await Promise.all(entries.map(async (entry) => {
    const [period, schoolClass, subject, assignment] = await Promise.all([
      reference("schedulePeriods", entry.periodId), reference("classes", entry.classId),
      reference("subjects", entry.subjectId), reference("pedagogicalAssignments", entry.assignmentId),
    ]);
    const teacher = await reference("teachers", entry.teacherId || assignment?.teacherId);
    const startTime = time(period?.startTime);
    const endTime = time(period?.endTime);
    const periodText = text(period?.label);
    const displayTeacherName = await resolvedTeacherName(teacher);
    const displayClassName = await operationalLabels(entry, schoolClass);
    const absence = absenceOf(teacher?.userId, entry.dayOfWeek, { startTime, endTime });
    const classLabels = planIds.has(entry.scheduleId) ? [...new Set(entryClasses(entry, planClasses).map(className).filter(Boolean))] : undefined;
    return {
      dayOfWeek: DAY_ORDER.has(entry.dayOfWeek) ? entry.dayOfWeek : "unknown",
      periodLabel: periodText ? [periodText, startTime && endTime ? `${startTime}–${endTime}` : ""].filter(Boolean).join(" · ") : "Période indisponible",
      startTime: startTime || null,
      classLabel: displayClassName || "Classe opérationnelle indisponible",
      subjectLabel: text(subject?.name) || "Matière indisponible",
      teacherDisplayName: displayTeacherName || (teacher ? "Nom enseignant non renseigné" : "Enseignant indisponible"),
      ...(absence ? { absence } : {}),
      ...(classLabels ? { kind: "course", endTime: endTime || null, classLabels } : {}),
    };
  }));
  if (hourPlans.length) {
    const sectionOfClass = createClassSectionResolver({ classes: planClasses });
    const allowed = (schoolClass) => !sectionScope.length || sectionInScope(sectionScope, sectionOfClass(schoolClass));
    const free = publishedFreeHours({ plans: hourPlans, published: publishedRows, classes: planClasses, allowed });
    // Les classes que ce compte voit dans chaque publication (celles de ses cours pour un enseignant).
    const classesByPlan = new Map(hourPlans.map((plan) => [plan.id, [...new Map([
      ...entries.filter((entry) => entry.scheduleId === plan.id).flatMap((entry) => entryClasses(entry, planClasses)),
      ...(teacherId ? [] : free.filter((item) => item.planId === plan.id).map((item) => item.schoolClass)),
    ].filter(allowed).map((item) => [item.id, item])).values()]]));
    for (const hour of publishedBlockedHours({ plans: hourPlans, published: publishedRows, classesByPlan })) {
      rows.push({ dayOfWeek: hour.dayOfWeek, periodLabel: `${hour.startTime}–${hour.endTime}`, startTime: hour.startTime, classLabel: hour.scopeLabel,
        subjectLabel: hour.label, teacherDisplayName: "", kind: "blocked", endTime: hour.endTime, classLabels: [...new Set(hour.classes.map(className).filter(Boolean))] });
    }
    // Une heure libre est celle d'une classe, pas d'un enseignant.
    if (!teacherId) rows.push(...(await Promise.all(free.map(async (hour) => {
      const period = await reference("schedulePeriods", hour.periodId);
      const startTime = time(period?.startTime), endTime = time(period?.endTime), label = className(hour.schoolClass);
      if (!startTime || !endTime || !label) return undefined;
      return { dayOfWeek: hour.dayOfWeek, periodLabel: [text(period?.label), `${startTime}–${endTime}`].filter(Boolean).join(" · "), startTime, classLabel: label,
        subjectLabel: FREE_HOUR_LABEL, teacherDisplayName: "", kind: "free", endTime, classLabels: [label] };
    }))).filter(Boolean));
  }
  rows.sort((a, b) => (DAY_ORDER.get(a.dayOfWeek) ?? 99) - (DAY_ORDER.get(b.dayOfWeek) ?? 99)
    || (a.startTime || "99:99").localeCompare(b.startTime || "99:99")
    || a.classLabel.localeCompare(b.classLabel, "fr")
    || a.subjectLabel.localeCompare(b.subjectLabel, "fr")
    || a.teacherDisplayName.localeCompare(b.teacherDisplayName, "fr"));
  return { version: timetable.data().version, rows };
}

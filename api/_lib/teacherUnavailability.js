// Lectures de la base pour les indisponibilités des enseignants (calculs : teacherUnavailabilityRules.js).
import { SINGLE_DATE, coursesInRequest } from "./teacherUnavailabilityRules.js";
import { composePublishedEntries, operationalClassLabel } from "./timetableValidationBundle.js";

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));

/** Indisponibilités d'une seule date, validées. date : seulement ce jour-là. */
export async function readUnavailabilities(db, schoolId, date) {
  const approved = db.collection("teacherAvailabilityRequests").where("schoolId", "==", schoolId).where("recurrence", "==", SINGLE_DATE).where("status", "==", "APPROVED");
  return rowsOf(await (date ? approved.where("requestedDate", "==", date) : approved).get());
}

/** Cours déjà placés dans l'horaire publié sur les heures de la demande. read : lecture dans une transaction, pour décider sur l'horaire du moment. */
export async function publishedCourses({ db, schoolId, request, read = (query) => query.get() }) {
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", request.schoolYearId);
  const rows = async (query) => rowsOf(await read(query));
  const published = await rows(scoped("timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true));
  if (!published.length) return [];
  const [classes, periods, ...entries] = await Promise.all([rows(scoped("classes")), rows(scoped("schedulePeriods")),
    ...published.map((timetable) => rows(scoped("timetableEntries").where("scheduleId", "==", timetable.id)))]);
  const classById = new Map(classes.map((item) => [item.id, item])), startOf = new Map(periods.map((item) => [item.id, item.startTime]));
  return coursesInRequest({ request, periods, entries: composePublishedEntries({ published, classes, entries: entries.flat() }) }).map((entry) => {
    const schoolClass = classById.get(entry.classId);
    return { id: entry.id, time: startOf.get(entry.periodId) ?? "", className: schoolClass ? operationalClassLabel(schoolClass) : "Classe non renseignée" };
  });
}

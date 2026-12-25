// Lectures de la base pour les indisponibilités des enseignants (calculs : teacherUnavailabilityRules.js).
import { SINGLE_DATE, coursesInRequest } from "./teacherUnavailabilityRules.js";
import { composePublishedEntries } from "./timetableValidationBundle.js";

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));

/** Indisponibilités d'une seule date, validées. date : seulement ce jour-là. */
export async function readUnavailabilities(db, schoolId, date) {
  const approved = db.collection("teacherAvailabilityRequests").where("schoolId", "==", schoolId).where("recurrence", "==", SINGLE_DATE).where("status", "==", "APPROVED");
  return rowsOf(await (date ? approved.where("requestedDate", "==", date) : approved).get());
}

/** Nombre de cours déjà placés dans l'horaire publié sur les heures de la demande. */
export async function countPublishedCourses({ db, schoolId, request }) {
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", request.schoolYearId);
  const published = rowsOf(await scoped("timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true).get());
  if (!published.length) return 0;
  const [classes, periods, ...entries] = await Promise.all([scoped("classes").get().then(rowsOf), scoped("schedulePeriods").get().then(rowsOf),
    ...published.map((timetable) => scoped("timetableEntries").where("scheduleId", "==", timetable.id).get().then(rowsOf))]);
  return coursesInRequest({ request, periods, entries: composePublishedEntries({ published, classes, entries: entries.flat() }) }).length;
}

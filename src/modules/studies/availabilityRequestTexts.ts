// Textes des demandes d'indisponibilité (maquette acceptée par Pacifique, 25/12/2026) : les mêmes pour l'enseignant et le Directeur des études.
import { SINGLE_DATE, coursesInRequest, recurrenceOf } from "../../../api/_lib/unavailabilityCourses.js";
import { formatFrenchDay } from "../../utils/frenchDay";
import type { SchedulePeriod, TimetableEntry } from "./studyTypes";
import type { TeacherAvailabilityRequest } from "./teacherAvailabilityRequests";

type When = Pick<TeacherAvailabilityRequest, "requestedDate" | "requestType" | "recurrence" | "startTime" | "endTime">;
export type RequestCourse = { id: string; classId: string; time: string; className: string; subject: string };

export const isSingleDate = (request: Pick<TeacherAvailabilityRequest, "recurrence">) => recurrenceOf(request) === SINGLE_DATE;
const weekday = (date: string) => ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][new Date(`${date}T12:00:00Z`).getUTCDay()];
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const requestHours = (request: When) => (request.requestType === "FULL_DAY" ? "journée complète" : `${request.startTime} à ${request.endTime}`);
/** « Mardi 12/01/2027 » ou « Chaque mardi ». */
export const requestDay = (request: When) => (isSingleDate(request) ? `${capital(weekday(request.requestedDate))} ${formatFrenchDay(request.requestedDate)}` : `Chaque ${weekday(request.requestedDate)}`);
export const requestKind = (request: When) => (isSingleDate(request) ? "Une seule date" : "Chaque semaine");

/** « Une seule date · mardi 12/01/2027 » ou « Chaque semaine · le mardi ». */
export const requestLine = (request: When) => `${requestKind(request)} · ${isSingleDate(request) ? `${weekday(request.requestedDate)} ${formatFrenchDay(request.requestedDate)}` : `le ${weekday(request.requestedDate)}`}`;

/** Cours publiés touchés par la demande, dans l'ordre de la journée. */
export function requestCourses({ request, entries, periods, className, subject }: {
  request: When & { teacherId: string }; entries: TimetableEntry[]; periods: SchedulePeriod[]; className: (entry: TimetableEntry) => string; subject: (entry: TimetableEntry) => string;
}): RequestCourse[] {
  const start = new Map(periods.map((period) => [period.id, period.startTime]));
  return coursesInRequest({ request, entries, periods })
    .map((entry) => ({ id: entry.id, classId: entry.classId, time: start.get(entry.periodId) ?? "", className: className(entry), subject: subject(entry) }))
    .sort((left, right) => left.time.localeCompare(right.time) || left.className.localeCompare(right.className, "fr"));
}
const listed = (courses: RequestCourse[]) => {
  const items = courses.map((course) => `${course.time}, ${course.className}`);
  return items.length > 1 ? `${items.slice(0, -1).join(" ; ")} et ${items.at(-1)}` : items[0] ?? "";
};
const others = (request: When) => (request.requestType === "FULL_DAY" ? "" : " Vos autres cours restent normaux.");

/** Dans le formulaire, avant l'envoi. "" tant que la date ou les heures manquent. */
export function previewText(request: When, courses: RequestCourse[]) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(request.requestedDate) || (request.requestType === "TIME_RANGE" && !(request.startTime && request.endTime && request.startTime < request.endTime))) return "";
  if (!isSingleDate(request)) return `Chaque ${weekday(request.requestedDate)}, ${request.requestType === "FULL_DAY" ? "journée complète" : `de ${requestHours(request)}`}. Sert à construire l’horaire ; l’horaire publié ne change pas.`;
  return courses.length ? `Si la demande est validée, vous n’êtes pas attendu à ${courses.length} cours : ${listed(courses)}.${others(request)}` : "Aucun de vos cours publiés n’est à ces heures.";
}

/** Effet sur l'horaire de l'enseignant, selon la décision. */
export function effectText(request: When & Pick<TeacherAvailabilityRequest, "status">, courses: RequestCourse[]) {
  if (request.status === "PENDING") return "Rien ne change : vous êtes encore attendu à vos cours.";
  if (request.status === "REJECTED") return "Votre horaire reste normal.";
  if (!isSingleDate(request)) return "Sert à construire le prochain horaire. L’horaire publié ne change pas.";
  return courses.length ? `Vous n’êtes pas attendu à : ${listed(courses)}.${others(request)}` : "Aucun de vos cours publiés n’est à ces heures.";
}

/** Pour le Directeur des études : classes à remplacer, ou cours déjà placés. */
export function directorNotice(request: When, courses: RequestCourse[]) {
  if (isSingleDate(request)) {
    const classes = new Set(courses.map((course) => course.classId)).size;
    return classes ? `${classes} classe${classes > 1 ? "s" : ""} à remplacer ce jour-là` : "Aucune classe à remplacer : aucun cours publié à ces heures.";
  }
  if (!courses.length) return "Aucun cours n’est placé à ces heures dans l’horaire publié.";
  return courses.length > 1
    ? `Attention : ${courses.length} cours sont déjà placés à ces heures. Déplacez-les d’abord dans l’horaire pour pouvoir valider, ou refusez la demande.`
    : "Attention : 1 cours est déjà placé à cette heure. Déplacez-le d’abord dans l’horaire pour pouvoir valider, ou refusez la demande.";
}

/** « Validée par Kasongo Marie, Directeur des études, le 24/12/2026 » ; sans nom pour les anciennes décisions. */
export function reviewedByText(request: Pick<TeacherAvailabilityRequest, "status" | "reviewedAt" | "reviewedByName" | "reviewedByFunction">, timeZone?: string) {
  if (request.status === "PENDING" || !request.reviewedAt) return "";
  const word = request.status === "APPROVED" ? "Validée" : "Refusée";
  const day = new Intl.DateTimeFormat("fr-FR", { timeZone: timeZone || "Africa/Kinshasa", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(request.reviewedAt));
  return request.reviewedByName ? `${word} par ${[request.reviewedByName, request.reviewedByFunction].filter(Boolean).join(", ")}, le ${day}` : `${word} le ${day}`;
}

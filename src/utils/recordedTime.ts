import { historyDay } from "./auditLabels";

/** Moment d'enregistrement, seulement si l'heure est connue : un jour seul (« 2026-12-08 ») n'a pas d'heure. */
function recordedMoment(value: string | undefined | null) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** « 14:23 », ou « — » quand aucune heure n'est connue : jamais une heure inventée. */
export function recordedHour(createdAt: string | undefined | null) {
  return recordedMoment(createdAt)?.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) ?? "—";
}

/** « 08/12/2026 14:23 » à partir de l'enregistrement ; sinon le jour de l'opération seul, « 08/12/2026 ». */
export function recordedDateTime(createdAt: string | undefined | null, day: string) {
  return recordedMoment(createdAt)?.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) ?? historyDay(day);
}

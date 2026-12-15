import type { SchedulePeriod, TimetableEntry } from "./studyTypes";

/**
 * Heures réservées, sens 2 (15/12/2026) : la Direction des études peut changer l'heure d'une période déjà utilisée.
 * L'ancienne heure est gardée dans la période elle-même, pour chaque horaire déjà publié (`publishedHours`, écrit
 * par le serveur au moment du changement). Aucun horaire publié n'est réécrit ; le suivant prend la nouvelle heure.
 * Sans changement, `publishedHours` est absent : rien ne change.
 */
type HoursOwner = { startTime: string; endTime: string; publishedHours?: SchedulePeriod["publishedHours"] };

/** La période, avec l'heure qu'elle avait dans cet horaire publié. */
export function periodForSchedule<T extends HoursOwner>(period: T, scheduleId: string | undefined): T {
  const kept = scheduleId && period.publishedHours && Object.prototype.hasOwnProperty.call(period.publishedHours, scheduleId) ? period.publishedHours[scheduleId] : undefined;
  return kept ? { ...period, startTime: kept.startTime, endTime: kept.endTime } : period;
}

export function periodsForSchedule<T extends HoursOwner>(periods: T[], scheduleId: string | undefined): T[] {
  return periods.some((item) => item.publishedHours) ? periods.map((item) => periodForSchedule(item, scheduleId)) : periods;
}

/**
 * Créneaux de plusieurs horaires publiés à la fois (école et sections) : un créneau dont l'heure a été gardée pointe
 * vers une copie de sa période à l'ancienne heure. Les écrans qui cherchent l'heure par la période restent inchangés.
 */
export function withPublishedHours(entries: TimetableEntry[], periods: SchedulePeriod[]): { entries: TimetableEntry[]; periods: SchedulePeriod[] } {
  const byId = new Map(periods.map((item) => [item.id, item]));
  const copies = new Map<string, SchedulePeriod>();
  const pinned = entries.map((entry) => {
    const period = byId.get(entry.periodId);
    const kept = period && periodForSchedule(period, entry.scheduleId);
    if (!kept || kept === period) return entry;
    const id = `${entry.periodId}@${entry.scheduleId}`;
    copies.set(id, { ...kept, id });
    return { ...entry, periodId: id };
  });
  return copies.size ? { entries: pinned, periods: [...periods, ...copies.values()] } : { entries, periods };
}

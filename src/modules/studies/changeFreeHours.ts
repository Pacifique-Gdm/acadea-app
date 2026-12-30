import { STUDY_DAYS, studyDayLabel } from "./studySchedule";
import { misplacedFreeHours, placementTitle, type FreeHourPlacementSetting, type MisplacedFreeHour } from "./freeHourPlacement";
import { className, placeSession, sessionEntries, type CourseSession, type Slot } from "./publishedChange";
import type { ScheduleProblem } from "./scheduleValidation";
import type { TimetableEntry } from "./studyTypes";

const hour = (value: string) => value.replace(":", "\u00a0h\u00a0");
const keyOf = (item: MisplacedFreeHour) => `${item.classId}|${item.dayOfWeek}|${item.periodId}`;

/**
 * Place des heures libres dans la modification (décision de Pacifique, 29/12/2026) : on avertit, on ne bloque jamais.
 * Le calcul est celui du générateur (`misplacedFreeHours`). Seulement ce que les déplacements changent : une heure libre déjà mal
 * placée dans l'horaire publié n'est jamais redite.
 */
export function newMisplacedHours(problem: ScheduleProblem, before: readonly TimetableEntry[], after: readonly TimetableEntry[], setting: FreeHourPlacementSetting | undefined): MisplacedFreeHour[] {
  if (!setting || setting.school === "auto" && !Object.values(setting.sections).some((value) => value && value !== "auto")) return [];
  const already = new Set(misplacedFreeHours(problem, before, setting).map(keyOf));
  return misplacedFreeHours(problem, after, setting).filter((item) => !already.has(keyOf(item)));
}

/** Avertissement sous une place proposée : ce que ce déplacement change, comparé au cours laissé à sa place publiée. */
export function placeFreeHourText(problem: ScheduleProblem, sessions: readonly CourseSession[], session: CourseSession, slot: Slot, setting: FreeHourPlacementSetting | undefined): string | undefined {
  const at = (place?: Slot) => sessionEntries(problem, placeSession(sessions, session.id, place));
  const found = newMisplacedHours(problem, at(session.origin), at(slot), setting);
  if (!found.length) return undefined;
  // Un seul jour, celui de la place : il est déjà écrit au-dessus.
  const sameDay = found.every((item) => item.dayOfWeek === slot.day);
  const places = [...new Set(found.map((item) => `${sameDay ? "" : `${studyDayLabel(item.dayOfWeek).toLocaleLowerCase("fr")} `}à ${hour(item.startTime)}`))];
  return `Heure libre ${places.join(" et ")}, au lieu de «\u00a0${placementTitle(found[0].placement)}\u00a0».`;
}

/** « À savoir » avant la publication : une phrase par classe. */
export function freeHourNotes(problem: ScheduleProblem, before: readonly TimetableEntry[], after: readonly TimetableEntry[], setting: FreeHourPlacementSetting | undefined): { id: string; text: string }[] {
  const byClass = new Map<string, MisplacedFreeHour[]>();
  for (const item of newMisplacedHours(problem, before, after, setting)) byClass.set(item.classId, [...(byClass.get(item.classId) ?? []), item]);
  return [...byClass].map(([classId, items]) => {
    const places = [...items].sort((left, right) => STUDY_DAYS.indexOf(left.dayOfWeek) - STUDY_DAYS.indexOf(right.dayOfWeek)).map((item) => `le ${studyDayLabel(item.dayOfWeek).toLocaleLowerCase("fr")} à ${hour(item.startTime)}`);
    return { id: `heure-libre|${classId}`, text: `${className(problem, classId)}\u00a0: heure libre ${places.join(", ")}. Votre choix est «\u00a0${placementTitle(items[0].placement)}\u00a0». Vous pouvez quand même publier.` };
  });
}

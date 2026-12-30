import type { Timetable } from "./studyTypes";
import { activePublishedTimetables, groupMembers, scopeSections, timetableGroup, timetableInScope, timetableSection, type TimetableScope } from "./sectionTimetable";

/** Un horaire publié que l'école suit : son numéro, et pour qui il vaut. */
export type PublishedNow = { version: number; label: string };
const WHOLE_SCHOOL = "toute l’école";

/**
 * Horaires suivis aujourd'hui par les classes du choix affiché (Pacifique, 30/12/2026). Même calcul que le serveur :
 * publier pour toute l'école remplace toutes les publications ; publier pour une section (ou CTEB + Secondaire) remplace les siennes.
 * Une section sans horaire publié à elle suit celui de toute l'école, qui reste publié pour les autres.
 */
export function publishedNow(timetables: readonly Timetable[], scope?: TimetableScope): PublishedNow[] {
  const active = activePublishedTimetables(timetables);
  const whole = active.filter((item) => timetableInScope(item));
  const sections = scopeSections(scope);
  const own = active.filter((item) => { const section = timetableSection(item); return section && (!scope || sections.includes(section)); });
  const covered = sections.every((section) => own.some((item) => timetableSection(item) === section));
  const shown = !scope || !covered ? [...whole, ...own] : own;
  return shown.flatMap((item) => {
    const section = timetableSection(item);
    if (!section) return [{ version: item.version, label: WHOLE_SCHOOL }];
    const members = timetableGroup(item) ? groupMembers(own, item) : [];
    if (members.length < 2) return [{ version: item.version, label: section }];
    return members[0].id === item.id ? [{ version: item.version, label: "CTEB + Secondaire" }] : [];
  });
}

/** « la version 5 (CTEB + Secondaire) » ; sans parenthèses quand toute l'école suit un seul horaire et que l'écran montre toute l'école. */
function versionsText(items: readonly PublishedNow[], scope?: TimetableScope) {
  const alone = !scope && items.length === 1 && items[0].label === WHOLE_SCHOOL;
  const texts = items.map((item) => `la version\u00a0${item.version}${alone ? "" : ` (${item.label.replace(" +", "\u00a0+").replace("toute ", "toute\u00a0")})`}`);
  return texts.length < 2 ? texts.join("") : `${texts.slice(0, -1).join(", ")} et ${texts[texts.length - 1]}`;
}

/** Au-dessus de la liste des versions ; rien si aucun horaire n'est publié. */
export function publishedNowText(items: readonly PublishedNow[], scope?: TimetableScope) {
  return items.length ? `L’école suit actuellement ${versionsText(items, scope)}.` : "";
}

/** Avant de publier : ce que l'école suit, et ce qui le remplacera tout de suite. */
export function replacementText(items: readonly PublishedNow[], version: number, scope?: TimetableScope) {
  return `L’école suit ${versionsText(items, scope)}. Si vous publiez la version\u00a0${version}, elle ${items.length > 1 ? "les" : "la"} remplacera immédiatement pour toutes les classes concernées.`;
}

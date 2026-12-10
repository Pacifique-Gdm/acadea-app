import { DAY_LABELS } from "./studySchedule";
import type { StudyAiInterpretation } from "./studyAssistant";

/** Textes français des codes rendus par l'assistant : aucun code anglais à l'écran. */
const INTENTS: Record<StudyAiInterpretation["intent"], string> = {
  EXPLAIN_SCHEDULE: "expliquer l’horaire",
  EXPLAIN_CONFLICT: "expliquer les conflits",
  REOPTIMIZE_TEACHER: "réorganiser les cours d’un enseignant",
  REOPTIMIZE_CLASS: "réorganiser les cours d’une classe",
  APPLY_AVAILABILITY_CONSTRAINT: "tenir compte d’une absence",
  PREFER_SUBJECT_TIME: "choisir un meilleur moment pour un cours",
  MINIMIZE_CHANGES: "changer le moins de cours possible",
  SUMMARIZE_SCHEDULE: "résumer l’horaire",
  CHECK_FEASIBILITY: "vérifier si c’est possible",
  NEEDS_CLARIFICATION: "à préciser",
};
const RULES: Record<StudyAiInterpretation["constraints"][number]["type"] | StudyAiInterpretation["preferences"][number]["type"], string> = {
  UNAVAILABLE_DAY: "absent toute la journée",
  UNAVAILABLE_AFTER: "absent après une certaine heure",
  PREFER_MORNING: "plutôt le matin",
  REDUCE_GAPS: "réduire les trous",
  DISTRIBUTE_SUBJECT: "répartir le cours sur la semaine",
  MINIMIZE_CHANGES: "changer le moins de cours possible",
};
const DAYS = Object.fromEntries(Object.entries({ ...DAY_LABELS, sunday: "Dimanche" }).map(([day, label]) => [day, label.toLowerCase()]));
const CODES: Record<string, string> = {
  ...RULES, ...INTENTS, ...Object.fromEntries(Object.entries(DAYS).map(([day, label]) => [day.toUpperCase(), label])),
  DRAFT: "brouillon", GENERATED: "généré", VALIDATED: "validé", PUBLISHED: "publié", ARCHIVED: "archivé", NONE: "aucun",
};
const CODE = new RegExp(`\\b(?:${Object.keys(CODES).sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");

const FRENCH_DAYS = new Set(Object.values(DAYS));
/** Seuls les 7 jours s'affichent ; un autre texte (« mercredi Dɛn? ») n'est jamais montré (essai du 9/12/2026). */
const dayLabel = (value: string) => { const text = value.trim().toLowerCase(); return DAYS[text] ?? (FRENCH_DAYS.has(text) ? text : ""); };
const timeLabel = (value: string) => value.trim().replace(/^0?(\d{1,2})\s*[:h]\s*(\d{2})?.*$/i, (_match, hour: string, minutes?: string) => `${hour} h${minutes && minutes !== "00" ? ` ${minutes}` : ""}`);

export const studyIntentLabel = (intent: StudyAiInterpretation["intent"]) => INTENTS[intent];
export const studyPreferenceLabel = ({ type }: { type: keyof typeof RULES }) => RULES[type] ?? "autre souhait";
export function studyConstraintLabel({ type, dayOfWeek, time }: StudyAiInterpretation["constraints"][number]) {
  const label = dayOfWeek ? dayLabel(dayOfWeek) : "";
  const day = label ? ` le ${label}` : "";
  if (type === "UNAVAILABLE_AFTER" && time?.trim()) return `absent après ${timeLabel(time)}${day}`;
  return `${RULES[type] ?? "autre règle"}${day}`;
}
/** Remplace un code que l'assistant aurait glissé dans sa phrase. */
export const frenchStudyText = (text: string) => text.replace(CODE, (code) => CODES[code.toUpperCase()] ?? code);

import type { OfflineContext, OfflineStudent } from "../services/offlineContext";
import type { SchoolSection } from "../types";
import { createClassSectionResolver } from "./classSection.js";

const names = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
export function sortedOfflineStudents(students: readonly OfflineStudent[]) {
  return [...students].sort((a, b) => names.compare(a.name.trim().replace(/\s+/g, " "), b.name.trim().replace(/\s+/g, " ")) || a.id.localeCompare(b.id));
}

/** A fee document is the canonical obligation identity, never its display label.
 * Old caches lack applicability metadata and must be refreshed, not guessed. */
export function offlineFeeChoices(context: OfflineContext | null, studentId: string) {
  const student = context?.students.find((item) => item.id === studentId);
  if (!context || !student?.feeTypeIds) return [];
  const permitted = new Set(student.feeTypeIds);
  const rows = context.fees.filter((fee) => permitted.has(fee.id));
  const unique = new Map<string, typeof rows[number]>();
  const ambiguous = new Set<string>();
  for (const fee of rows) {
    const previous = unique.get(fee.id);
    if (previous && (previous.currency !== fee.currency || previous.amount !== fee.amount)) ambiguous.add(fee.id);
    else unique.set(fee.id, fee);
  }
  return [...unique.values()].filter((fee) => !ambiguous.has(fee.id));
}

export function offlineEnrollmentClasses(context: OfflineContext | null) {
  return context?.classes.filter((item) => item.operational === true) ?? [];
}

const ALL_SECTIONS: readonly SchoolSection[] = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

/** Section de la classe choisie hors connexion, par la règle unique des classes ; undefined = à demander. */
export function offlineEnrollmentSection(context: OfflineContext | null, classId: string): SchoolSection | undefined {
  return context && classId ? createClassSectionResolver({ classes: context.classes })(classId) : undefined;
}

/** Sections à proposer : celles de l'école ; anciennes références locales sans cette liste : les quatre. */
export function offlineSectionChoices(context: OfflineContext | null): readonly SchoolSection[] {
  const known = ALL_SECTIONS.filter((section) => context?.sections?.includes(section));
  return known.length ? known : ALL_SECTIONS;
}

/** Inscription gardée sur l'appareil, en clair pour pouvoir la relire et la ressaisir. */
export function offlineEnrollmentSummary(payload: unknown): { name: string; details: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const row = payload as Record<string, unknown>;
  const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const name = [row.nom, row.postnom, row.prenom].map(text).filter(Boolean).join(" ");
  if (!name) return null;
  const birth = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(row.birthDate));
  const details = [[text(row.className), text(row.option)].filter(Boolean).join(" "), text(row.section),
    row.sexe === "M" ? "Masculin" : row.sexe === "F" ? "Féminin" : "", birth ? `Naissance : ${birth[3]}/${birth[2]}/${birth[1]}` : ""]
    .filter(Boolean).join(" · ");
  return { name, details };
}

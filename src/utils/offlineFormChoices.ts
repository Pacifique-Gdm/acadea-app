import type { OfflineContext, OfflineStudent } from "../services/offlineContext";
import type { SchoolSection } from "../types";
import { knownStudentSection } from "./studentSectionRequired.js";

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

/** 14/12/2026 (lot 1.74.9) : section certaine de la classe choisie hors connexion, sinon undefined (jamais « Primaire »
 * d'office) ; l'écran demande alors la section de l'élève. */
export function offlineEnrollmentSection(context: OfflineContext | null, classId: string): SchoolSection | undefined {
  const selected = context?.classes.find((item) => item.id === classId);
  if (!context || !selected) return undefined;
  const parent = selected.parentClassId ? context.classes.find((item) => item.id === selected.parentClassId) : selected;
  return knownStudentSection({ className: parent?.name ?? selected.name, classRecord: selected, classes: context.classes });
}

export const OFFLINE_SECTION_CHOICES: readonly SchoolSection[] = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

/** Nom de l'élève d'une inscription hors connexion, pour la liste des opérations locales. */
export function offlineEnrollmentStudentName(payload: unknown): string {
  const row = (payload ?? {}) as { nom?: unknown; postnom?: unknown; prenom?: unknown };
  return [row.nom, row.postnom, row.prenom].filter((value): value is string => typeof value === "string" && value.trim() !== "").map((value) => value.trim()).join(" ");
}

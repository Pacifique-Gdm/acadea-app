// 16/12/2026 (Pacifique) : filtres des Élèves des Conseillers, comme ailleurs dans Acadéa :
// une liste « Classe / Section / Option », puis une liste « Valeur » qui dépend du premier choix.
// Affichage seulement : la liste vient du serveur, déjà limitée aux sections du conseiller, sans aucune donnée d'argent.
import type { AdvisorStudent } from "./advisorService";

export type AdvisorStudentFilterKind = "class" | "section" | "option";
export type AdvisorStudentFilter = { kind: AdvisorStudentFilterKind; value: string };

export const advisorStudentFilterKinds: ReadonlyArray<readonly [AdvisorStudentFilterKind, string]> = [
  ["class", "Classe"],
  ["section", "Section"],
  ["option", "Option"],
];

const fieldOf = (student: AdvisorStudent, kind: AdvisorStudentFilterKind) =>
  (kind === "class" ? student.className : kind === "section" ? student.section : student.option ?? "").trim();

/** Valeurs proposées pour le filtre choisi : sans doublon, sans vide, dans l'ordre naturel (« 2e » avant « 10e »). */
export function advisorStudentFilterChoices(students: readonly AdvisorStudent[], kind: AdvisorStudentFilterKind) {
  return [...new Set(students.map((student) => fieldOf(student, kind)).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "fr", { numeric: true, sensitivity: "base" }));
}

/** Texte de la première ligne de « Valeur » (tout afficher). Court sur téléphone, pour se lire en entier. */
export function advisorStudentAllLabel(kind: AdvisorStudentFilterKind, short = false, empty = false) {
  if (empty) return kind === "option" ? "Aucune option" : kind === "section" ? "Aucune section" : "Aucune classe";
  if (short) return kind === "class" ? "Classes" : kind === "section" ? "Sections" : "Options";
  return kind === "class" ? "Toutes les classes" : kind === "section" ? "Toutes les sections" : "Toutes les options";
}

export function applyAdvisorStudentFilter(students: readonly AdvisorStudent[], filter: AdvisorStudentFilter) {
  if (!filter.value) return [...students];
  return students.filter((student) => fieldOf(student, filter.kind) === filter.value);
}

/** Ligne « Filtres appliqués » du PDF. */
export function advisorStudentFilterSummary(filter: AdvisorStudentFilter, search: string) {
  const kind = advisorStudentFilterKinds.find(([key]) => key === filter.kind)?.[1] ?? "Classe";
  const parts = [filter.value ? `${kind} : ${filter.value}` : advisorStudentAllLabel(filter.kind)];
  if (search.trim()) parts.push(`Recherche : ${search.trim()}`);
  return parts;
}

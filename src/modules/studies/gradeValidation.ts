// Validation des cotes par le titulaire de la classe (accord de Pacifique, 15/12/2026), par le serveur.
// Sans titulaire ou sans sa validation, le serveur refuse la publication.
import { resolveApiUrl } from "../../config/apiUrl";
import { getCurrentFirebaseIdToken } from "../../services/auth";
import type { ConsolidatedClassReport } from "../teacher/consolidatedGrades";

export type GradeValidationState = {
  validated: boolean;
  /** Validée, mais des cotes ont changé depuis : nouvelle validation nécessaire. */
  stale: boolean;
  fingerprint: string;
  validatedAt?: string;
  validatedByName?: string;
  /** Classe sans titulaire : validée par le Directeur ou le Préfet. */
  withoutTitular?: boolean;
};
export type GradePeriodCourses = { courses: Array<{ name: string; teacherName: string; encoded: boolean }>; canValidate: boolean };
export type TitularValidationStatus = {
  /** Absent : le Directeur de la section ou le Préfet valide à sa place. */
  titular: { name: string } | null;
  /** Maternelle et Primaire : l'enseignant de la classe est titulaire d'office. */
  singleTeacher?: boolean;
  validations: Partial<Record<string, GradeValidationState>>;
  /** Absent pour la Direction des études quand la classe a un titulaire. */
  periods?: Partial<Record<string, GradePeriodCourses>>;
};
export type TitularClass = { id: string; name: string; section: string | null; designated: boolean };
export type ClassPublicationStatus = {
  id: string;
  titular: { name: string } | null;
  validated: boolean;
  validatedAt?: string;
  withoutTitular?: boolean;
  validatedByName?: string;
  publication?: { publicationId: string; publishedAt: string; publishedByName?: string; publishedByFunction?: string };
  /** Matières où aucune cote n'est encodée pour la période. */
  emptySubjectIds: string[];
};

async function request<T>(body: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<T> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetcher(resolveApiUrl("/api/manage-teacher-grading"), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(payload.error ?? "Validation des cotes indisponible.");
  return payload;
}

type Year = { schoolId: string; schoolYearId: string };
type YearClass = Year & { classId: string };

// Enseignant titulaire
export const loadTitularClasses = (input: Year, fetcher?: typeof fetch) =>
  request<{ classes: TitularClass[] }>({ action: "grades-validation-classes", ...input }, fetcher);
export const loadGradeValidationStatus = (schoolId: string, schoolYearId: string, classId: string, fetcher?: typeof fetch) =>
  request<TitularValidationStatus>({ action: "grades-validation-status", schoolId, schoolYearId, classId }, fetcher);
export const loadTitularReport = (input: YearClass, fetcher?: typeof fetch) =>
  request<{ report: ConsolidatedClassReport }>({ action: "grades-validation-report", ...input }, fetcher);
export const validateGrades = (input: YearClass & { slot: string; expectedFingerprint: string }, fetcher?: typeof fetch) =>
  request<{ ok: true; validated: true; validatedAt: string }>({ action: "grades-validation-validate", ...input }, fetcher);
export const cancelGradeValidation = (input: YearClass & { slot: string }, fetcher?: typeof fetch) =>
  request<{ ok: true; validated: false }>({ action: "grades-validation-cancel", ...input }, fetcher);

// Direction des études (Préfet ou Directeur)
export const loadClassesStatus = (input: Year & { slot: string; classIds: string[] }, fetcher?: typeof fetch) =>
  request<{ classes: ClassPublicationStatus[] }>({ action: "grades-classes-status", ...input }, fetcher);
export const loadTitularCandidates = (input: YearClass, fetcher?: typeof fetch) =>
  request<{ candidates: Array<{ id: string; name: string }> }>({ action: "grades-titular-candidates", ...input }, fetcher);
export const designateTitular = (input: YearClass & { teacherId: string }, fetcher?: typeof fetch) =>
  request<{ ok: true; titular: { name: string } }>({ action: "grades-titular-set", ...input }, fetcher);

/** Texte de l'état pour une période. */
export function validationLabel(state: Pick<GradeValidationState, "validated" | "stale"> & Partial<GradeValidationState> | undefined) {
  if (state?.validated) return "Validé";
  if (state?.stale) return "Cotes modifiées depuis la validation : à valider de nouveau";
  return "À valider";
}

/** « Il manque 2 cours : Anglais et Chimie. » */
export function missingCoursesText(names: string[]) {
  if (names.length === 1) return `Il manque 1 cours : ${names[0]}.`;
  return `Il manque ${names.length} cours : ${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}.`;
}

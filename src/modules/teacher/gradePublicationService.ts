import { resolveApiUrl } from "../../config/apiUrl";
import { getCurrentFirebaseIdToken } from "../../services/auth";
import type { ConsolidatedClassReport } from "./consolidatedGrades";
import type { EditableGradingSlot } from "./teacherGrading";

export type PublicationComparison = "gte" | "lt";
export type PublicationCriteria = {
  slot: EditableGradingSlot;
  percentage?: { operator: PublicationComparison; value: number };
  fee?: { feeTypeId: string; operator: PublicationComparison; amountMinor: number };
};
export type PublishedIndividualResult = {
  id: string;
  studentId: string;
  studentName: string;
  schoolYearId: string;
  className: string;
  yearName: string;
  slot: EditableGradingSlot;
  publishedAt: string;
  result: {
    courses: Array<{ classId: string; subjectId: string; name: string; score: number | null; maximum: number | null; status: "graded" | "not_graded" | "absent" }>;
    percentage: number;
    rank: number;
  };
};
export type PublishedChild = { studentId: string; studentName: string; className: string; publications: Array<{ slot: EditableGradingSlot; publicationId: string; publishedAt: string }> };

/** Refus du serveur ; `reason` distingue « déjà publié par une autre personne » des autres refus. */
export class GradeRequestError extends Error {
  readonly reason?: string;
  constructor(message: string, reason?: string) { super(message); this.reason = reason; }
}

async function request<T>(body: Record<string, unknown>): Promise<T> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-teacher-grading"), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const payload = await response.json() as { error?: string; code?: string } & T;
  if (!response.ok) throw new GradeRequestError(payload.error ?? "Publication des cotes indisponible.", payload.code);
  return payload;
}

export const loadGradePublicationOptions = (schoolId: string, schoolYearId: string, classId: string) =>
  request<{ currency: "USD" | "CDF"; feeTypes: Array<{ id: string; name: string }>; publications?: Partial<Record<string, LatestGradePublication>>; history?: GradePublicationHistoryItem[]; titular?: { name: string } | null; validations?: Partial<Record<string, GradePublicationValidation>> }>({ action: "grades-options", schoolId, schoolYearId, classId });
/** Validation du titulaire pour une période. */
export type GradePublicationValidation = { validated: boolean; stale: boolean; validatedAt?: string; withoutTitular?: boolean; validatedByName?: string };
/** Dernière publication encore en place pour une période (auteur : nom, fonction, date). `own` : faite par ce compte. */
export type LatestGradePublication = { publicationId: string; publishedAt: string; publishedByName?: string; publishedByFunction?: string; own?: boolean };
export type GradePublicationHistoryItem = Omit<LatestGradePublication, "own"> & { slot: string; withdrawn: boolean };
export const loadDirectorConsolidatedReport = (schoolId: string, schoolYearId: string, classId: string) =>
  request<{ report: ConsolidatedClassReport }>({ action: "grades-report", schoolId, schoolYearId, classId });
export const publishGrades = (input: { schoolId: string; schoolYearId: string; classId: string; requestId: string; expectedPublicationId?: string | null; republish?: boolean } & PublicationCriteria) =>
  request<{ ok: true; publicationId: string; publishedCount: number; notificationCount: number; repeated: boolean }>({ action: "grades-publish", ...input });
export const withdrawGradePublication = (schoolId: string, schoolYearId: string, publicationId: string) =>
  request<{ ok: true; withdrawn?: true }>({ action: "grades-withdraw", schoolId, schoolYearId, publicationId });
export const listParentPublishedGrades = (schoolId: string, schoolYearId: string) =>
  request<{ children: PublishedChild[] }>({ action: "grades-parent-list", schoolId, schoolYearId });
export const readParentPublishedGrade = (schoolId: string, schoolYearId: string, studentId: string, slot: EditableGradingSlot) =>
  request<{ result: PublishedIndividualResult }>({ action: "grades-parent-read", schoolId, schoolYearId, studentId, slot });

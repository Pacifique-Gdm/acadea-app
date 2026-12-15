import type { SchoolClassRecord, Student } from "../../src/types";
import type { ArchivedStudentsImportStatus } from "../../src/services/provisioning";
export const ARCHIVED_IMPORT_CHUNK_SIZE: number;
export const ARCHIVED_IMPORT_CONFIRMATION: string;
export const YEAR_PASSAGE_CONFIRMATION: string;
export const TERMINAL_REENROLLMENT_CONFIRMATION: string;
export const TERMINAL_COMPLETION_CONFIRMATION: string;
export function mappedAssignmentScope(item: Record<string, unknown>, classIds: Map<string, string>, alreadyMapped?: boolean): Record<string, unknown>;
export function configuredSections(school: Record<string, unknown>, classes: Array<Record<string, unknown>>): Set<string>;
export function importedStudentDocument(source: Student, schoolId: string, yearId: string, classes: SchoolClassRecord[], school?: Record<string, unknown>): Student | undefined;
export function importArchivedStudents(input: {
  db: unknown; caller: { uid: string; role?: string; schoolId?: string }; body: Record<string, unknown>;
}): Promise<ArchivedStudentsImportStatus>;
export function consultYearPassages(input: {
  db: unknown; caller: { uid: string; role?: string; schoolId?: string }; body: Record<string, unknown>;
}): Promise<{ passages: import("../../src/services/provisioning").YearPassageRecord[] }>;
export function reenrollTerminalStudent(input: {
  db: unknown; caller: { uid: string; role?: string; schoolId?: string }; body: Record<string, unknown>;
}): Promise<Record<string, unknown>>;
export function examPendingId(schoolId: string, schoolYearId: string, sourceStudentId: string): string;
export const EXAM_PENDING_DECISIONS: readonly ["passed", "resume"];
export function resolveExamPending(input: {
  db: unknown; caller: { uid: string; role?: string; schoolId?: string }; body: Record<string, unknown>;
}): Promise<{ status: "passed" | "resumed"; pendingId: string; sourceStudentId: string; targetStudentId?: string; schoolYearId: string }>;
export declare function classMaps(sourceClasses: Record<string, unknown>[], targetClasses: Record<string, unknown>[], schoolId: string, yearId: string): { ids: Map<string, string>; payloads: { collection: string; id: string; payload: Record<string, unknown>; source: Record<string, unknown> }[]; planned: Record<string, unknown>[] };

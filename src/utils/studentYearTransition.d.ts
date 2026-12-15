import type { SchoolClass, SchoolSection, SchoolYear, Student } from "../types";
export const CLASSES: SchoolClass[];
export const ANNUAL_TRANSITION_RESULTS: Readonly<{
  PROMOTED: "PROMOTED";
  TERMINAL_EXIT: "TERMINAL_EXIT";
  SCHOOL_CYCLE_EXIT: "SCHOOL_CYCLE_EXIT";
  SKIPPED_INACTIVE: "SKIPPED_INACTIVE";
}>;
export function normalizeAnnualClassName(value: unknown): string;
export function canonicalAnnualClassName(value: unknown): SchoolClass | undefined;
export function isImmediatelyPreviousArchivedYear(sourceYear: SchoolYear | undefined, activeYear: SchoolYear | undefined): boolean;
export function canonicalClassNameFromRecordId(value: unknown): SchoolClass | undefined;
export function operationalClassOptionKey(item: { id?: string; classOptionKey?: string; subClassLabel?: string } | null | undefined): string | undefined;
export function operationalBaseClassId(item: { id: string; parentClassId?: string; classOptionKey?: string; subClassLabel?: string }): string;
export function getClassSection(className: SchoolClass): SchoolSection;
export function isEligibleForAnnualTransition(student: Partial<Student> & { active?: boolean; archivedAt?: string }): boolean;
export function annualStudentTransition(student: Omit<Partial<Student>, "className"> & { className?: string; active?: boolean; archivedAt?: string }, targetClassAvailable?: boolean): {
  result: "PROMOTED" | "TERMINAL_EXIT" | "SCHOOL_CYCLE_EXIT" | "SKIPPED_INACTIVE" | "INVALID_CLASS";
  sourceClassName?: SchoolClass;
  className?: SchoolClass;
  option?: string;
  promoted?: boolean;
  transition?: "maternelle-primaire" | "primaire-cteb" | "cteb-humanites";
  optionPending?: boolean;
};
export function promoteStudentForNewYear(student: Student): {
  className: SchoolClass; option?: string; promoted: boolean;
  transition?: "maternelle-primaire" | "primaire-cteb" | "cteb-humanites"; optionPending: boolean;
  result?: string;
};
export function studentForPersistence<T>(value: T): T;
export function studentImportKey(student: Pick<Student, "matricule" | "nom" | "postnom" | "prenom" | "birthDate">): string;
export const ANNUAL_EXIT_KINDS: Readonly<{
  FINALIST: "finalist";
  MISSING_CLASS: "missing-class";
  MISSING_OPTION: "missing-option";
  MISSING_CYCLE: "missing-cycle";
  EXAM_PENDING: "exam-pending";
}>;
export const EXAM_PENDING_REASON: string;
export function annualExitReason(kind: "finalist" | "missing-class" | "missing-option" | "missing-cycle" | "exam-pending", section?: string): {
  exitReason: "Fin de scolarité" | "Autre";
  exitReasonDetails: string;
};

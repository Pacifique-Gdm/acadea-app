import type { SchoolClassRecord, SchoolSection, Student } from "../types";
import type { EnrolledStudentClassReference } from "../services/schoolSubclasses";

export type OperationalClass = SchoolClassRecord & { section?: SchoolSection; option?: string };
export declare function normalizedClassName(value: string): string;
export declare function schoolClassRecordId(schoolId: string, schoolYearId: string, name: string): string;
export declare function schoolClassOptionKey(parentClassId: string, option: string): string;
export declare function operationalSchoolClasses<T extends OperationalClass>(classes: readonly T[], schoolId: string, schoolYearId: string, allowedSections?: readonly SchoolSection[]): T[];
export declare function canonicalOperationalClasses(classes: readonly SchoolClassRecord[], students: readonly Student[], schoolId: string, schoolYearId: string, allowedSections?: readonly SchoolSection[]): OperationalClass[];
export declare function studentBelongsToOperationalClass(student: EnrolledStudentClassReference & { classOptionKey?: string; option?: string }, schoolClass: OperationalClass): boolean;
export declare function withoutSubdividedClasses<T extends OperationalClass>(classes: readonly T[], records?: readonly OperationalClass[], students?: readonly Pick<Student, "schoolId" | "schoolYearId" | "classId" | "subClassId" | "classOptionKey">[]): T[];
export declare function openClassCount(classes: readonly OperationalClass[], students: readonly Student[]): { total: number; empty: number };
export declare function emptyClassesLabel(empty: number): string;

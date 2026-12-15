type Course = { classId: string; teacherId: string; active: boolean; targetOptionIds?: string[] };
type TitularClassRecord = { id: string; parentClassId?: string; classOptionKey?: string; subClassLabel?: string };
export declare function singleTeacherSection(section: string | null | undefined): boolean;
export declare function assignmentCoversClass(assignment: Course | undefined, schoolClass: TitularClassRecord | undefined): boolean;
export declare function resolveClassTitular(input: {
  schoolClass: TitularClassRecord; section: string | undefined;
  titulars: ReadonlyArray<{ classId: string; teacherId: string; active: boolean }>;
  assignments: readonly Course[]; activeTeacherIds: ReadonlySet<string>;
}): { teacherId: string; designated: boolean } | undefined;

type PlacementClass = { id: string; schoolId?: string; schoolYearId?: string; name?: string; parentClassId?: string; classOptionKey?: string; option?: string; subClassLabel?: string; active?: boolean; section?: string };
type PlacementStudent = { id?: string; schoolId?: string; schoolYearId?: string; className?: string; classId?: string; subClassId?: string; option?: string; classOptionKey?: string; status?: string; deletedAt?: unknown; archivedAt?: unknown; nom?: string; postnom?: string; prenom?: string; section?: string; toPlace?: boolean };

export type StudentPlacementError = { code: "missing-option" | "missing-subclass"; message: string; subclasses: PlacementClass[]; parentClassId?: string };
export type StudentsToPlaceGroup<S> = { key: string; code: StudentPlacementError["code"] | "no-class"; label: string; section: string; parentClassId?: string; subclasses: Array<{ id: string; label: string }>; students: S[] };

export declare function isHumanitiesLevel(className: string | undefined): boolean;
export declare function placementParentClass<C extends PlacementClass>(classes: readonly C[], student: PlacementStudent): C | undefined;
export declare function placementSubclasses<C extends PlacementClass>(classes: readonly C[], parent: PlacementClass | undefined, student: PlacementStudent): C[];
export declare function subclassLetters(subclasses: readonly PlacementClass[]): string;
export declare function placementClassLabel(student: PlacementStudent): string;
export declare function studentPlacementError(classes: readonly PlacementClass[], student: PlacementStudent | undefined | null): StudentPlacementError | null;
export declare function placementChanged(previous: PlacementStudent | undefined | null, next: PlacementStudent | undefined | null): boolean;
export declare function studentsToPlace<S extends PlacementStudent>(classes: readonly PlacementClass[], students: readonly S[], schoolId: string, schoolYearId: string): Array<StudentsToPlaceGroup<S>>;
export declare function officialClassPlacementError(student: PlacementStudent | undefined | null): { code: "unknown-class" | "option-mismatch"; message: string } | null;

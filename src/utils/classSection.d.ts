import type { SchoolSection } from "../types";

type ClassLike = { id?: unknown; section?: unknown; name?: unknown; parentClassId?: unknown } | null | undefined;
type StudentLike = { section?: unknown; className?: unknown; classId?: unknown; subClassId?: unknown; classOptionKey?: unknown; deletedAt?: unknown };

export declare function storedClassSection(value: unknown): SchoolSection | undefined;
export declare function classSectionFromName(name: unknown): SchoolSection | undefined;
export declare function parentClassIdOf(item: ClassLike): string | undefined;
export declare function createClassSectionResolver(input?: { classes?: readonly ClassLike[]; students?: readonly StudentLike[] }): (itemOrId: ClassLike | string) => SchoolSection | undefined;
export declare function resolveClassSectionWithLookup(item: ClassLike, findById: (id: string) => ClassLike | Promise<ClassLike>): Promise<SchoolSection | undefined>;
export declare function classSectionOf(item: ClassLike, parent?: ClassLike): SchoolSection | undefined;
export declare function sectionInScope(scope: readonly string[] | null | undefined, section: string | null | undefined): boolean;

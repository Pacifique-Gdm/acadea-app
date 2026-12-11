import type { SchoolSection } from "../types";

type ClassLike = { section?: unknown; name?: unknown } | null | undefined;

export declare function storedClassSection(value: unknown): SchoolSection | undefined;
export declare function classSectionFromName(name: unknown): SchoolSection | undefined;
export declare function classSectionOf(item: ClassLike, parent?: ClassLike): SchoolSection | undefined;
export declare function sectionInScope(scope: readonly string[] | null | undefined, section: string | null | undefined): boolean;

import type { SchoolSection } from "../types";

type ClassLike = { id?: unknown; section?: unknown; name?: unknown; parentClassId?: unknown; active?: unknown } | null | undefined;

export declare const UNKNOWN_SECTION_CHOICES: string;
export declare function unknownClassSectionMessage(className: unknown): string;
export declare class UnknownClassSectionError extends Error {
  constructor(className?: unknown);
  statusCode: number;
  code: string;
}
export declare function knownSectionFromClassName(className: unknown): SchoolSection | undefined;
export declare function knownStudentSection(input?: { className?: unknown; classRecord?: ClassLike | string; classes?: readonly ClassLike[]; previousSection?: unknown }): SchoolSection | undefined;
export declare function requireKnownStudentSection(input?: { className?: unknown; classRecord?: ClassLike | string; classes?: readonly ClassLike[]; previousSection?: unknown }): SchoolSection;
type NewClassContext = { classes?: readonly ClassLike[]; students?: readonly { section?: unknown; className?: unknown; classId?: unknown; subClassId?: unknown; classOptionKey?: unknown; deletedAt?: unknown }[] };
export declare function knownNewClassSection(item: ClassLike, context?: NewClassContext): SchoolSection | undefined;
export declare function requireNewClassSection(item: ClassLike, context?: NewClassContext): SchoolSection;
export declare function sectionsOfActiveClasses(classes?: readonly ClassLike[]): Set<SchoolSection>;

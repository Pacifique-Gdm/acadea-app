export declare const SECTION_ROLES: readonly string[];
export declare const SECTIONS_REQUIRED_MESSAGE: string;
export declare const NO_SECTION_ASSIGNED_MESSAGE: string;
export declare const NO_SECTION: string;
export declare function isSectionRole(role: unknown): boolean;
export declare function sectionsMissing(required: boolean, values: readonly unknown[] | undefined): boolean;
export declare const NO_SECTION_BLOCKED_ROLES: readonly string[];
export declare function noSectionAssigned(user: { role?: string; section?: string | null; sectionIds?: readonly string[] } | null | undefined): boolean;
export declare function isSectionAccessRole(role: unknown): boolean;

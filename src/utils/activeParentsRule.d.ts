type RuleParent = { id: string; userId?: string; studentIds?: readonly string[]; status?: string };
type RuleStudent = { id: string; parentId?: string; status?: string; deletedAt?: string | null };
export function isActiveStudentRecord(student: RuleStudent): boolean;
export function parentsWithActiveStudent<P extends RuleParent>(parents: readonly P[], students: readonly RuleStudent[]): P[];
export function uniqueActiveParentCount(parents: readonly RuleParent[]): number;
export function activeParentCount(parents: readonly RuleParent[], students: readonly RuleStudent[]): number;
export const ACTIVE_PARENT_SECTIONS: readonly ["Maternelle", "Primaire", "CTEB", "Secondaire"];
export type ActiveParentCounts = { all: number; Maternelle: number; Primaire: number; CTEB: number; Secondaire: number };
export function activeParentCountsBySection(parents: readonly RuleParent[], students: readonly (RuleStudent & { className?: unknown })[], sectionOf: (className: never) => string): ActiveParentCounts;

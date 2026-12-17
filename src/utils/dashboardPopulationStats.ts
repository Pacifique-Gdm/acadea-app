import type { AppUser } from "../types";
import { isArchivedPersonnel } from "../services/personnel";

const DASHBOARD_ROLES = ["school_admin", "cashier", "discipline_director"] as const;
type DashboardRole = typeof DASHBOARD_ROLES[number];

/** Règle unique « Parents actifs » : voir activeParentsRule.js (même fichier lu par le serveur). */
export { activeParentCount, parentsWithActiveStudent, uniqueActiveParentCount } from "./activeParentsRule.js";

export function activeDashboardPersonnelCounts(users: readonly AppUser[], schoolId: string) {
  const counts: Record<DashboardRole, number> = { school_admin: 0, cashier: 0, discipline_director: 0 };
  const seen = new Set<string>();
  users.forEach((user) => {
    if (user.schoolId !== schoolId || !DASHBOARD_ROLES.includes(user.role as DashboardRole) || isArchivedPersonnel(user)) return;
    const identity = user.id.trim();
    if (!identity || seen.has(identity)) return;
    seen.add(identity);
    counts[user.role as DashboardRole] += 1;
  });
  return counts;
}

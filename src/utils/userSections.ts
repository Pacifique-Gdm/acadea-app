import type { AppUser, School, SchoolSection } from "../types";
import { getSchoolSections } from "./schoolConfig";
import { normalizeSchoolSections } from "./schoolSections";
import { isSectionAccessRole } from "./sectionRoles";

export function normalizeSectionIds(values: readonly unknown[]): SchoolSection[] {
  return normalizeSchoolSections(values);
}

export function userSectionIds(user: Pick<AppUser, "section" | "sectionIds">): SchoolSection[] {
  const sections = normalizeSectionIds(user.sectionIds ?? []);
  return sections.length ? sections : normalizeSectionIds(user.section ? [user.section] : []);
}

/** 13/12/2026 (décision de Pacifique) : un rôle à sections sans section n'a accès à aucune section ; les autres rôles ne changent pas. */
export function isSectionAllowed(user: Pick<AppUser, "section" | "sectionIds"> & { role?: string }, section?: SchoolSection | null): boolean {
  const allowed = userSectionIds(user);
  if (allowed.length === 0) return !isSectionAccessRole(user.role);
  return Boolean(section && allowed.includes(section));
}

export function filterByAllowedSections<T>(user: Pick<AppUser, "section" | "sectionIds"> & { role?: string }, values: readonly T[], resolveSection: (value: T) => SchoolSection | undefined): T[] {
  return values.filter((value) => isSectionAllowed(user, resolveSection(value)));
}

export function sectionsAvailableToUser(user: Pick<AppUser, "section" | "sectionIds"> & { role?: string }, school: Pick<School, "educationLevels" | "schoolType">): SchoolSection[] {
  const configured = getSchoolSections(school);
  const assigned = userSectionIds(user);
  if (!assigned.length) return isSectionAccessRole(user.role) ? [] : configured;
  return configured.filter((section) => assigned.includes(section));
}

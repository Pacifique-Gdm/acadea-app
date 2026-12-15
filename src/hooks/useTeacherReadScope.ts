import { useMemo } from "react";
import type { AppUser, School } from "../types";
import { teacherReadScope, teacherReadScopeFromKey, teacherReadScopeKey } from "../services/teacherAccounts";

/**
 * 14/12/2026 : périmètre de lecture des comptes enseignants (voir teacherReadScope), stable tant que les
 * sections du compte et de l'école ne changent pas : les écoutes ne redémarrent pas à chaque actualisation.
 */
export function useTeacherReadScope(user: Pick<AppUser, "role" | "section" | "sectionIds">, school?: Pick<School, "educationLevels" | "schoolType">) {
  const key = teacherReadScopeKey(teacherReadScope(user, school));
  return useMemo(() => teacherReadScopeFromKey(key), [key]);
}

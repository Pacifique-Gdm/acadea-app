import { useEffect, useMemo, useState } from "react";
import type { SchoolClassRecord, SchoolSection, Student } from "../types";
import { subscribeToSchoolClasses } from "../services/schoolSubclasses";
import { studentsToPlace } from "../utils/studentPlacement.js";

export type StudentsToPlaceState = {
  enabled: boolean;
  loaded: boolean;
  count: number;
  classes: SchoolClassRecord[];
  students: Student[];
  allowedSections?: readonly SchoolSection[];
};

/** Élèves à placer (sans sous-classe ou sans option) : Administrateur et Secrétaire de l'école, année active.
 * Les élèves de l'année sont déjà chargés en temps réel ; seules les classes sont écoutées en plus. */
export function useStudentsToPlace({ enabled, schoolId, schoolYearId, students, allowedSections }: {
  enabled: boolean; schoolId: string; schoolYearId: string; students: Student[]; allowedSections?: readonly SchoolSection[];
}): StudentsToPlaceState {
  const [classes, setClasses] = useState<SchoolClassRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setClasses([]);
    if (!enabled || !schoolId || !schoolYearId) return undefined;
    return subscribeToSchoolClasses(schoolId, schoolYearId, (items) => { setClasses(items); setLoaded(true); }, () => setLoaded(false));
  }, [enabled, schoolId, schoolYearId]);
  const sectionsKey = (allowedSections ?? []).join("|");
  const count = useMemo(() => {
    if (!enabled || !loaded) return 0;
    const sections = sectionsKey ? sectionsKey.split("|") : [];
    return studentsToPlace(classes, students, schoolId, schoolYearId)
      .filter((group) => !sections.length || sections.includes(group.section))
      .reduce((sum, group) => sum + group.students.length, 0);
  }, [classes, enabled, loaded, schoolId, schoolYearId, sectionsKey, students]);
  return { enabled, loaded, count, classes, students, allowedSections };
}

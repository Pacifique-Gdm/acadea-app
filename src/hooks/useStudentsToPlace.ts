import { useEffect, useMemo, useState } from "react";
import type { ExamPendingStudent, SchoolClassRecord, SchoolSection, Student } from "../types";
import { subscribeToExamPendingStudents, subscribeToSchoolClasses } from "../services/schoolSubclasses";
import { studentsToPlace } from "../utils/studentPlacement.js";

export type StudentsToPlaceState = {
  enabled: boolean;
  loaded: boolean;
  count: number;
  classes: SchoolClassRecord[];
  students: Student[];
  allowedSections?: readonly SchoolSection[];
  /** 1.74.0, étape 3 : 4ème Humanité en attente de l'Examen d'État (comptée dans le badge). */
  examPending: ExamPendingStudent[];
  examPendingError: boolean;
};

const examPendingVisible = (items: ExamPendingStudent[], sections: string[]) => items.filter((item) => !sections.length || sections.includes(item.section ?? "Secondaire"));

/** Élèves à placer (sans sous-classe ou sans option) : Administrateur et Secrétaire de l'école, année active.
 * Les élèves de l'année sont déjà chargés en temps réel ; seules les classes et les élèves en attente
 * de l'Examen d'État sont écoutés en plus. */
export function useStudentsToPlace({ enabled, schoolId, schoolYearId, students, allowedSections }: {
  enabled: boolean; schoolId: string; schoolYearId: string; students: Student[]; allowedSections?: readonly SchoolSection[];
}): StudentsToPlaceState {
  const [classes, setClasses] = useState<SchoolClassRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [examPending, setExamPending] = useState<ExamPendingStudent[]>([]);
  const [examPendingError, setExamPendingError] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setClasses([]);
    if (!enabled || !schoolId || !schoolYearId) return undefined;
    return subscribeToSchoolClasses(schoolId, schoolYearId, (items) => { setClasses(items); setLoaded(true); }, () => setLoaded(false));
  }, [enabled, schoolId, schoolYearId]);
  useEffect(() => {
    setExamPending([]);
    setExamPendingError(false);
    if (!enabled || !schoolId || !schoolYearId) return undefined;
    return subscribeToExamPendingStudents(schoolId, schoolYearId, (items) => { setExamPending(items); setExamPendingError(false); }, () => setExamPendingError(true));
  }, [enabled, schoolId, schoolYearId]);
  const sectionsKey = (allowedSections ?? []).join("|");
  const visiblePending = useMemo(() => examPendingVisible(examPending, sectionsKey ? sectionsKey.split("|") : []), [examPending, sectionsKey]);
  const count = useMemo(() => {
    if (!enabled || !loaded) return 0;
    const sections = sectionsKey ? sectionsKey.split("|") : [];
    return studentsToPlace(classes, students, schoolId, schoolYearId)
      .filter((group) => !sections.length || sections.includes(group.section))
      .reduce((sum, group) => sum + group.students.length, 0) + visiblePending.length;
  }, [classes, enabled, loaded, schoolId, schoolYearId, sectionsKey, students, visiblePending.length]);
  return { enabled, loaded, count, classes, students, allowedSections, examPending: visiblePending, examPendingError };
}

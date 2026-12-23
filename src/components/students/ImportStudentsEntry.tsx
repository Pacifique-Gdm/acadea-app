import { lazy, Suspense, useState } from "react";
import type { AppData, School, SchoolYear, Student } from "../../types";
import type { MenuToolTrigger } from "../ui/MenuFamilies";
import type { StudentsToPlaceState } from "../../hooks/useStudentsToPlace";
import { getSchoolClassChoices, getSchoolSections } from "../../utils/schoolConfig";
import { getClassSection } from "../../utils/studentClasses";
import { StudentsToPlaceDrawer } from "./StudentsToPlaceDrawer";

// Le tiroir (et l'outil Excel) n'est chargé qu'au clic sur la carte.
const ImportStudentsDrawer = lazy(() => import("./ImportStudentsDrawer").then((module) => ({ default: module.ImportStudentsDrawer })));

/** « Importer les élèves » (23/12/2026, accord de Pacifique) : carte du Menu, famille « Personnes », juste après
 * « Élèves à placer ». Administrateur et Secrétaire de l'école, année active seulement (mêmes conditions que
 * « Élèves à placer », donc que « Inscrire un élève »). Même tiroir d'import qu'avant sur l'écran « Élèves ». */
export function ImportStudentsEntry({ school, year, userName, students, placement, uid, updateData, trigger }: {
  school: School;
  year: SchoolYear;
  userName: string;
  students: Student[];
  placement: StudentsToPlaceState;
  uid: (prefix: string) => string;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  trigger: MenuToolTrigger;
}) {
  const [open, setOpen] = useState(false);
  const [toPlaceOpen, setToPlaceOpen] = useState(false);
  if (!placement.enabled || year.status !== "active") return null;
  const sections = getSchoolSections(school);
  const classChoices = getSchoolClassChoices(school).filter((className) => sections.includes(getClassSection(className)));
  return <>
    {trigger(() => setOpen(true))}
    {open && (
      <Suspense fallback={null}><ImportStudentsDrawer
        school={school}
        year={year}
        userName={userName}
        classChoices={classChoices}
        structuredClasses={placement.classes}
        structuredClassesLoaded={placement.loaded}
        existingStudents={students.filter((student) => student.schoolId === school.id && student.schoolYearId === year.id)}
        allowedSections={[]}
        uid={uid}
        onClose={() => setOpen(false)}
        onImported={(created) => updateData({ students: [...students.filter((item) => !created.some((student) => student.id === item.id)), ...created] }, { persist: false })}
        onOpenToPlace={() => { setOpen(false); setToPlaceOpen(true); }}
      /></Suspense>
    )}
    {toPlaceOpen && <StudentsToPlaceDrawer school={school} schoolYearId={year.id} placement={placement} onClose={() => setToPlaceOpen(false)} />}
  </>;
}

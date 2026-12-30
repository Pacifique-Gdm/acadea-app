import { useEffect, useState } from "react";
import { requestStudentAbsences, type StudentAbsenceView } from "../../services/provisioning";
import { frenchDay } from "./absenceView";

/** Élèves de l'enseignant en absence justifiée aujourd'hui. En cas d'échec, l'étiquette manque : la liste des élèves reste utilisable. */
export function useTodayAbsences(schoolId: string) {
  const [view, setView] = useState<StudentAbsenceView>();
  useEffect(() => {
    let active = true;
    requestStudentAbsences(schoolId).then((value) => { if (active) setView(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [schoolId]);
  return view;
}
/** « Absence justifiée », puis « Aujourd'hui · jusqu'au 13/01/2027 » ; jamais le motif. */
export function JustifiedToday({ absences, studentId }: { absences?: StudentAbsenceView; studentId: string }) {
  const found = absences?.justified?.find((item) => item.studentId === studentId);
  if (!found || !absences) return null;
  return <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600" data-absence-du-jour>
    <span className="whitespace-nowrap rounded bg-blue-50 px-2 py-1 font-bold text-blue-800">Absence justifiée</span>
    <span>{found.to > absences.today ? `Aujourd'hui · jusqu'au ${frenchDay(found.to)}` : "Aujourd'hui"}</span>
  </span>;
}

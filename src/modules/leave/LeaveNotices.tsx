// Ce que les autres rôles voient de « Vacances et congés » sur leur Accueil (maquettes acceptées, 25/12/2026).
import { DashboardCard } from "../../components/ui/DashboardCard";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { CalendarOff, UserX } from "lucide-react";
import type { SchoolPauseCard, UncoveredCourse } from "../../services/provisioning";
import type { Student } from "../../types";
import { hourText } from "../../utils/schoolTime.js";
import { getClassSection } from "../../utils/studentClasses";
import { parentPauseText } from "./leaveView";
import { LeavePill } from "./SchoolLeaveDrawer";
import { useSchoolLeave } from "./useSchoolLeave";

export function ParentPausesList({ pauses, students }: { pauses: SchoolPauseCard[]; students: Pick<Student, "id" | "nom" | "postnom" | "className">[] }) {
  const open = pauses.filter((pause) => pause.status.state !== "ended");
  if (!open.length) return null;
  return <DashboardCard title="Vacances" icon={CalendarOff}><div className="grid min-w-0 gap-3" data-parent-pauses>{open.map((pause) => <div key={pause.id} className="grid min-w-0 gap-1 border-t border-slate-100 pt-3 text-sm first:border-t-0 first:pt-0">
    <div className="flex min-w-0 items-start justify-between gap-2"><b className="min-w-0 break-words text-ink">{pause.name}</b><LeavePill state={pause.status.state} /></div>
    {pause.ranges.map((range) => <p key={range.section} data-texte-non className="break-words text-slate-700">
      <span className="block text-slate-600">{[students.filter((student) => getClassSection(student.className) === range.section).map((student) => [student.nom, student.postnom].filter(Boolean).join(" ")).join(", "), range.section].filter(Boolean).join(" · ")}</span>{parentPauseText(range)}</p>)}
  </div>)}</div></DashboardCard>;
}
export function ParentPausesCard({ schoolId, students, refreshToken }: { schoolId: string; students: Student[]; refreshToken?: number }) {
  const { view, error, retry } = useSchoolLeave(schoolId, { refreshToken });
  return <>{Boolean(error) && !view && <ErrorNotice error={error} load="Les dates des vacances n'ont pas pu être chargées" onRetry={retry} />}{view && <ParentPausesList pauses={view.pauses} students={students} />}</>;
}

export function UncoveredCourses({ courses }: { courses: UncoveredCourse[] }) {
  if (!courses.length) return null;
  return <DashboardCard title="Classes sans enseignant" icon={UserX}><div className="grid min-w-0 gap-2" data-uncovered-courses>{courses.map((course) => <div key={course.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-sm first:border-t-0 first:pt-0">
    <p data-texte-non className="min-w-0 break-words text-slate-600"><b className="block text-ink">{course.className}</b>{[course.subject, `${hourText(course.start)} – ${hourText(course.end)}`].filter(Boolean).join(" · ")}<span className="block">{course.teacherName}</span></p>
    <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900">{course.reason}</span>
  </div>)}</div></DashboardCard>;
}
export function ClassesWithoutTeacherCard({ schoolId, refreshToken }: { schoolId: string; refreshToken?: number }) {
  const { view, error, retry } = useSchoolLeave(schoolId, { withClasses: true, refreshToken });
  return <>{Boolean(error) && !view && <ErrorNotice error={error} load="Les classes sans enseignant n'ont pas pu être chargées" onRetry={retry} />}{view?.uncovered && <UncoveredCourses courses={view.uncovered} />}</>;
}

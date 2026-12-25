// Page d'essai locale (25/12/2026) : demandes d'indisponibilité. Écrans réels, données fictives ; l'essai répond avec le VRAI code
// du serveur sur une base en mémoire. ?ecran=enseignant|etudes&theme=clair|sombre&horaire=publie
import { createRoot } from "react-dom/client";
import { StudyAvailabilityRequestsDrawer } from "../../src/modules/studies/StudyAvailabilityRequestsDrawer";
import type { SchedulePeriod, StudyClass, StudySubject, StudyTeacher, Timetable, TimetableEntry } from "../../src/modules/studies/studyTypes";
import { TeacherAvailabilityRequestsDrawer } from "../../src/modules/teacher/TeacherAvailabilityRequestsDrawer";
import type { AppUser, School, SchoolYear } from "../../src/types";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const scope = { schoolId: "s", schoolYearId: "y" };
const school = { id: "s", name: "Complexe Scolaire Essai", timeZone: "Africa/Kinshasa" } as unknown as School;
const year = { id: "y", name: "2026-2027", schoolId: "s" } as unknown as SchoolYear;
const teachers = [{ id: "t", ...scope, userId: "u", fullName: "Kabeya Mwamba Luc" }] as unknown as StudyTeacher[];
const classes = [["c1", "6e", "A"], ["c2", "5e", "B"]].map(([id, name, subClassLabel]) => ({ id, ...scope, name, subClassLabel, section: "Primaire", active: true })) as unknown as StudyClass[];
const periods = [["p1", "08:00", "08:45"], ["p2", "10:00", "10:45"], ["p3", "11:00", "11:45"]].map(([id, startTime, endTime], order) => ({ id, ...scope, label: `Période ${order + 1}`, startTime, endTime, order, type: "course", active: true })) as unknown as SchedulePeriod[];
const subjects = [{ id: "m", ...scope, name: "Mathématiques" }] as unknown as StudySubject[];
const timetables = [{ id: "h", ...scope, version: 1, status: "PUBLISHED", activePublished: true }] as unknown as Timetable[];
const entries = [["1", "c1", "p1"], ["2", "c1", "p2"], ["3", "c2", "p3"]].map(([id, classId, periodId]) => ({ id, ...scope, scheduleId: "h", teacherId: "t", classId, periodId, subjectId: "m", dayOfWeek: "tuesday", active: true })) as unknown as TimetableEntry[];
const close = () => { document.title = "ferme"; };
const user = (role: string, id: string) => ({ id, role, schoolId: "s", name: "Essai" }) as unknown as AppUser;

createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb]">{params.get("ecran") === "etudes"
  ? <StudyAvailabilityRequestsDrawer user={user("study_director", "d")} school={school} year={year} teachers={teachers} availabilities={[]} timetables={timetables} entries={entries} periods={periods} subjects={subjects} classes={classes} onClose={close} />
  : <TeacherAvailabilityRequestsDrawer user={user("teacher", "u")} weeklyClosed={params.get("horaire") === "publie"} school={school} year={year} teacher={teachers[0]!} onClose={close}
    timetable={{ entries, periods, className: (entry) => { const item = classes.find((row) => row.id === entry.classId)!; return `${item.name} ${item.subClassLabel}`; }, subject: () => "Mathématiques" }} />}</main>);

// Page d'essai locale (29/12/2026) : « Absence justifiée ». Écrans réels, données fictives ; l'essai répond à la place du serveur avec le
// VRAI code du serveur sur une base en mémoire. ?vue=parent|discipline|admin|etudes|fiche|prof|menu|messages|pdf ; ?theme=sombre.
import { createRoot } from "react-dom/client";
import { DisciplineAttendanceDrawer } from "../../src/components/discipline/DisciplineAttendanceDrawer";
import { MessageDrawerContent } from "../../src/components/messages/MessageDrawerContent";
import { MessagingDrawerShell } from "../../src/components/messages/MessagingDrawerShell";
import { MenuFamilies } from "../../src/components/ui/MenuFamilies";
import { ParentAbsenceDrawer } from "../../src/modules/absence/ParentAbsenceDrawer";
import { usePendingAbsences } from "../../src/modules/absence/pendingAbsences";
import { PendingAbsencesNotice, SchoolAbsencesDrawer } from "../../src/modules/absence/SchoolAbsencesDrawer";
import { parentAbsenceTool, studentAbsencesTool } from "../../src/modules/absence/studentAbsencesTool";
import { roleFamily } from "../../src/modules/menu/RoleMenuFamilies";
import { TeacherStudentsDrawer } from "../../src/modules/teacher/TeacherStudentsDrawer";
import type { TeacherPortalData } from "../../src/modules/teacher/teacherPortalData";
import type { AppNotification, AppUser, AttendanceRecord, School, SchoolClassRecord, SchoolYear, Student } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import { startCoupureMots } from "../../src/utils/coupureMots";

startCoupureMots(); // Comme le vrai site.
const query = new URLSearchParams(location.search), nothing = () => undefined;
if (query.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const { students, attendance, notifications } = (window as unknown as { __donnees: { students: Student[]; attendance: AttendanceRecord[]; notifications: AppNotification[] } }).__donnees;
const school = { id: "a", name: "École Fictive", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["CTEB", "Secondaire"] } as unknown as School, year = { id: "y", name: "2026-2027", schoolId: "a", status: "active" } as unknown as SchoolYear;
const account = (role: string, id: string) => ({ id, name: "Compte Fictif", role, schoolId: "a", sectionIds: ["CTEB", "Secondaire"] }) as unknown as AppUser;
const discipline = account("discipline_director", "dd"), CLASS = "7ème année CTEB";
const classes = [{ id: "c", name: CLASS, section: "CTEB", schoolId: "a", schoolYearId: "y", active: true }] as unknown as SchoolClassRecord[];

function Sheet() {
  const count = usePendingAbsences("a", "dd");
  return <div className="p-3 sm:p-6"><h1 className="mb-4">Présence</h1><PendingAbsencesNotice count={count} user={discipline} school={school} students={students} />
    <DisciplineAttendanceDrawer students={students.filter((student) => student.className === CLASS)} attendance={attendance} classRecords={classes} school={school} year={year} onSaveManualAttendance={async () => ({}) as never} loadDayPassages={async () => []} loadConnection={async () => ({ connected: true, since: "2026-12-01" })} /></div>;
}
function Menus() {
  const pending = usePendingAbsences("a", "dd");
  return <div className="grid gap-6 p-3 sm:p-6"><MenuFamilies initialOpen={["ecole"]} families={[roleFamily("ecole", "Horaire, présences et années scolaires.", [studentAbsencesTool({ user: discipline, school, students, pending })])]} />
    <MenuFamilies initialOpen={["pedagogie"]} families={[roleFamily("pedagogie", "Résultats, santé et ressources pour vos enfants.", [parentAbsenceTool(nothing)], "Mes enfants")]} />
    <MenuFamilies initialOpen={["personnes"]} families={[roleFamily("personnes", "Enseignants, demandes et discipline.", [studentAbsencesTool({ user: account("study_director", "etudes"), school, students: [] })])]} /></div>;
}
const assignment = { id: "aff", classId: "c", subjectId: "m", teacherId: "t", schoolId: "a", schoolYearId: "y", active: true };
const views = {
  parent: () => <ParentAbsenceDrawer school={school} initialTab={query.get("onglet") === "mine" ? "mine" : "new"} onClose={nothing} />,
  discipline: () => <SchoolAbsencesDrawer user={discipline} school={school} students={students} onClose={nothing} />,
  admin: () => <SchoolAbsencesDrawer user={account("school_admin", "admin")} school={school} students={students} onClose={nothing} />,
  etudes: () => <SchoolAbsencesDrawer user={account("study_director", "etudes")} school={school} students={[]} onClose={nothing} />,
  fiche: () => <Sheet />, menu: () => <Menus />,
  prof: () => <TeacherStudentsDrawer user={account("teacher", "prof")} school={school} year={year} onClose={nothing} data={{ teacher: { id: "t" }, assignments: [assignment], subjects: [{ id: "m", name: "Biologie" }], classes } as unknown as TeacherPortalData} />,
  messages: () => <MessagingDrawerShell onClose={nothing}><MessageDrawerContent user={account("parent", "parent")} data={{ users: [] }} school={school} yearData={{ auditLogs: [], messages: [], notifications, parents: [], students: [], users: [] }} roleLabels={{} as Record<AppUser["role"], string>} onOpenStudentAbsences={nothing} /></MessagingDrawerShell>,
};
const View = views[(query.get("vue") ?? "parent") as keyof typeof views];
createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb]"><View /></main>);

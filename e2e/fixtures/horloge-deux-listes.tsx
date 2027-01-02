// Page d'essai locale (01/01/2027) : l'heure en deux listes dans 7 écrans, et la date « jj/mm/aaaa » (recette, paie, rapport financier, courrier, sanction). Composants réels, données fictives.
// ?ecran=reglages|personnel|reunion|rapport|periode|disponibilites|demande|recette|paie|rapports|courrier|sanction&theme=clair|sombre ; &lecture=1 : réglages en lecture seule.
import { createRoot } from "react-dom/client";
import { AttendanceSettingsDrawer } from "../../src/components/discipline/AttendanceSettingsDrawer";
import { NewSanctionDrawer } from "../../src/components/discipline/NewSanctionDrawer";
import { OtherCashInflowForm } from "../../src/components/finance/OtherCashInflowForm";
import { PersonnelPaymentForm } from "../../src/components/personnel/PersonnelPaymentForm";
import { AdminDrawer } from "../../src/components/ui/AdminDrawer";
import { StaffSchedulePage } from "../../src/modules/biometrics/StaffSchedulePage";
import { MeetingForm } from "../../src/modules/meetings/MeetingForm";
import { ReportsModule } from "../../src/modules/reports/ReportsModule";
import { SecretaryCorrespondenceModule } from "../../src/modules/secretary/SecretaryCorrespondenceModule";
import { SecretaryReportsModule } from "../../src/modules/secretary/SecretaryReportsModule";
import { StudyPeriodsModule } from "../../src/modules/studies/StudyPeriodsModule";
import { TeacherAvailabilityDrawer } from "../../src/modules/studies/TeacherAvailabilityDrawer";
import type { StudyTeacher, TeacherAvailability } from "../../src/modules/studies/studyTypes";
import { TeacherAvailabilityRequestsDrawer } from "../../src/modules/teacher/TeacherAvailabilityRequestsDrawer";
import type { DirectionMeetings } from "../../src/services/staffMeetings";
import type { AppUser, AttendanceSettings, School, SchoolYear } from "../../src/types";
import { startCoupureMots } from "../../src/utils/coupureMots";
// Les mêmes styles que src/main.tsx, dans le même ordre.
import "../../src/styles.css";
import "../../src/styles/lot2-fenetres.css";
import "../../src/styles/lateral.css";
import "../../src/styles/barreUneLigne.css";
import "../../src/styles/rangeesUneLigne.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import "../../src/styles/barreDuHaut.css";
import "../../src/styles/ficheActions.css";
import "../../src/styles/espaceGauche.css";

startCoupureMots();
const params = new URLSearchParams(location.search);
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
/** Ce que l'écran transmet à l'enregistrement, lu par l'essai. */
const sent: unknown[] = [];
(window as unknown as { __enregistre: unknown[] }).__enregistre = sent;
const scope = { schoolId: "a", schoolYearId: "y" };
const school = { id: "a", name: "Complexe Scolaire Essai", schoolType: "Primaire et Secondaire", educationLevels: ["Primaire"], timeZone: "Africa/Kinshasa" } as unknown as School;
const year = { id: "y", name: "2026-2027", schoolId: "a", status: "active" } as unknown as SchoolYear;
const user = (role: string, sectionIds: string[] = []) => ({ id: "u", name: "Compte Fictif", role, schoolId: "a", sectionIds }) as unknown as AppUser;
const teacher = { id: "t", ...scope, userId: "u", fullName: "Kabeya Mwamba Luc" } as unknown as StudyTeacher;
const close = () => { document.title = "ferme"; };
const settings = { id: "r", ...scope, schoolDays: ["monday", "tuesday"], defaultSchedule: { monday: { lateAfter: "07:43" } }, sectionSchedule: {}, classSchedule: {} } as unknown as AttendanceSettings;
const study = { classes: [{ ...scope, id: "c7", name: "7ème EB", section: "CTEB", active: true, vacation: "morning" }], sourceClasses: [], students: [], timetables: [{ ...scope, id: "v1", version: 1, status: "PUBLISHED", activePublished: true }],
  periods: [["p1", "Première heure", "07:30", "08:20"], ["p2", "Deuxième heure", "08:23", "09:07"]].map(([id, label, startTime, endTime], index) => ({ ...scope, id, label, order: index + 1, startTime, endTime, type: "course", vacation: "morning", dayScope: "weekdays", active: true, createdBy: "d", createdAt: "n", updatedAt: "n" })),
  timetableEntries: [{ ...scope, id: "e1", scheduleId: "v1", classId: "c7", periodId: "p1", dayOfWeek: "monday" }], attendanceSettings: undefined, sectionScope: params.get("lecture") ? ["CTEB"] : [] } as unknown as Parameters<typeof StudyPeriodsModule>[0]["data"];
const meetings = { sections: ["Primaire"], wholeSchool: true, people: [{ userId: "t1", name: "Mbuyi Kalala Jeanne", sections: ["Primaire"] }] } as unknown as DirectionMeetings;
const availabilities = [["d1", "07:35", "09:10"], ["d2", "10:05", "11:55"]].map(([id, startTime, endTime]) => ({ id, ...scope, teacherId: "t", dayOfWeek: "monday", status: "available", active: true, startTime, endTime })) as unknown as TeacherAvailability[];
const student = { id: "e", ...scope, nom: "KABEYA", postnom: "MWAMBA", prenom: "Aline", className: "4ème Primaire" };
const money = { students: [student], parents: [], feeTypes: [], expenses: [], cashInflows: [],
  payments: [["2026-12-07", "REC-VEILLE"], ["2026-12-08", "REC-JOUR"]].map(([paidAt, receiptNumber]) => ({ id: receiptNumber, ...scope, studentId: "e", feeTypeId: "f", feeName: "Minerval", amount: 10, currency: "USD", paidAt, receiptNumber, cashierName: paidAt === "2026-12-08" ? "Ilunga Paul" : "Mbuyi Jeanne" })) } as unknown as Parameters<typeof ReportsModule>[0]["yearData"];

const screens: Record<string, () => React.ReactNode> = {
  reglages: () => <AttendanceSettingsDrawer school={school} year={year} user={user("discipline_director", params.get("lecture") ? ["Primaire"] : [])} students={[]} settings={settings} onSave={async (next) => { sent.push(next); }} />,
  personnel: () => <StaffSchedulePage schoolId="a" />,
  reunion: () => <MeetingForm view={meetings} busy={false} error={null} onCancel={close} onChange={() => undefined} onCourses={async () => ({ teachers: 0, courses: [] })} onSave={(input) => { sent.push(input); }} />,
  rapport: () => <SecretaryReportsModule user={user("secretary")} school={school} year={year} />,
  periode: () => <AdminDrawer title="Périodes & tranches horaires" shortTitle="Périodes" width="full" onClose={close}><StudyPeriodsModule user={user("study_director")} school={school} year={year} data={study} /></AdminDrawer>,
  disponibilites: () => <TeacherAvailabilityDrawer user={user("study_director")} teacher={teacher} year={year} items={availabilities} schoolDays={["monday", "tuesday"]} onClose={close} />,
  demande: () => <TeacherAvailabilityRequestsDrawer user={user("teacher")} weeklyClosed={false} school={school} year={year} teacher={teacher} onClose={close} timetable={{ entries: [], periods: [], className: () => "", subject: () => "" }} />,
  recette: () => <AdminDrawer title="Autres entrées" onClose={close}><OtherCashInflowForm year={year} onRecorded={() => undefined} /></AdminDrawer>,
  paie: () => <AdminDrawer title="Salaire / Prime" onClose={close}><PersonnelPaymentForm school={{ ...school, currency: "USD" } as School} year={{ ...year, currency: "USD" } as SchoolYear} /></AdminDrawer>,
  courrier: () => <SecretaryCorrespondenceModule user={user("secretary")} school={school} year={year} />,
  rapports: () => <ReportsModule yearData={money} school={{ ...school, currency: "USD" } as School} year={{ ...year, currency: "USD" } as SchoolYear} />,
  sanction: () => <NewSanctionDrawer classLabel="4ème Primaire" students={[student] as unknown as Parameters<typeof NewSanctionDrawer>[0]["students"]} sanctions={[]} onCancel={close} onSave={async (input: unknown) => { sent.push(input); }} />,
};
createRoot(document.getElementById("root")!).render(<main className="grid min-h-screen min-w-0 content-start gap-4 bg-[#f6f8fb] px-3 py-5 sm:px-6">{screens[params.get("ecran") ?? ""]?.()}</main>);

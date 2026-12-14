import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { useState } from "react";
import { AppVersion } from "../../components/ui/AppVersion";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { BarChart3, CalendarClock, CalendarDays, GraduationCap, History, LogOut, MessageSquare, UserRoundCheck, UsersRound, Library } from "lucide-react";
import type { ReactNode } from "react";
import { AdminDrawer, SphereGrid } from "../../components/ui";
import { AgeHomogeneityDrawer } from "../../components/students/StudentAdministrativeTools";
import { StudyDirectorBottomNavigation } from "../../components/layout/StudyDirectorBottomNavigation";
import type { StudyDirectorTab } from "../../components/layout/studyDirectorNavigation";
import type { AppUser, School, SchoolYear } from "../../types";
import { userSectionIds } from "../../utils/userSections";
import { studyDashboardMetrics } from "./studyAssignments";
import { phase3DashboardMetrics } from "./studySchedule";
import { NO_TEACHER_IN_SECTION, dashboardScopedAvailabilities, dashboardScopedTeachers } from "./studyDashboardScope";
import { StudyTeachersModule } from "./StudyTeachersModule";
import { StudentsModule } from "../students/StudentsModule";
import { StudentDetailPage } from "../../components/students/StudentDetailPage";
import type { AppData } from "../../types";
import { StudySchedulesModule } from "./StudySchedulesModule";
import { StudyPeriodsModule } from "./StudyPeriodsModule";
import { StudyAiAssistant } from "./StudyAiAssistant";
import { StudyAvailabilityRequestsDrawer } from "./StudyAvailabilityRequestsDrawer";
import { useStudyData } from "./useStudyData";
import { MessagesModule } from "../messages/MessagesModule";
import { ActivityHistoryContent } from "../../components/history/ActivityHistoryContent";
import { PersonnelDrawerContent } from "../menu/PersonnelDrawerContent";
import { StudyTeacherCreateContent } from "./StudyTeacherManagement";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { OwnPayrollEntry } from "../../components/personnel/OwnPayrollEntry";
import { FeeAllocationEntry } from "../menu/FeeAllocationDrawer";
import { SchoolCalendarDrawer } from "./SchoolCalendarDrawer";
import { GradePublicationDrawer } from "./GradePublicationDrawer";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import { StaffChildrenEntry } from "../../components/personnel/StaffChildrenContent";
import { PrefectDashboardSection } from "./PrefectDashboardSection";
import { isPrefectOfStudies } from "./prefectDashboard";
import { PrefectDisciplineContent } from "./PrefectDisciplineContent";
import { PrefectStaffContent } from "./PrefectStaffContent";
import { PrefectPaymentsSection } from "./PrefectPaymentsSection";
import { ClipboardCheck, ShieldAlert } from "lucide-react";
import { GradeValidationContent } from "./GradeValidationContent";
import { ClassVisitsContent } from "../advisors/ClassVisitsContent";
import { OrientationNotesContent } from "../advisors/OrientationNotesContent";

type MenuDrawer = "orientation-notes" | "class-visits" | "prefect-discipline" | "grade-validation" | "messages" | "grade-publication" | "school-years" | "requests" | "activity-history" | "periods" | "age" | "teacher-personnel" | "library" | "calendar" | null;
const menuButton = "flex items-center gap-3 rounded border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600";

export function StudyDirectorPortal({ user, school, year, appData, refreshToken = 0, updateData, createId, formatArchiveDate, renderHeader, renderEnvironmentBanner, onLogout }: { user: AppUser; school: School; year: SchoolYear; appData: AppData; refreshToken?: number; updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void; createId: (prefix: string) => string; formatArchiveDate: (value?: string) => string; renderHeader: (state: { isRefreshing: boolean; refreshError?: string; onOpenAvailabilityRequests: (requestId?: string) => void }) => ReactNode; renderEnvironmentBanner: () => ReactNode; onLogout: () => void }) {
  const [createTeacherOpen, setCreateTeacherOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<StudyDirectorTab>("dashboard"), [drawer, setDrawer] = useState<MenuDrawer>(null), [selectedStudentId, setSelectedStudentId] = useState<string>();
  const [focusedRequestId, setFocusedRequestId] = useState<string>();
  const data = useStudyData(user, school.id, year.id, refreshToken, activeTab !== "students" || Boolean(selectedStudentId), school);
  // 14/12/2026 (Lot B) : toutes les cartes « enseignants » de l'Accueil suivent les sections du compte (règle unique).
  const dashboardTeachers = dashboardScopedTeachers({ sectionScope: data.sectionScope, teachers: data.teachers, assignments: data.assignments });
  const metrics = studyDashboardMetrics(dashboardTeachers, data.assignments), scheduleMetrics = phase3DashboardMetrics(dashboardScopedAvailabilities(dashboardTeachers, data.availabilities), data.periods);
  const noTeacherInSection = Boolean(data.sectionScope?.length) && data.generationReady && !data.error && metrics.teachers === 0;
  const dashboardCards = [
    ["Enseignants", metrics.teachers, "indigo"],
    ["Matières utilisées", metrics.subjects, "violet"],
    ["Affectations", metrics.assignments, "vert"],
    ["Charge totale", metrics.workload, "ambre"],
    ["Sans affectation", metrics.teachersWithoutAssignment, "corail"],
    ["Avec indisponibilités", scheduleMetrics.teachersWithUnavailability, "orange"],
    ["Avec jours de repos", scheduleMetrics.teachersWithRestDays, "ardoise"],
    ["Périodes actives", scheduleMetrics.activeCoursePeriods, "ciel"],
    ["Pauses / récréations", scheduleMetrics.activeNonTeachingPeriods, "rose"],
  ] as const;
  return <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-[#f6f8fb]">{renderEnvironmentBanner()}{renderHeader({ isRefreshing: !data.error && (!data.generationReady || !data.schedulesReady), refreshError: data.error, onOpenAvailabilityRequests: (requestId) => { setFocusedRequestId(requestId); setActiveTab("menu"); setDrawer("requests"); } })}<main className="w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
    {activeTab === "dashboard" && <section className="grid gap-4">{isPrefectOfStudies(user) && <PrefectDashboardSection uid={user.id} schoolId={school.id} schoolYearId={year.id} onOpenClassVisits={() => setDrawer("class-visits")} onOpenOrientationNotes={() => setDrawer("orientation-notes")} />}{isPrefectOfStudies(user) && <PrefectPaymentsSection uid={user.id} schoolId={school.id} schoolYearId={year.id} />}{noTeacherInSection && <p role="status" className="rounded border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-700">{NO_TEACHER_IN_SECTION}</p>}<SphereGrid items={dashboardCards.map(([label, value, tone]) => ({ label, value: data.generationReady || data.error ? value : undefined, tone }))} /></section>}
    {activeTab === "teachers" && <StudyTeachersModule user={user} school={school} year={year} data={data} />}{activeTab === "students" && (selectedStudentId ? <StudentDetailPage studentId={selectedStudentId} user={user} data={appData} yearData={{ students: data.students, parents: appData.parents, feeTypes: appData.feeTypes, payments: appData.payments, auditLogs: appData.auditLogs }} year={year} school={school} updateData={updateData} onBack={() => setSelectedStudentId(undefined)} createId={createId} formatArchiveDate={formatArchiveDate} canLinkParent={false} showPayments={false} showParent={false} /> : <StudentsModule user={user} data={appData} yearData={{ students: data.students, parents: appData.parents }} school={school} year={year} updateData={updateData} onOpenStudent={setSelectedStudentId} uid={createId} formatArchiveDate={formatArchiveDate} allowedSections={userSectionIds(user)} capabilities={{ canCreate: false, canEdit: false, canArchive: false, canReactivate: false, canCreateParent: false, canManageOptions: false }} />)}{activeTab === "schedules" && <StudySchedulesModule user={user} school={school} year={year} data={data} />}
    {activeTab === "menu" && <section className="grid gap-3"><StudyAiAssistant user={user} school={school} year={year} data={data} /><OwnPayrollEntry user={user} school={school} /><StaffChildrenEntry school={school} />{isPrefectOfStudies(user) && <button type="button" className={menuButton} onClick={() => setDrawer("grade-validation")}><ClipboardCheck className="h-5 w-5 shrink-0"/><strong>Validation des bulletins</strong></button>}{isPrefectOfStudies(user) && <button type="button" className={menuButton} onClick={() => setDrawer("prefect-discipline")}><ShieldAlert className="h-5 w-5 shrink-0"/><strong>Discipline</strong></button>}<FeeAllocationEntry user={user} schools={[school]} /><PushNotificationSettings user={user} /><button type="button" className={menuButton} onClick={() => setDrawer("library")}><Library className="h-5 w-5 shrink-0"/><strong>Bibliothèque</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("messages")}><MessageSquare className="h-5 w-5 shrink-0"/><strong>Message</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("grade-publication")}><GraduationCap className="h-5 w-5 shrink-0"/><strong>Publication des cotes</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("class-visits")}><ClipboardCheck className="h-5 w-5 shrink-0"/><strong>Fiches de visite</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("orientation-notes")}><ClipboardCheck className="h-5 w-5 shrink-0"/><strong>Notes de suivi (orientation)</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("teacher-personnel")}><UsersRound className="h-5 w-5 shrink-0"/><strong>Personnels enseignants</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("age")}><BarChart3 className="h-5 w-5 shrink-0"/><strong>Tableau d’homogénéité d’âge</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("requests")}><UserRoundCheck className="h-5 w-5 shrink-0"/><strong>Demandes d’indisponibilité</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("periods")}><CalendarClock className="h-5 w-5 shrink-0"/><strong>Périodes & tranches horaires</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("calendar")}><CalendarDays className="h-5 w-5 shrink-0"/><strong>Calendrier scolaire</strong></button><button type="button" className={menuButton} onClick={() => setDrawer("activity-history")}><History className="h-5 w-5 shrink-0"/><strong>Historique</strong></button><button type="button" className={menuButton + " w-full"} onClick={() => setDrawer("school-years")}><CalendarDays className="h-5 w-5 shrink-0"/><strong>Année scolaire</strong></button><OwnPasswordEntry email={user.email} /><AppearanceSettings /><button type="button" onClick={onLogout} className="inline-flex w-full items-center justify-center gap-2 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500"><LogOut className="h-4 w-4"/> Déconnexion</button><AppVersion /></section>}
  </main>
  {drawer === "school-years" && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} onClose={() => setDrawer(null)} />}
  {drawer === "prefect-discipline" && isPrefectOfStudies(user) && <AdminDrawer title="Discipline" closeLabel="Fermer la discipline" onClose={() => setDrawer(null)}><PrefectDisciplineContent uid={user.id} schoolId={school.id} schoolYearId={year.id} /></AdminDrawer>}
  {drawer === "grade-validation" && isPrefectOfStudies(user) && <AdminDrawer title="Validation des bulletins" closeLabel="Fermer la validation des bulletins" onClose={() => setDrawer(null)}><GradeValidationContent school={school} year={year} classes={data.classes} sections={userSectionIds(user)} /></AdminDrawer>}
  {/* Lot 10 : fiches de visite des conseillers pédagogiques (sections du compte), en lecture seule. */}
  {drawer === "class-visits" && <AdminDrawer title="Fiches de visite" closeLabel="Fermer les fiches de visite" onClose={() => setDrawer(null)}><ClassVisitsContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: year.id }} canWrite={false} /></AdminDrawer>}
  {/* Lot 11 : notes de suivi confidentielles des conseillers d'orientation (élèves de ses sections), en lecture seule. */}
  {drawer === "orientation-notes" && <AdminDrawer title="Notes de suivi (orientation)" closeLabel="Fermer les notes de suivi" onClose={() => setDrawer(null)}><OrientationNotesContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: year.id }} canWrite={false} /></AdminDrawer>}
  {drawer === "library" && <LibraryDrawer audience="study_director" onClose={() => setDrawer(null)} />}
  {drawer === "calendar" && <SchoolCalendarDrawer user={user} school={school} years={appData.schoolYears} selectedYear={year} onClose={() => setDrawer(null)} />}
  {drawer === "messages" && <AdminDrawer title="Message" closeLabel="Fermer la messagerie" onClose={() => setDrawer(null)}><MessagesModule user={user} data={appData} yearData={{ parents: appData.parents, students: data.students, messages: appData.messages }} school={school} year={year} updateData={updateData} createId={createId} /></AdminDrawer>}
  {drawer === "grade-publication" && <GradePublicationDrawer school={school} year={year} classes={data.classes} onClose={() => setDrawer(null)} />}
  {drawer === "teacher-personnel" && <AdminDrawer title="Personnels enseignants" closeLabel="Fermer les personnels enseignants" onClose={() => { if (createTeacherOpen) setCreateTeacherOpen(false); else setDrawer(null); }}>{createTeacherOpen ? <StudyTeacherCreateContent user={user} school={school} year={year} appData={appData} updateData={updateData}/> : <>{isPrefectOfStudies(user) && <PrefectStaffContent uid={user.id} schoolId={school.id} schoolYearId={year.id} />}<PersonnelDrawerContent user={user} school={school} allowedRoles={["teacher"]} onCreatePersonnel={() => setCreateTeacherOpen(true)} createButtonLabel="Créer enseignant" /></>}</AdminDrawer>}
  {drawer === "age" && <AgeHomogeneityDrawer open onClose={() => setDrawer(null)} user={user} school={school} year={year} studentSource={data.students} classSource={data.classes} allowedSections={userSectionIds(user)} />}
  {drawer === "requests" && <StudyAvailabilityRequestsDrawer user={user} school={school} year={year} teachers={data.teachers} availabilities={data.availabilities} timetables={data.timetables} entries={data.timetableEntries} periods={data.periods} subjects={data.subjects} classes={data.classes} sourceClasses={data.sourceClasses} assignments={data.assignments} focusRequestId={focusedRequestId} onClose={() => {setDrawer(null);setFocusedRequestId(undefined)}} />}
  {drawer === "activity-history" && <AdminDrawer title="Historique" closeLabel="Fermer l’historique" onClose={() => setDrawer(null)}><ActivityHistoryContent user={user} data={appData} yearData={appData} role="study_director" schoolYearId={year.id} /></AdminDrawer>}{drawer === "periods" && <AdminDrawer title="Périodes & tranches horaires" closeLabel="Fermer" onClose={() => setDrawer(null)}><StudyPeriodsModule user={user} school={school} year={year} data={data}/></AdminDrawer>}<StudyDirectorBottomNavigation activeTab={activeTab} onTab={setActiveTab}/></div>;
}

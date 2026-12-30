import { useState } from "react";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { BarChart3, CalendarClock, CalendarDays, GraduationCap, History, MessageSquare, UserRoundCheck, UsersRound, Library } from "lucide-react";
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
import { ReservedHoursSection } from "./ReservedHoursSection";
import { StudyAiAssistant } from "./StudyAiAssistant";
import { StudyAvailabilityRequestsDrawer } from "./StudyAvailabilityRequestsDrawer";
import { useStudyData } from "./useStudyData";
import { MessagesModule } from "../messages/MessagesModule";
import { ActivityHistoryContent } from "../../components/history/ActivityHistoryContent";
import { PersonnelDrawerContent } from "../menu/PersonnelDrawerContent";
import { StudyTeacherCreateContent } from "./StudyTeacherManagement";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { useFeeAllocationMenu } from "../menu/FeeAllocationDrawer";
import { RoleMenuFamilies, myOwnSpaceFamily, roleFamily, schoolFeeAllocationTool } from "../menu/RoleMenuFamilies";
import { schoolLeaveTool } from "../leave/schoolLeaveTool";
import { studentAbsencesTool } from "../absence/studentAbsencesTool";
import { staffMeetingsTool } from "../meetings/staffMeetingsTool";
import { ClassesWithoutTeacherCard } from "../leave/LeaveNotices";
import { GradePublicationDrawer } from "./GradePublicationDrawer";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import { MissingTitularsCard } from "./MissingTitularsCard";
import { PrefectDashboardSection } from "./PrefectDashboardSection";
import { studyDashboardCardIcons } from "./PrefectCardIcons";
import { resolveSectionAuthority } from "../../utils/sectionAuthority";
import { isPrefectOfStudies } from "./prefectDashboard";
import { PrefectDisciplineContent } from "./PrefectDisciplineContent";
import { PrefectStaffContent } from "./PrefectStaffContent";
import { PrefectPaymentsSection } from "./PrefectPaymentsSection";
import { ClipboardCheck, ShieldAlert } from "lucide-react";
import { ClassVisitsContent } from "../advisors/ClassVisitsContent";
import { OrientationNotesContent } from "../advisors/OrientationNotesContent";
import { directionWritesNotes, directionWritesVisits } from "../advisors/directionWriters";
import { Notice } from "../../components/ui/Notice";

type MenuDrawer = "orientation-notes" | "class-visits" | "prefect-discipline" | "messages" | "grade-publication" | "school-years" | "requests" | "activity-history" | "periods" | "age" | "teacher-personnel" | "library" | null;

export function StudyDirectorPortal({ user, school, year, appData, refreshToken = 0, updateData, createId, formatArchiveDate, renderHeader, renderEnvironmentBanner, onLogout }: { user: AppUser; school: School; year: SchoolYear; appData: AppData; refreshToken?: number; updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void; createId: (prefix: string) => string; formatArchiveDate: (value?: string) => string; renderHeader: (state: { isRefreshing: boolean; refreshError?: string; retryFailed?: () => void; onOpenAvailabilityRequests: (requestId?: string) => void }) => ReactNode; renderEnvironmentBanner: () => ReactNode; onLogout: () => void }) {
  const [createTeacherOpen, setCreateTeacherOpen] = useState(false);
  // Une heure réservée changée dans « Périodes » est relue par l'écran Horaires.
  const [hoursVersion, setHoursVersion] = useState(0);
  const [activeTab, setActiveTab] = useState<StudyDirectorTab>("dashboard"), [drawer, setDrawer] = useState<MenuDrawer>(null), [selectedStudentId, setSelectedStudentId] = useState<string>();
  const [focusedRequestId, setFocusedRequestId] = useState<string>();
  const { ready: menuReady, visible: feeAllocationVisible } = useFeeAllocationMenu(user, activeTab === "menu");
  // 17/12/2026 (lot C) : la Direction écrit aussi SES fiches de visite et, pour le Préfet et le Directeur des études, SES notes de suivi.
  const writesVisits = directionWritesVisits(user), writesNotes = directionWritesNotes(user);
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
  return <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-[#f6f8fb]">{renderEnvironmentBanner()}{renderHeader({ isRefreshing: !data.error && (!data.generationReady || !data.schedulesReady), refreshError: data.error, retryFailed: data.retry, onOpenAvailabilityRequests: (requestId) => { setFocusedRequestId(requestId); setActiveTab("menu"); setDrawer("requests"); } })}<main className="w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
    {activeTab === "dashboard" && <section className="grid gap-4"><ClassesWithoutTeacherCard schoolId={school.id} refreshToken={refreshToken} /><MissingTitularsCard school={school} year={year} data={data} />{isPrefectOfStudies(user) && <PrefectDashboardSection uid={user.id} schoolId={school.id} schoolYearId={year.id} wholeSchool={resolveSectionAuthority(user, school).wholeSchool} onOpenClassVisits={() => setDrawer("class-visits")} onOpenOrientationNotes={() => setDrawer("orientation-notes")} />}{isPrefectOfStudies(user) && <PrefectPaymentsSection uid={user.id} schoolId={school.id} schoolYearId={year.id} />}{noTeacherInSection && <Notice tone="info" role="status">{NO_TEACHER_IN_SECTION}</Notice>}<SphereGrid items={dashboardCards.map(([label, value, tone]) => ({ label, value: data.generationReady ? value : undefined, missing: data.error ? "—" : undefined, tone, icon: studyDashboardCardIcons[label] }))} memory={`etudes|${user.id}|${school.id}|${year.id}`} /></section>}
    {activeTab === "teachers" && <StudyTeachersModule user={user} school={school} year={year} data={data} />}{activeTab === "students" && (selectedStudentId ? <StudentDetailPage studentId={selectedStudentId} user={user} data={appData} yearData={{ students: data.students, parents: appData.parents, feeTypes: appData.feeTypes, payments: appData.payments, auditLogs: appData.auditLogs }} year={year} school={school} updateData={updateData} onBack={() => setSelectedStudentId(undefined)} createId={createId} formatArchiveDate={formatArchiveDate} canLinkParent={false} showPayments={false} showParent={false} /> : <StudentsModule user={user} data={appData} yearData={{ students: data.students, parents: appData.parents }} school={school} year={year} updateData={updateData} onOpenStudent={setSelectedStudentId} uid={createId} formatArchiveDate={formatArchiveDate} allowedSections={userSectionIds(user)} capabilities={{ canCreate: false, canEdit: false, canArchive: false, canReactivate: false, canCreateParent: false, canManageOptions: false }} />)}{activeTab === "schedules" && <StudySchedulesModule user={user} school={school} year={year} data={data} refreshToken={refreshToken + hoursVersion} onOpenPeriods={() => setDrawer("periods")} />}
    {/* 14/12/2026 : Menu en familles, comme l'Administrateur. Mêmes outils, mêmes droits : seule la place change. L'assistant reste au-dessus. */}
    {activeTab === "menu" && <RoleMenuFamilies role="study_director" onLogout={onLogout} top={<><StudyAiAssistant user={user} school={school} year={year} data={data} /><PushNotificationSettings user={user} /></>} ready={menuReady} families={[
      roleFamily("ecole", "Périodes, vacances et années scolaires.", [
        { key: "periods", title: "Périodes & tranches horaires", description: "Périodes de cours et pauses de la journée.", icon: CalendarClock, keywords: "horaire periode", onOpen: () => setDrawer("periods") },
        schoolLeaveTool(school),
        { key: "years", title: "Année scolaire", description: "Consulter les archives en lecture seule.", icon: CalendarDays, keywords: "archives annee archivee", onOpen: () => setDrawer("school-years") },
      ]),
      roleFamily("personnes", "Enseignants, réunions, demandes et discipline.", [
        { key: "teacherPersonnel", title: "Personnels enseignants", description: "Fiches des enseignants de l’école.", icon: UsersRound, onOpen: () => setDrawer("teacher-personnel") },
        staffMeetingsTool(school),
        { key: "requests", title: "Demandes d’indisponibilité", description: "Demandes envoyées par les enseignants.", icon: UserRoundCheck, keywords: "indisponibilite absence", onOpen: () => setDrawer("requests") },
        studentAbsencesTool({ user, school, students: [] }),
        ...(isPrefectOfStudies(user) ? [{ key: "prefectDiscipline", title: "Discipline", description: "Sanctions et suivi disciplinaire.", icon: ShieldAlert, onOpen: () => setDrawer("prefect-discipline") }] : []),
      ]),
      roleFamily("argent", "Répartition des frais.", schoolFeeAllocationTool(user, school, feeAllocationVisible)),
      roleFamily("pedagogie", "Cotes, bulletins, visites et ressources.", [
        { key: "gradePublication", title: "Publication des cotes", description: "Publier les cotes validées par les titulaires.", icon: GraduationCap, keywords: "notes", onOpen: () => setDrawer("grade-publication") },
        { key: "classVisits", title: "Fiches de visite", description: writesVisits ? "Vos visites de classe et celles des conseillers." : "Visites de classe des conseillers.", icon: ClipboardCheck, keywords: "visite nouvelle fiche", onOpen: () => setDrawer("class-visits") },
        { key: "orientationNotes", title: "Notes de suivi (orientation)", description: writesNotes ? "Vos notes et celles du conseiller d’orientation." : "Notes du conseiller d’orientation.", icon: ClipboardCheck, keywords: "orientation note suivi", onOpen: () => setDrawer("orientation-notes") },
        { key: "ageHomogeneity", title: "Tableau d’homogénéité d’âge", description: "Âges des élèves, classe par classe.", icon: BarChart3, onOpen: () => setDrawer("age") },
        { key: "library", title: "Bibliothèque", description: "Cours et ressources éducatives externes.", icon: Library, onOpen: () => setDrawer("library") },
      ]),
      roleFamily("communication", "Messages et activités.", [
        { key: "messages", title: "Message", description: "Écrire et lire vos messages.", icon: MessageSquare, keywords: "messagerie", onOpen: () => setDrawer("messages") },
        { key: "history", title: "Historique", description: "Activités enregistrées pour ce compte.", icon: History, onOpen: () => setDrawer("activity-history") },
      ]),
      myOwnSpaceFamily({ user, school, staffChildren: true }),
    ]} />}
  </main>
  {drawer === "school-years" && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} currentYear={year} onClose={() => setDrawer(null)} />}
  {drawer === "prefect-discipline" && isPrefectOfStudies(user) && <AdminDrawer title="Discipline" closeLabel="Fermer la discipline" onClose={() => setDrawer(null)}><PrefectDisciplineContent uid={user.id} schoolId={school.id} schoolYearId={year.id} /></AdminDrawer>}
  {/* Lot 10 : fiches de visite des conseillers pédagogiques (sections du compte). Lot C (17/12) : la Direction écrit aussi les siennes. */}
  {drawer === "class-visits" && <AdminDrawer title="Fiches de visite" closeLabel="Fermer les fiches de visite" onClose={() => setDrawer(null)}><ClassVisitsContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: year.id }} canWrite={writesVisits} direction readOnlyYear={year.status === "archived"} pdf={{ school, year }} /></AdminDrawer>}
  {/* Lot 11 : notes de suivi confidentielles (élèves de ses sections). Lot C (17/12) : le Préfet et le Directeur des études écrivent aussi les leurs. */}
  {drawer === "orientation-notes" && <AdminDrawer title="Notes de suivi (orientation)" closeLabel="Fermer les notes de suivi" onClose={() => setDrawer(null)}><OrientationNotesContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: year.id }} canWrite={writesNotes} direction readOnlyYear={year.status === "archived"} pdf={{ school, year }} /></AdminDrawer>}
  {drawer === "library" && <LibraryDrawer audience="study_director" onClose={() => setDrawer(null)} />}
  {drawer === "messages" && <AdminDrawer title="Message" closeLabel="Fermer la messagerie" onClose={() => setDrawer(null)}><MessagesModule user={user} data={appData} yearData={{ parents: appData.parents, students: data.students, messages: appData.messages }} school={school} year={year} updateData={updateData} createId={createId} /></AdminDrawer>}
  {drawer === "grade-publication" && <GradePublicationDrawer school={school} year={year} classes={data.classes} subjects={data.subjects} onClose={() => setDrawer(null)} />}
  {drawer === "teacher-personnel" && <AdminDrawer title="Personnels enseignants" closeLabel="Fermer les personnels enseignants" onClose={() => { if (createTeacherOpen) setCreateTeacherOpen(false); else setDrawer(null); }}>{createTeacherOpen ? <StudyTeacherCreateContent user={user} school={school} year={year} appData={appData} updateData={updateData}/> : <>{isPrefectOfStudies(user) && <PrefectStaffContent uid={user.id} schoolId={school.id} schoolYearId={year.id} />}<PersonnelDrawerContent user={user} school={school} allowedRoles={["teacher"]} onCreatePersonnel={() => setCreateTeacherOpen(true)} createButtonLabel="Créer enseignant" /></>}</AdminDrawer>}
  {drawer === "age" && <AgeHomogeneityDrawer open onClose={() => setDrawer(null)} user={user} school={school} year={year} studentSource={data.students} classSource={data.classes} allowedSections={userSectionIds(user)} />}
  {drawer === "requests" && <StudyAvailabilityRequestsDrawer user={user} school={school} year={year} teachers={data.teachers} availabilities={data.availabilities} timetables={data.timetables} entries={data.timetableEntries} periods={data.periods} subjects={data.subjects} classes={data.classes} sourceClasses={data.sourceClasses} assignments={data.assignments} focusRequestId={focusedRequestId} onClose={() => {setDrawer(null);setFocusedRequestId(undefined)}} />}
  {drawer === "activity-history" && <AdminDrawer title="Historique" closeLabel="Fermer l’historique" onClose={() => setDrawer(null)}><ActivityHistoryContent user={user} data={appData} yearData={appData} role="study_director" schoolYearId={year.id} /></AdminDrawer>}{drawer === "periods" && <AdminDrawer title="Périodes & tranches horaires" closeLabel="Fermer" onClose={() => setDrawer(null)}><ReservedHoursSection user={user} school={school} year={year} data={data} refreshToken={refreshToken} onChanged={() => setHoursVersion((value) => value + 1)} /><StudyPeriodsModule user={user} school={school} year={year} data={data}/></AdminDrawer>}<StudyDirectorBottomNavigation activeTab={activeTab} onTab={setActiveTab}/></div>;
}

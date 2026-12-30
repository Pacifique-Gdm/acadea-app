import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { CalendarDays, CalendarRange, ClipboardCheck, ClipboardPenLine, Clock3, Users, UserRoundCheck, Library } from "lucide-react";
import { DashboardCard, SphereGrid, FormPanel, AdminDrawer, AcadeaSplash } from "../../components/ui";
import { RoleMenuFamilies, myOwnSpaceFamily, roleFamily, schoolFeeAllocationTool } from "../menu/RoleMenuFamilies";
import { ActivityHistoryContent } from "../../components/history/ActivityHistoryContent";
import { TeacherBottomNavigation } from "../../components/layout/TeacherBottomNavigation";
import type { TeacherTab } from "../../components/layout/teacherNavigation";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { orderedStudyDays, courseSuspension, schoolCivilDateLabel, schoolStudyDay, teacherNextAvailableCourse, studyDayLabels, teacherEntriesForDay, weeklyWorkload } from "./teacherPortalData";
import { publishedForTeacher } from "../../../api/_lib/unavailabilityCourses.js";
import { userSectionIds } from "../../utils/userSections";
import { useTeacherPortalData } from "./useTeacherPortalData";
import { TeacherAvailabilityRequestsDrawer } from "./TeacherAvailabilityRequestsDrawer";
import { TeacherGradingDrawer } from "./TeacherGradingDrawer";
import { TeacherStudentsDrawer } from "./TeacherStudentsDrawer";
import { GradeValidationContent } from "../studies/GradeValidationContent";
import { teacherClassScopeLabel } from "./teacherCourseLabels";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { useFeeAllocationMenu } from "../menu/FeeAllocationDrawer";
import { schoolWeekDate } from "../../../api/_lib/teacherAway.js";
import { schoolCivilDate } from "../../utils/schoolCivilDate";
import { useSchoolLeave } from "../leave/useSchoolLeave";
import { schoolLeaveTool } from "../leave/schoolLeaveTool";
import { MyMeetingsCard } from "../meetings/MyMeetingsCard";
import { dayKeyOf } from "../meetings/meetingView";
import { overlaps } from "../../../api/_lib/meetingRules.js";
import type { MyMeeting } from "../../services/staffMeetings";
import { studyClassSection } from "../studies/teacherAssignmentScope";
import { teacherDashboardYear } from "./teacherDashboardYear";
import { useTeacherSchoolYears } from "./useTeacherSchoolYears";
import { teacherMenuProfileState } from "./teacherMenuState";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { StaffChildrenContent } from "../../components/personnel/StaffChildrenContent";
import { Notice } from "../../components/ui/Notice";
import { useAdvisorData, type TeacherVisits } from "../advisors/advisorService";
import { TeacherVisitsDrawer, teacherVisitsBadge } from "./TeacherVisitsDrawer";
import { LoadingSkeleton } from "../../components/ui/Skeleton";

export function TeacherPortal({ user, school, year, appData, refreshToken = 0, renderHeader, renderEnvironmentBanner, onLogout }: { user: AppUser; school: School; year: SchoolYear; appData: AppData; refreshToken?: number; renderHeader: (state: { isRefreshing: boolean; refreshError: string; onOpenAvailabilityRequests: (requestId?: string) => void; onOpenSchedule?: () => void; onOpenClassVisit: (visitId: string) => void; retryFailed: () => unknown }) => ReactNode; renderEnvironmentBanner: () => ReactNode; onLogout: () => void }) {
  const [activeTab, setActiveTab] = useState<TeacherTab>("dashboard");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const tick = () => { setNow(new Date()); timeout = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 25); };
    timeout = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 25);
    return () => clearTimeout(timeout);
  }, []);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [focusedRequestId, setFocusedRequestId] = useState<string>();
  const [gradingOpen, setGradingOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);
  const [studentsOpen, setStudentsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  // 15/12/2026 : « Mes fiches de visite » ; lues par le serveur seulement quand le Menu est ouvert (nombre rouge).
  const [visitsOpen, setVisitsOpen] = useState(false);
  // 28/12/2026 (F5) : fiche à ouvrir directement, touchée dans la cloche.
  const [focusedVisitId, setFocusedVisitId] = useState<string>();
  const visitsData = useAdvisorData<TeacherVisits>("teacher-visits-list", { uid: user.id, schoolId: school.id, schoolYearId: year.id }, activeTab === "menu" || visitsOpen);
  const unreadVisits = teacherVisitsBadge(visitsData.value);
  const schoolYears = useTeacherSchoolYears(user, school.id);
  const resolvedYear = schoolYears.loading || schoolYears.error ? undefined : teacherDashboardYear(school, schoolYears.years);
  const civilDate = schoolCivilDate(now, school.timeZone);
  const currentSchoolDay = schoolCivilDateLabel(civilDate);
  const dashboardYear = resolvedYear?.status === "active" ? resolvedYear.year : undefined;
  const displayedYearId = activeTab === "dashboard" ? dashboardYear?.id ?? "" : year.id;
  const data = useTeacherPortalData(user, school.id, displayedYearId, refreshToken);
  const schoolLeave = useSchoolLeave(school.id, { refreshToken });
  const away = useMemo(() => schoolLeave.view && { personId: user.id, pauses: schoolLeave.view.pauses, leaves: schoolLeave.view.leaves ?? [] }, [schoolLeave.view, user.id]);
  const dashboardMessage = schoolYears.loading ? "Chargement de l’année scolaire active…"
    : schoolYears.error ? "Impossible de charger l’année scolaire active."
    : resolvedYear?.status === "missing" ? "Aucune année scolaire active n'est définie pour cet établissement."
    : resolvedYear?.status === "inconsistent" ? "Année scolaire active incohérente pour cet établissement."
    : !civilDate ? "Fuseau horaire de l’établissement non configuré ou invalide."
    : data.loading ? "Chargement des cours…"
    : data.error ? "Impossible de déterminer les cours aujourd’hui." : "";
  // Chargement : écran de chargement officiel (silhouettes grises), jamais le texte seul.
  const dashboardLoading = schoolYears.loading || (!schoolYears.error && resolvedYear?.status !== "missing" && resolvedYear?.status !== "inconsistent" && Boolean(civilDate) && data.loading);
  // Les chiffres attendent toujours leurs données, même si l'école n'a pas réglé son fuseau horaire.
  const figuresLoading = dashboardLoading || data.loading;
  const dashboardNotice = dashboardMessage && (dashboardLoading ? <LoadingSkeleton label={dashboardMessage} shape="line" /> : <p className="text-sm text-slate-500">{dashboardMessage}</p>);
  const canShowCourses = !dashboardMessage && data.activeTimetable?.schoolYearId === dashboardYear?.id;
  const periods = useMemo(() => [...data.periods].filter((item) => item.active).sort((left, right) => left.order - right.order), [data.periods]);
  const today = useMemo(() => canShowCourses ? teacherEntriesForDay(data.entries, periods, schoolStudyDay(now, school.timeZone)) : [], [canShowCourses, data.entries, periods, now, school.timeZone]);
  const next = useMemo(() => teacherNextAvailableCourse(canShowCourses ? data.entries : [], periods, now, school.timeZone, Boolean(data.activeTimetable), away, data.classes), [canShowCourses, data.entries, periods, now, school.timeZone, data.activeTimetable, away, data.classes]);
  // Lot 26b : le Menu reste toujours affiché ; seuls les boutons liés au profil pédagogique attendent.
  const menuProfile = teacherMenuProfileState(data);
  const { ready: menuReady, visible: feeAllocationVisible } = useFeeAllocationMenu(user, activeTab === "menu");
  const label = (items: Array<{ id: string; name: string }>, id: string, fallback: string) => items.find((item) => item.id === id)?.name ?? fallback;
  const classLabel = (classId: string, assignmentId: string) => { const name = label(data.classes, classId, "Classe non renseignée"); const assignment = data.assignments.find((item) => item.id === assignmentId); return assignment ? teacherClassScopeLabel(name, assignment, data.classes) : name; };
  const periodLabel = (id: string) => { const period = periods.find((item) => item.id === id); return period ? `${period.label} · ${period.startTime}–${period.endTime}` : "Période indisponible"; };
  const courseDetails = (entry: (typeof data.entries)[number], suspended = "") => <div key={entry.id} className="border-t border-slate-100 py-2 first:border-t-0 first:pt-0 last:pb-0"><p className="font-bold text-ink">{label(data.subjects, entry.subjectId, "Matière non renseignée")}{suspended && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{suspended}</span>}</p><p className="mt-1 text-sm text-slate-600">{classLabel(entry.classId, entry.assignmentId)} · {periodLabel(entry.periodId)}</p>{data.rooms.find((room) => room.id === entry.roomId)?.name && <p className="mt-1 text-xs font-semibold text-blue-700">Salle : {label(data.rooms, entry.roomId ?? "", "")}</p>}</div>;
  // Vacances de la section, congé ou indisponibilité validée : le cours reste dans l'horaire, avec la mention.
  const suspensionOn = (entry: (typeof data.entries)[number], date: string | null | undefined) => { const studyClass = data.classes.find((item) => item.id === entry.classId); return date ? courseSuspension(away, date, studyClass ? studyClassSection(studyClass, data.classes) : undefined, periods.find((item) => item.id === entry.periodId)) : ""; };
  // Réunion pendant un cours (R4) : une simple mention, l'horaire ne change pas.
  const coursesDuring = (meeting: MyMeeting) => { const day = dayKeyOf(meeting.date); return canShowCourses && day !== "sunday" ? teacherEntriesForDay(data.entries, periods, day).filter((entry) => { const period = periods.find((item) => item.id === entry.periodId); return Boolean(period && overlaps(period, meeting)) && !suspensionOn(entry, meeting.date); }).map((entry) => `${label(data.subjects, entry.subjectId, "Matière non renseignée")}, ${classLabel(entry.classId, entry.assignmentId)}`) : []; };
  const courseCard = (entry: (typeof data.entries)[number]) => <article key={entry.id} className="rounded border border-slate-200 bg-white p-4 shadow-sm">{courseDetails(entry, suspensionOn(entry, civilDate && schoolWeekDate(civilDate, entry.dayOfWeek)))}</article>;

  return <div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">{renderEnvironmentBanner()}{renderHeader({ isRefreshing: data.loading, refreshError: data.error, onOpenAvailabilityRequests: (requestId) => { setFocusedRequestId(requestId); setActiveTab("menu"); setRequestsOpen(true); }, onOpenSchedule: () => setActiveTab("schedule"), onOpenClassVisit: (visitId) => { setFocusedVisitId(visitId); setActiveTab("menu"); setVisitsOpen(true); visitsData.reload(); }, retryFailed: data.retry })}<main className="w-full min-w-0 flex-1 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
    {/* Menu : l'attente s'affiche dessous, les boutons ne descendent pas (25/12/2026). */}
    {data.loading && activeTab !== "menu" && <AcadeaSplash label="Chargement de votre espace Enseignant…" fullScreen={false} />}
    <ErrorNotice error={data.error} onRetry={data.retry} load="Vos cours et vos classes n'ont pas pu être chargés" />
    {!data.loading && !data.error && data.teacher && data.assignments.length === 0 && <section role="status" className="rounded border border-blue-200 bg-white p-4 text-sm text-slate-700"><h2>Aucune affectation pour l'année scolaire en cours</h2><p className="mt-2 whitespace-pre-line">{"Votre compte Enseignant est actif. Aucun cours ni aucune classe ne vous ont encore été attribués.\n\nVeuillez contacter l'administration de votre établissement pour connaître vos nouvelles affectations."}</p></section>}
    {activeTab === "dashboard" && <section className="grid gap-4">
      <div><h1>Accueil</h1><p className="note-titre">{school.name}{dashboardYear ? ` · Année scolaire ${dashboardYear.name}` : ""}</p></div>
      <SphereGrid items={[
        { label: "Cours aujourd'hui", value: figuresLoading ? undefined : canShowCourses ? today.length : "—", tone: "ciel" },
        { label: "Charge hebdomadaire", value: figuresLoading ? undefined : weeklyWorkload(data.assignments), unit: "périodes", tone: "ambre" },
        { label: "Affectations actives", value: figuresLoading ? undefined : data.assignments.length, tone: "vert" },
      ]} memory={`enseignant|${user.id}|${school.id}|${school.activeSchoolYearId ?? ""}|${currentSchoolDay?.weekday ?? ""}`} />
      {/* Sur toute la largeur : aucun vide sous « Prochain cours » (Pacifique, 15/12/2026). */}
      <MyMeetingsCard schoolId={school.id} refreshToken={refreshToken} courses={coursesDuring} />
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <DashboardCard title={currentSchoolDay?.weekday ? `Cours aujourd'hui – ${currentSchoolDay.weekday}` : "Cours aujourd'hui"} icon={CalendarDays}>{dashboardMessage ? dashboardNotice : !canShowCourses ? <p className="text-sm text-slate-500">Aucun horaire publié pour cette année scolaire.</p> : today.length ? <div className="grid gap-2">{today.map((entry) => courseDetails(entry, suspensionOn(entry, civilDate)))}</div> : <p className="text-sm text-slate-500">Aucun cours n'est programmé pour aujourd'hui.</p>}</DashboardCard>
        <DashboardCard title="Prochain cours" icon={Clock3} tone="bg-violet-50 text-violet-700">{dashboardMessage ? dashboardNotice : next.status === "before" || next.status === "during" || next.status === "between" || next.status === "future" ? <><p className="mb-2 text-sm font-semibold text-violet-700">{next.status === "during" ? "Cours en cours" : next.status === "future" ? `Prochain cours le : ${schoolCivilDateLabel(next.date)?.weekday} – ${schoolCivilDateLabel(next.date)?.date}` : next.status === "before" ? `Prochain cours le : ${currentSchoolDay?.weekday} – ${currentSchoolDay?.date}` : `Prochain cours le : ${currentSchoolDay?.weekday} – ${currentSchoolDay?.date}`}</p>{courseDetails(next.entry)}</> : <p className="text-sm text-slate-500">{next.status === "finished" ? "Vos cours de la journée sont terminés." : next.status === "no-courses" ? "Aucun prochain cours disponible." : next.status === "unpublished" ? "Aucun horaire publié pour cette année scolaire." : next.status === "overlap" ? "Des cours se chevauchent dans l’horaire publié. Contactez la Direction des études." : next.status === "incomplete" ? "Certaines périodes de l’horaire publié sont indisponibles." : "Fuseau horaire de l’établissement non configuré ou invalide."}</p>}</DashboardCard>
      </div>
    </section>}
    {!data.loading && data.teacher && activeTab === "courses" && <section className="grid gap-4"><div><h1>Mes cours</h1><p className="note-titre">Affectations définies par la Direction des études, en lecture seule.</p></div><FormPanel title=""><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.assignments.map((assignment) => <article key={assignment.id} className="rounded border border-slate-200 bg-white p-4 shadow-sm"><p className="font-bold text-ink">{label(data.subjects, assignment.subjectId, "Matière non renseignée")}</p><p className="mt-1 text-sm text-slate-600">{teacherClassScopeLabel(label(data.classes, assignment.classId, "Classe non renseignée"), assignment, data.classes)}</p><p className="mt-3 text-sm font-semibold text-blue-700">{assignment.weeklyPeriods} périodes/semaine</p>{assignment.preferredRoomId && <p className="mt-1 text-xs text-slate-500">Salle préférée : {label(data.rooms, assignment.preferredRoomId, "Non renseignée")}</p>}<span className="mt-3 inline-block rounded-full bg-green-100 px-2 py-1 text-xs font-semibold text-green-800">Actif</span></article>)}{data.assignments.length === 0 && <p className="text-sm text-slate-500">Aucune affectation active.</p>}</div></FormPanel></section>}
    {!data.loading && data.teacher && activeTab === "schedule" && <section className="grid gap-4" data-active-schedule-id={data.activeTimetable?.id ?? "none"}><div><h1>Mon horaire</h1><p className="note-titre">Horaire publié actif, en lecture seule.{data.activeTimetable ? ` Version ${data.activeTimetable.version}.` : ""}</p></div><FormPanel title="">{data.entries.length === 0 ? <p className="text-sm text-slate-500">Aucun horaire publié pour cette année scolaire.</p> : <div className="grid gap-4">{orderedStudyDays.map((day) => { const entries = teacherEntriesForDay(data.entries, periods, day); if (!entries.length) return null; return <section key={day} className="rounded border border-slate-200 bg-white p-4 shadow-sm"><h2>{studyDayLabels[day]}</h2><div className="mt-3 grid gap-2">{entries.map(courseCard)}</div></section>; })}</div>}</FormPanel></section>}
    {activeTab === "children" && <StaffChildrenContent school={school} />}
    {/* 14/12/2026 : Menu en familles, comme l'Administrateur. Mêmes outils ; ceux liés au profil pédagogique restent grisés tant qu'il n'est pas prêt. */}
    {activeTab === "menu" && <RoleMenuFamilies role="teacher" onLogout={onLogout} ready={menuReady} top={<PushNotificationSettings user={user} />}
      notices={!menuProfile.ready && !data.loading && <Notice tone="wait" role="status">{menuProfile.message}</Notice>}
      families={[
        roleFamily("ecole", "Années scolaires de l’établissement.", [
          { key: "years", title: "Année scolaire", description: "Consulter les archives en lecture seule.", icon: CalendarRange, keywords: "archives annee archivee", onOpen: () => setArchiveOpen(true) },
          schoolLeaveTool(school, "Pauses de l'école, vos congés et vos indisponibilités."),
        ]),
        roleFamily("argent", "Répartition des frais.", schoolFeeAllocationTool(user, school, feeAllocationVisible)),
        roleFamily("pedagogie", "Cotes, élèves, visites, demandes et ressources.", [
          { key: "grading", title: "Fiche de cotation", description: "Saisie et consolidation.", icon: ClipboardPenLine, keywords: "cotes notes", disabled: !menuProfile.ready, onOpen: () => setGradingOpen(true) },
          { key: "gradeValidation", title: "Validation des cotes", description: "Valider les cotes de ma classe.", icon: ClipboardCheck, keywords: "titulaire bulletin notes", disabled: !menuProfile.ready, onOpen: () => setValidationOpen(true) },
          { key: "students", title: "Mes élèves", description: "Suivi de mes classes.", icon: Users, disabled: !menuProfile.ready, onOpen: () => setStudentsOpen(true) },
          { key: "visits", title: "Mes fiches de visite", description: "Visites reçues, avec votre réponse.", icon: ClipboardCheck, keywords: "visite conseiller pedagogique", badge: unreadVisits, badgeLabel: `${unreadVisits} fiche${unreadVisits > 1 ? "s" : ""} à lire`, cardProps: { "data-teacher-visits-entry": "" }, onOpen: () => setVisitsOpen(true) },
          { key: "requests", title: "Mes demandes", description: "Indisponibilités.", icon: UserRoundCheck, keywords: "indisponibilite absence", disabled: !menuProfile.ready, onOpen: () => setRequestsOpen(true) },
          { key: "library", title: "Bibliothèque", description: "Ressources éducatives externes.", icon: Library, onOpen: () => setLibraryOpen(true) },
        ]),
        roleFamily("communication", "Ce qui a été fait.", [
          { key: "history", title: "Historique", description: "Vos activités.", icon: Clock3, onOpen: () => setHistoryOpen(true) },
        ]),
        myOwnSpaceFamily({ user, school }),
      ]}>{data.loading && <AcadeaSplash label="Chargement de votre espace Enseignant…" fullScreen={false} />}</RoleMenuFamilies>}
    {archiveOpen && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} currentYear={year} onClose={() => setArchiveOpen(false)} />}
    {requestsOpen&&data.teacher&&<TeacherAvailabilityRequestsDrawer user={user} school={school} year={year} teacher={data.teacher} weeklyClosed={publishedForTeacher(data.publishedSections ?? [], [...userSectionIds(user), ...data.assignments.flatMap((item) => { const schoolClass = data.classes.find((row) => row.id === item.classId); return schoolClass ? [studyClassSection(schoolClass)] : []; })])} timetable={{ entries: data.entries, periods, className: (entry) => classLabel(entry.classId, entry.assignmentId), subject: (entry) => label(data.subjects, entry.subjectId, "Matière non renseignée") }} focusRequestId={focusedRequestId} onClose={()=>{setRequestsOpen(false);setFocusedRequestId(undefined)}}/>}
    {gradingOpen&&data.teacher&&<TeacherGradingDrawer user={user} school={school} year={year} portalData={data} onClose={()=>setGradingOpen(false)}/>}
    {validationOpen&&<AdminDrawer title="Validation des cotes" closeLabel="Fermer la validation des cotes" onClose={()=>setValidationOpen(false)}><GradeValidationContent school={school} year={year} /></AdminDrawer>}
    {studentsOpen&&data.teacher&&<TeacherStudentsDrawer user={user} school={school} year={year} data={data} onClose={()=>setStudentsOpen(false)}/>}
    {visitsOpen&&<TeacherVisitsDrawer school={school} year={year} data={visitsData} focusVisitId={focusedVisitId} onClose={()=>{setVisitsOpen(false);setFocusedVisitId(undefined)}}/>}
    {libraryOpen&&<LibraryDrawer audience="teacher" onClose={()=>setLibraryOpen(false)}/>}
    {historyOpen&&<AdminDrawer title="Historique" closeLabel="Fermer l’historique" onClose={()=>setHistoryOpen(false)}><ActivityHistoryContent user={user} data={appData} yearData={appData} role="teacher" schoolYearId={year.id} /></AdminDrawer>}
  </main><TeacherBottomNavigation activeTab={activeTab} onTab={setActiveTab}/></div>;
}

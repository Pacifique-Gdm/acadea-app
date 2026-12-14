// Lot 10 : module du Conseiller pédagogique, construit à partir du module de la Direction des études.
// Gardé en lecture : Dashboard (compteurs), Enseignants (affectations), Élèves (sans argent), Horaires.
// Ajouté : cotes en lecture, fiches de visite de classe (ses fiches).
// Retiré : création d'enseignant, publication des cotes, périodes, écriture du calendrier, demandes d'indisponibilité.
// AUCUN accès à l'argent de l'école. Rechargement par la flèche ronde de l'en-tête (pas de bouton « Actualiser »).
import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { useState, type ReactNode } from "react";
import { BookOpenCheck, CalendarDays, GraduationCap, LogOut, MessageSquare, Library } from "lucide-react";
import { AppVersion } from "../../components/ui/AppVersion";
import { AdminDrawer, SphereGrid } from "../../components/ui";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { MobileBottomNavigation } from "../../components/layout/MobileBottomNavigation";
import { OwnPayrollEntry } from "../../components/personnel/OwnPayrollEntry";
import { StaffChildrenEntry } from "../../components/personnel/StaffChildrenContent";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { FeeAllocationEntry } from "../menu/FeeAllocationDrawer";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { MessagesModule } from "../messages/MessagesModule";
import { PublishedTimetableReadOnly } from "../studies/PublishedTimetableReadOnly";
import { AdvisorCalendarContent, AdvisorGradesContent, AdvisorStudentsContent, AdvisorTeachersContent, sectionsNote } from "./AdvisorContents";
import { ClassVisitsContent } from "./ClassVisitsContent";
import { NO_TEACHER_IN_SECTION } from "../studies/studyDashboardScope";
import { useAdvisorData, type AdvisorOverview, type ClassVisit } from "./advisorService";
import { pedagogicalAdvisorTabs, type PedagogicalAdvisorTab } from "./advisorNavigation";

type MenuDrawer = "students" | "grades" | "library" | "messages" | "calendar" | "school-years" | null;
const menuButton = "flex items-center gap-3 rounded border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600";

export function PedagogicalAdvisorPortal({ user, school, year, appData, updateData, createId, renderHeader, renderEnvironmentBanner, onLogout }: { user: AppUser; school: School; year: SchoolYear; appData: AppData; updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void; createId: (prefix: string) => string; renderHeader: () => ReactNode; renderEnvironmentBanner: () => ReactNode; onLogout: () => void }) {
  const [activeTab, setActiveTab] = useState<PedagogicalAdvisorTab>("dashboard");
  const [drawer, setDrawer] = useState<MenuDrawer>(null);
  const scope = { uid: user.id, schoolId: school.id, schoolYearId: year.id };
  const overview = useAdvisorData<AdvisorOverview>("advisor-overview", scope);
  const metrics = overview.value?.metrics;
  // Lot H : 6e carte « Visites de classe » (ses fiches de l'année ; même lecture que l'onglet « Visites »).
  const visits = useAdvisorData<{ visits: ClassVisit[] }>("class-visits-list", scope, activeTab === "dashboard");
  const cards = [
    ["Enseignants", metrics?.teachers, "indigo"],
    ["Matières utilisées", metrics?.subjects, "violet"],
    ["Affectations", metrics?.assignments, "vert"],
    ["Charge totale", metrics?.workload, "ambre"],
    ["Sans affectation", metrics?.teachersWithoutAssignment, "corail"],
  ] as const;
  const close = () => setDrawer(null);
  return <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-[#f6f8fb]">{renderEnvironmentBanner()}{renderHeader()}<main className="w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
    {activeTab === "dashboard" && <section className="grid gap-4">
      {overview.value && overview.value.sections.length > 0 && overview.value.metrics.teachers === 0 && <p role="status" className="rounded border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-700">{NO_TEACHER_IN_SECTION}</p>}
      <SphereGrid items={[
        ...cards.map(([label, value, tone]) => ({ label, value: value ?? (overview.error ? "—" : undefined), tone })),
        { label: "Visites de classe", value: visits.value?.visits.length ?? (visits.error ? "—" : undefined), tone: "turquoise", onClick: () => setActiveTab("visits") },
      ]} /></section>}
    {activeTab === "teachers" && <AdvisorTeachersContent overview={overview.value} loading={overview.loading} error={overview.error} onRetry={overview.retry} />}
    {activeTab === "visits" && <section className="grid gap-3"><h1 className="text-2xl font-bold text-ink">Fiches de visite</h1><ClassVisitsContent scope={scope} overview={overview.value} canWrite readOnlyYear={year.status === "archived"} /></section>}
    {activeTab === "schedules" && <section className="grid gap-3"><h1 className="text-2xl font-bold text-ink">Horaires</h1><p className="text-sm text-slate-600">Horaire publié, en lecture seule · {sectionsNote(overview.value?.sections)}</p><PublishedTimetableReadOnly user={user} school={school} year={year} /></section>}
    {activeTab === "menu" && <section className="grid gap-3">
      <button type="button" className={menuButton} onClick={() => setDrawer("students")}><GraduationCap className="h-5 w-5 shrink-0"/><strong>Élèves</strong></button>
      <button type="button" className={menuButton} onClick={() => setDrawer("grades")}><BookOpenCheck className="h-5 w-5 shrink-0"/><strong>Cotes (lecture)</strong></button>
      <OwnPayrollEntry user={user} school={school} />
      <StaffChildrenEntry school={school} />
      <FeeAllocationEntry user={user} schools={[school]} />
      <PushNotificationSettings user={user} />
      <button type="button" className={menuButton} onClick={() => setDrawer("library")}><Library className="h-5 w-5 shrink-0"/><strong>Bibliothèque</strong></button>
      <button type="button" className={menuButton} onClick={() => setDrawer("messages")}><MessageSquare className="h-5 w-5 shrink-0"/><strong>Message</strong></button>
      <button type="button" className={menuButton} onClick={() => setDrawer("calendar")}><CalendarDays className="h-5 w-5 shrink-0"/><strong>Calendrier scolaire</strong></button>
      <button type="button" className={menuButton + " w-full"} onClick={() => setDrawer("school-years")}><CalendarDays className="h-5 w-5 shrink-0"/><strong>Année scolaire</strong></button>
      <OwnPasswordEntry email={user.email} /><AppearanceSettings />
      <button type="button" onClick={onLogout} className="inline-flex w-full items-center justify-center gap-2 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500"><LogOut className="h-4 w-4"/> Déconnexion</button>
      <AppVersion />
    </section>}
  </main>
  {drawer === "students" && <AdminDrawer title="Élèves" closeLabel="Fermer les élèves" onClose={close}><AdvisorStudentsContent scope={scope} /></AdminDrawer>}
  {drawer === "grades" && <AdminDrawer title="Cotes (lecture)" closeLabel="Fermer les cotes" onClose={close}><AdvisorGradesContent scope={scope} /></AdminDrawer>}
  {drawer === "library" && <LibraryDrawer audience="study_director" onClose={close} />}
  {drawer === "messages" && <AdminDrawer title="Message" closeLabel="Fermer la messagerie" onClose={close}><MessagesModule user={user} data={appData} yearData={{ parents: [], students: [], messages: appData.messages }} school={school} year={year} updateData={updateData} createId={createId} /></AdminDrawer>}
  {drawer === "calendar" && <AdminDrawer title="Calendrier scolaire" closeLabel="Fermer le calendrier" onClose={close}><AdvisorCalendarContent user={user} school={school} year={year} /></AdminDrawer>}
  {drawer === "school-years" && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} onClose={close} />}
  <MobileBottomNavigation ariaLabel="Navigation Conseiller pédagogique" items={pedagogicalAdvisorTabs} activeId={activeTab} onSelect={setActiveTab} maxWidthClass="max-w-3xl" />
  </div>;
}

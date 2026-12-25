// Lot 10 : module du Conseiller pédagogique, construit à partir du module de la Direction des études.
// Gardé en lecture : Dashboard (compteurs), Enseignants (affectations), Élèves (sans argent), Horaires.
// Ajouté : cotes en lecture, fiches de visite de classe (ses fiches).
// Retiré : création d'enseignant, publication des cotes, périodes, écriture du calendrier, demandes d'indisponibilité.
// AUCUN accès à l'argent de l'école. Rechargement par la flèche ronde de l'en-tête (pas de bouton « Actualiser »).
import { useState, type ReactNode } from "react";
import { BookOpen, BookOpenCheck, CalendarDays, CalendarRange, ClipboardCheck, ClipboardList, Clock, GraduationCap, MessageSquare, Library, UserX, Users } from "lucide-react";
import { AdminDrawer, SphereGrid } from "../../components/ui";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { MobileBottomNavigation } from "../../components/layout/MobileBottomNavigation";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { useFeeAllocationVisible } from "../menu/FeeAllocationDrawer";
import { RoleMenuFamilies, myOwnSpaceFamily, roleFamily, schoolFeeAllocationTool } from "../menu/RoleMenuFamilies";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { MessagesModule } from "../messages/MessagesModule";
import { PublishedTimetableReadOnly } from "../studies/PublishedTimetableReadOnly";
import { AdvisorCalendarContent, AdvisorGradesContent, AdvisorStudentsContent, AdvisorTeachersContent, sectionsNote } from "./AdvisorContents";
import { ClassVisitsContent } from "./ClassVisitsContent";
import { NO_TEACHER_IN_SECTION } from "../studies/studyDashboardScope";
import { useAdvisorData, type AdvisorOverview, type ClassVisit } from "./advisorService";
import { pedagogicalAdvisorTabs, type PedagogicalAdvisorTab } from "./advisorNavigation";
import { Notice } from "../../components/ui/Notice";

type MenuDrawer = "students" | "grades" | "library" | "messages" | "calendar" | "school-years" | null;

export function PedagogicalAdvisorPortal({ user, school, year, appData, updateData, createId, renderHeader, renderEnvironmentBanner, onLogout }: { user: AppUser; school: School; year: SchoolYear; appData: AppData; updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void; createId: (prefix: string) => string; renderHeader: () => ReactNode; renderEnvironmentBanner: () => ReactNode; onLogout: () => void }) {
  const [activeTab, setActiveTab] = useState<PedagogicalAdvisorTab>("dashboard");
  const [drawer, setDrawer] = useState<MenuDrawer>(null);
  const scope = { uid: user.id, schoolId: school.id, schoolYearId: year.id };
  const overview = useAdvisorData<AdvisorOverview>("advisor-overview", scope);
  const metrics = overview.value?.metrics;
  // Lot H : 6e carte « Visites de classe » (ses fiches de l'année ; même lecture que l'onglet « Visites »).
  const visits = useAdvisorData<{ visits: ClassVisit[] }>("class-visits-list", scope, activeTab === "dashboard");
  // 16/12/2026 (Pacifique) : petites icônes, 3 cartes par rangée sur téléphone et ordinateur, comme l'Accueil de l'Administrateur.
  const cards = [
    ["Enseignants", metrics?.teachers, "indigo", Users],
    ["Matières utilisées", metrics?.subjects, "violet", BookOpen],
    ["Affectations", metrics?.assignments, "vert", ClipboardList],
    ["Charge totale", metrics?.workload, "ambre", Clock],
    ["Sans affectation", metrics?.teachersWithoutAssignment, "corail", UserX],
  ] as const;
  const close = () => setDrawer(null);
  const feeAllocationVisible = useFeeAllocationVisible(user);
  return <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-[#f6f8fb]">{renderEnvironmentBanner()}{renderHeader()}<main className="w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
    {activeTab === "dashboard" && <section className="grid gap-4">
      {overview.value && overview.value.sections.length > 0 && overview.value.metrics.teachers === 0 && <Notice tone="info" role="status">{NO_TEACHER_IN_SECTION}</Notice>}
      <SphereGrid items={[
        ...cards.map(([label, value, tone, icon]) => ({ label, value, missing: overview.error ? "—" : undefined, tone, icon })),
        { label: "Visites de classe", value: visits.value?.visits.length, missing: visits.error ? "—" : undefined, tone: "turquoise", icon: ClipboardCheck, onClick: () => setActiveTab("visits") },
      ]} memory={`pedagogique|${scope.uid}|${scope.schoolId}|${scope.schoolYearId}`} /></section>}
    {activeTab === "teachers" && <AdvisorTeachersContent overview={overview.value} loading={overview.loading} error={overview.error} onRetry={overview.retry} />}
    {/* 15/12/2026 : le titre est dans le contenu (« Fiches de visite », « Fiche de visite », « Nouvelle fiche de visite »). */}
    {activeTab === "visits" && <section className="grid gap-3"><ClassVisitsContent scope={scope} overview={overview.value} canWrite readOnlyYear={year.status === "archived"} page pdf={{ school, year }} /></section>}
    {activeTab === "schedules" && <section className="grid gap-3"><h1 className="text-2xl font-bold text-ink">Horaires</h1><p className="text-sm text-slate-600">Horaire publié, en lecture seule · {sectionsNote(overview.value?.sections)}</p><PublishedTimetableReadOnly user={user} school={school} year={year} /></section>}
    {/* 14/12/2026 : Menu en familles, comme l'Administrateur. Mêmes outils, mêmes droits : seule la place change. */}
    {activeTab === "menu" && <RoleMenuFamilies role="pedagogical_advisor" onLogout={onLogout} top={<PushNotificationSettings user={user} />} families={[
      roleFamily("ecole", "Calendrier et années scolaires.", [
        { key: "calendar", title: "Calendrier scolaire", description: "Jours de cours, congés et événements.", icon: CalendarDays, onOpen: () => setDrawer("calendar") },
        { key: "years", title: "Année scolaire", description: "Consulter les archives en lecture seule.", icon: CalendarRange, keywords: "archives annee archivee", onOpen: () => setDrawer("school-years") },
      ]),
      roleFamily("argent", "Répartition des frais.", schoolFeeAllocationTool(user, school, feeAllocationVisible)),
      roleFamily("pedagogie", "Élèves, cotes et ressources.", [
        { key: "students", title: "Élèves", description: "Élèves de vos sections, sans données d’argent.", icon: GraduationCap, onOpen: () => setDrawer("students") },
        { key: "grades", title: "Cotes (lecture)", description: "Cotes des élèves, en lecture seule.", icon: BookOpenCheck, keywords: "notes", onOpen: () => setDrawer("grades") },
        { key: "library", title: "Bibliothèque", description: "Cours et ressources éducatives externes.", icon: Library, onOpen: () => setDrawer("library") },
      ]),
      roleFamily("communication", "Échanges avec l’école.", [
        { key: "messages", title: "Message", description: "Écrire et lire vos messages.", icon: MessageSquare, keywords: "messagerie", onOpen: () => setDrawer("messages") },
      ]),
      myOwnSpaceFamily({ user, school, staffChildren: true }),
    ]} />}
  </main>
  {drawer === "students" && <AdminDrawer title="Élèves" closeLabel="Fermer les élèves" onClose={close}><AdvisorStudentsContent scope={scope} pdf={{ school, year }} /></AdminDrawer>}
  {drawer === "grades" && <AdminDrawer title="Cotes (lecture)" closeLabel="Fermer les cotes" onClose={close}><AdvisorGradesContent scope={scope} /></AdminDrawer>}
  {drawer === "library" && <LibraryDrawer audience="study_director" onClose={close} />}
  {drawer === "messages" && <AdminDrawer title="Message" closeLabel="Fermer la messagerie" onClose={close}><MessagesModule user={user} data={appData} yearData={{ parents: [], students: [], messages: appData.messages }} school={school} year={year} updateData={updateData} createId={createId} /></AdminDrawer>}
  {drawer === "calendar" && <AdminDrawer title="Calendrier scolaire" closeLabel="Fermer le calendrier" onClose={close}><AdvisorCalendarContent user={user} school={school} year={year} /></AdminDrawer>}
  {drawer === "school-years" && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} currentYear={year} onClose={close} />}
  <MobileBottomNavigation ariaLabel="Navigation Conseiller pédagogique" items={pedagogicalAdvisorTabs} activeId={activeTab} onSelect={setActiveTab} maxWidthClass="max-w-3xl" />
  </div>;
}

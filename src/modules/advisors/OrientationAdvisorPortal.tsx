// Lot 11 : module du Conseiller d'orientation, construit à partir du module de la Direction des études.
// Remplacé : Dashboard (élèves suivis, notes de suivi du mois). Gardé en lecture : Élèves (fiche sans argent).
// Ajouté : notes de suivi confidentielles, résultats en lecture.
// Retiré : Enseignants, Horaires, création d'enseignant, publication des cotes, périodes, écriture du calendrier,
// demandes d'indisponibilité. AUCUN accès à l'argent. Rechargement par la flèche ronde de l'en-tête.
import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarCheck, CalendarDays, CalendarRange, GraduationCap, MessageSquare, Library, NotebookPen, TrendingDown, UserCheck } from "lucide-react";
import { AdminDrawer, ErrorNotice, LoadingSkeleton, SphereGrid } from "../../components/ui";
import { PushNotificationSettings } from "../../components/notifications/PushNotificationPrompt";
import { MobileBottomNavigation } from "../../components/layout/MobileBottomNavigation";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { useFeeAllocationVisible } from "../menu/FeeAllocationDrawer";
import { RoleMenuFamilies, myOwnSpaceFamily, roleFamily, schoolFeeAllocationTool } from "../menu/RoleMenuFamilies";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { MessagesModule } from "../messages/MessagesModule";
import { localDateKey } from "../studies/prefectDashboard";
import { AdvisorCalendarContent, AdvisorStudentsContent, sectionsNote } from "./AdvisorContents";
import { OrientationNotesContent, orientationDashboard, orientationPriorities, ORIENTATION_DIFFICULTY_THRESHOLD } from "./OrientationNotesContent";
import { filterAdvisorStudents, useAdvisorData, type AdvisorResult, type AdvisorStudent, type OrientationNote } from "./advisorService";
import { orientationAdvisorTabs, type OrientationAdvisorTab } from "./advisorNavigation";

type MenuDrawer = "library" | "messages" | "calendar" | "school-years" | null;
const card = "rounded border border-slate-200 bg-white p-3 shadow-sm";

function AdvisorResultsContent({ scope }: { scope: { uid: string; schoolId: string; schoolYearId: string } }) {
  const { value, loading, error, retry } = useAdvisorData<{ sections: string[]; results: AdvisorResult[] }>("advisor-results", scope);
  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const rows = value?.results ?? [];
    const filtered = filterAdvisorStudents(rows.map((row) => ({ id: row.studentId, name: row.studentName, matricule: "", className: row.className, section: row.section, gender: "", status: "" })), search);
    const ids = new Set(filtered.map((row) => row.id));
    return rows.filter((row) => ids.has(row.studentId));
  }, [value, search]);
  return <div className="grid gap-3">
    <p className="text-sm text-slate-600">Résultats en lecture seule (dernière période complète de la classe) · {sectionsNote(value?.sections)}</p>
    <input className="input" placeholder="Rechercher un élève ou une classe" aria-label="Rechercher un résultat" value={search} onChange={(event) => setSearch(event.target.value)} />
    <ErrorNotice error={error} fallback="Résultats indisponibles." onRetry={retry} load="Les résultats n'ont pas pu être chargés" />
    {!value && loading && <LoadingSkeleton label="Chargement des résultats…" shape="rows" />}
    {value && shown.length === 0 && <p className={card}>Aucun résultat.</p>}
    {shown.slice(0, 300).map((row) => <article key={`${row.className}-${row.studentId}`} className={card}>
      <p className="font-semibold text-ink">{row.studentName} <span className="text-xs font-normal text-slate-500">· {row.className}</span></p>
      <p className="text-sm text-slate-600">{row.percentage === null ? "Pas encore de résultat complet" : `${row.percentage} % · ${row.rank}${row.rank === 1 ? "er" : "e"} sur ${row.evaluated} · ${row.slotLabel}`}</p>
    </article>)}
    {shown.length > 300 && <p className="text-xs text-slate-500">Seuls les 300 premiers résultats sont affichés : précisez la recherche.</p>}
  </div>;
}

export function OrientationAdvisorPortal({ user, school, year, appData, updateData, createId, renderHeader, renderEnvironmentBanner, onLogout }: { user: AppUser; school: School; year: SchoolYear; appData: AppData; updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void; createId: (prefix: string) => string; renderHeader: () => ReactNode; renderEnvironmentBanner: () => ReactNode; onLogout: () => void }) {
  const [activeTab, setActiveTab] = useState<OrientationAdvisorTab>("dashboard");
  const [drawer, setDrawer] = useState<MenuDrawer>(null);
  const scope = { uid: user.id, schoolId: school.id, schoolYearId: year.id };
  const notes = useAdvisorData<{ notes: OrientationNote[] }>("orientation-notes-list", scope, activeTab === "dashboard");
  const figures = notes.value ? orientationDashboard(notes.value.notes, localDateKey()) : undefined;
  // Lot H : 3 cartes de plus (mêmes lectures que les onglets « Élèves » et « Résultats »).
  const students = useAdvisorData<{ students: AdvisorStudent[] }>("advisor-students", scope, activeTab === "dashboard");
  const results = useAdvisorData<{ sections: string[]; results: AdvisorResult[] }>("advisor-results", scope, activeTab === "dashboard");
  const priorities = orientationPriorities(students.value?.students, results.value?.results, notes.value?.notes);
  // Chiffre absent : sphère d'attente pendant la lecture, « — » si la lecture a échoué.
  const notesMissing = notes.error ? "—" : undefined;
  const close = () => setDrawer(null);
  const feeAllocationVisible = useFeeAllocationVisible(user);
  return <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-[#f6f8fb]">{renderEnvironmentBanner()}{renderHeader()}<main className="w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
    {activeTab === "dashboard" && <section className="grid gap-4">
      <ErrorNotice error={notes.error} fallback="Notes de suivi indisponibles." onRetry={notes.retry} load="Les notes de suivi n'ont pas pu être chargées" />
      <ErrorNotice error={students.error} fallback="Élèves indisponibles." onRetry={students.retry} load="Les élèves n'ont pas pu être chargés" />
      <ErrorNotice error={results.error} fallback="Résultats indisponibles." onRetry={results.retry} load="Les résultats n'ont pas pu être chargés" />
      {/* 16/12/2026 (Pacifique) : petites icônes, 3 cartes par rangée sur téléphone et ordinateur. */}
      <SphereGrid items={[
        { label: "Élèves suivis", value: figures?.followedStudents, missing: notesMissing, tone: "turquoise", icon: UserCheck },
        { label: "Notes de suivi du mois", value: figures?.notesThisMonth, missing: notesMissing, tone: "indigo", icon: CalendarCheck },
        { label: "Notes de suivi (année)", value: figures?.totalNotes, missing: notesMissing, tone: "rose", icon: NotebookPen },
        { label: "Élèves de mes sections", value: priorities.students, missing: students.error ? "—" : undefined, tone: "bleu", icon: GraduationCap, onClick: () => setActiveTab("students") },
        { label: "Élèves en difficulté", value: priorities.struggling, missing: results.error ? "—" : undefined, tone: "ambre", icon: TrendingDown, detail: `moyenne < ${ORIENTATION_DIFFICULTY_THRESHOLD} % · dernière période complète`, onClick: () => setActiveTab("results") },
        { label: "En difficulté, sans suivi", value: priorities.strugglingWithoutNote, missing: results.error ? "—" : notesMissing, tone: "corail", icon: AlertTriangle, detail: "aucune note de suivi cette année", onClick: () => setActiveTab("notes") },
      ]} memory={`orientation|${scope.uid}|${scope.schoolId}|${scope.schoolYearId}`} /></section>}
    {activeTab === "students" && <section className="grid gap-3"><h1 className="text-2xl font-bold text-ink">Élèves</h1><AdvisorStudentsContent scope={scope} pdf={{ school, year }} /></section>}
    {activeTab === "notes" && <section className="grid gap-3"><h1 className="text-2xl font-bold text-ink">Notes de suivi</h1><OrientationNotesContent scope={scope} canWrite readOnlyYear={year.status === "archived"} pdf={{ school, year }} /></section>}
    {activeTab === "results" && <section className="grid gap-3"><h1 className="text-2xl font-bold text-ink">Résultats</h1><AdvisorResultsContent scope={scope} /></section>}
    {/* 14/12/2026 : Menu en familles, comme l'Administrateur. Mêmes outils, mêmes droits : seule la place change. */}
    {activeTab === "menu" && <RoleMenuFamilies role="orientation_advisor" onLogout={onLogout} top={<PushNotificationSettings user={user} />} families={[
      roleFamily("ecole", "Calendrier et années scolaires.", [
        { key: "calendar", title: "Calendrier scolaire", description: "Jours de cours, congés et événements.", icon: CalendarDays, onOpen: () => setDrawer("calendar") },
        { key: "years", title: "Année scolaire", description: "Consulter les archives en lecture seule.", icon: CalendarRange, keywords: "archives annee archivee", onOpen: () => setDrawer("school-years") },
      ]),
      roleFamily("argent", "Répartition des frais.", schoolFeeAllocationTool(user, school, feeAllocationVisible)),
      roleFamily("pedagogie", "Ressources éducatives.", [
        { key: "library", title: "Bibliothèque", description: "Cours et ressources éducatives externes.", icon: Library, onOpen: () => setDrawer("library") },
      ]),
      roleFamily("communication", "Échanges avec l’école.", [
        { key: "messages", title: "Message", description: "Écrire et lire vos messages.", icon: MessageSquare, keywords: "messagerie", onOpen: () => setDrawer("messages") },
      ]),
      myOwnSpaceFamily({ user, school, staffChildren: true }),
    ]} />}
  </main>
  {drawer === "library" && <LibraryDrawer audience="study_director" onClose={close} />}
  {drawer === "messages" && <AdminDrawer title="Message" closeLabel="Fermer la messagerie" onClose={close}><MessagesModule user={user} data={appData} yearData={{ parents: [], students: [], messages: appData.messages }} school={school} year={year} updateData={updateData} createId={createId} /></AdminDrawer>}
  {drawer === "calendar" && <AdminDrawer title="Calendrier scolaire" closeLabel="Fermer le calendrier" onClose={close}><AdvisorCalendarContent user={user} school={school} year={year} /></AdminDrawer>}
  {drawer === "school-years" && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} currentYear={year} onClose={close} />}
  <MobileBottomNavigation ariaLabel="Navigation Conseiller d'orientation" items={orientationAdvisorTabs} activeId={activeTab} onSelect={setActiveTab} maxWidthClass="max-w-3xl" />
  </div>;
}

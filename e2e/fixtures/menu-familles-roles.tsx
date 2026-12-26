// Page d'essai locale (données fictives, aucune base) : vrais écrans de chaque rôle, pour voir le Menu en familles.
// Choix du rôle : ?role=cashier | teacher | parent | study_director | discipline_director | pedagogical_advisor | orientation_advisor | coordination_admin
import { createRoot } from "react-dom/client";
import { Header } from "../../src/components/layout/Header";
import { BottomNavigation } from "../../src/components/layout/BottomNavigation";
import { MenuModule } from "../../src/modules/menu/MenuModule";
import { TeacherPortal } from "../../src/modules/teacher/TeacherPortal";
import { ParentPortal } from "../../src/modules/parent/ParentPortal";
import { StudyDirectorPortal } from "../../src/modules/studies/StudyDirectorPortal";
import { DisciplinePortal } from "../../src/modules/discipline/DisciplinePortal";
import { PedagogicalAdvisorPortal } from "../../src/modules/advisors/PedagogicalAdvisorPortal";
import { OrientationAdvisorPortal } from "../../src/modules/advisors/OrientationAdvisorPortal";
import { CoordinationMenu } from "../../src/modules/coordination/CoordinationMenu";
import { PublishedTimetableDrawerEntry } from "../../src/modules/studies/PublishedTimetableReadOnly";
import type { AppData, AppUser, Coordination, School, SchoolYear } from "../../src/types";
import { PersonnelPaymentForm } from "../../src/components/personnel/PersonnelPaymentForm";
import { PersonnelPaymentHistory } from "../../src/components/personnel/PersonnelPaymentHistory";
import { PersonnelPayrollHistory } from "../../src/components/personnel/PersonnelPayrollHistory";
import { signInAnonymously } from "firebase/auth";
import { auth } from "../../src/firebase";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const role = (params.get("role") ?? "cashier") as AppUser["role"];
// Pour l'essai du drawer « Année scolaire » : personne connectée fictive (jeton d'essai), activée par Playwright juste
// avant d'ouvrir le drawer, pour lire les archives fictives que l'essai renvoie à la place du serveur.
(window as unknown as { activerArchivesEssai: () => void }).activerArchivesEssai = () => { if (auth) Object.defineProperty(auth, "currentUser", { configurable: true, get: () => ({ uid: "essai", getIdToken: async () => "jeton-essai" }) }); };
const year: SchoolYear = { id: "annee-essai", schoolId: "ecole-essai", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-01", status: "active" };
const school: School = { id: "ecole-essai", name: "Complexe Scolaire Les Étoiles", address: "12, avenue des Écoles, Lubumbashi", email: "", phone: "+243 900 000 000", activeSchoolYearId: year.id, status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0 };
const user: AppUser = { id: "essai", name: "Marie KABILA", email: "marie.kabila@example.invalid", role, schoolId: school.id, status: "active", parentId: "parent-essai", studyFunction: "prefect_of_studies" } as AppUser;
const data = { users: [user], schools: [school], schoolYears: [year], students: [], parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] } as unknown as AppData;
const roleLabels = new Proxy({}, { get: () => "Rôle d'essai" }) as Record<AppUser["role"], string>;
const noop = () => undefined;
const header = () => <Header user={user} data={data} yearData={data} school={school} year={year} unreadNotifications={0} notificationsOpen={false} isRefreshing={false} refreshError=""
  onRefresh={noop} onToggleNotifications={noop} onCloseNotifications={noop} onRealtimeNotifications={noop} onRealtimeMessages={noop} roleLabels={roleLabels} />;
const banner = () => null;
const tabButton = (onClick: () => void) => <nav className="fixed inset-x-0 bottom-0 border-t bg-white p-2"><button type="button" data-fixture-menu onClick={onClick}>Menu</button></nav>;

function Fixture() {
  if (params.get("ecran") === "paie") return <main className="p-3"><PersonnelPayrollHistory schools={[school]} allowEdit /></main>;
  if (params.get("ecran") === "paiements") return <PersonnelPaymentHistory beneficiaryId="b" school={school} onClose={noop} />;
  if (params.get("ecran") === "payer") return <main className="p-3"><PersonnelPaymentForm school={school} year={year} /></main>;
  if (role === "teacher") return <TeacherPortal user={user} school={school} year={year} appData={data} renderHeader={header} renderEnvironmentBanner={banner} onLogout={noop} />;
  if (role === "pedagogical_advisor") return <PedagogicalAdvisorPortal user={user} school={school} year={year} appData={data} updateData={noop} createId={() => "id"} renderHeader={header} renderEnvironmentBanner={banner} onLogout={noop} />;
  if (role === "orientation_advisor") return <OrientationAdvisorPortal user={user} school={school} year={year} appData={data} updateData={noop} createId={() => "id"} renderHeader={header} renderEnvironmentBanner={banner} onLogout={noop} />;
  if (role === "study_director") return <StudyDirectorPortal user={user} school={school} year={year} appData={data} updateData={noop} createId={() => "id"} formatArchiveDate={() => ""} renderHeader={header} renderEnvironmentBanner={banner} onLogout={noop} />;
  if (role === "parent") return <ParentPortal user={user} data={data} yearData={data} school={school} year={year} updateData={noop} onLogout={noop} renderEnvironmentBanner={banner}
    renderHeader={header as never} renderBottomNavigation={(_tab, onTab) => tabButton(() => onTab("menu"))} renderActivityHistory={() => null} createId={() => "id"} maxValveDocumentBytes={1000} />;
  if (role === "discipline_director") return <DisciplinePortal user={user} data={data} yearData={data as never} school={school} year={year} updateData={noop} onRefresh={noop} isRefreshing={false} refreshError=""
    showInstallButton={false} onInstallPwa={noop} onLogout={noop} EnvironmentBannerComponent={() => null} renderHeader={header as never}
    DisciplineBottomNavigationComponent={({ onTab }) => tabButton(() => onTab("menu"))} MessagesModuleComponent={() => null} createId={() => "id"}
    selectAttendanceSettingsForYear={() => undefined} maxValveDocumentBytes={1000} renderPublishedTimetable={() => <PublishedTimetableDrawerEntry user={user} school={school} year={year} />} />;
  if (role === "coordination_admin") {
    const coordination = { id: "coord-essai", name: "Coordination des Étoiles", schoolIds: [school.id], status: "active" } as unknown as Coordination;
    return <div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">{header()}<main className="w-full min-w-0 flex-1 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
      <CoordinationMenu coordination={coordination} schools={[school]} selectedSchoolId="" principalCoordinatorName="Marie KABILA" user={{ ...user, schoolId: undefined } as AppUser} onLogout={noop} />
    </main></div>;
  }
  return <div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">{header()}
    <main className="acadea-mobile-tables w-full min-w-0 flex-1 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
      <MenuModule user={user} data={data} yearData={data} school={school} years={[year]} selectedYear={year} onYearChange={noop} updateData={noop} onLogout={noop}
        valvesUploadsEnabled onCreateParentFromDirectory={noop} onEditParentFromDirectory={noop} createId={() => "id-essai"}
        nextSchoolYearDefaults={() => ({ name: "2027-2028", startsAt: "", endsAt: "" })} schoolEducationLevelChoices={[]} feeTargetHasOption={() => false}
        formatFeeTargetLabel={() => "Classe"} renderFinancialReport={() => null} renderActivityHistory={() => null} maxValveDocumentBytes={1000} onOpenBiometrics={noop} />
    </main>
    <BottomNavigation user={user} activeTab="menu" showInstallButton={false} onInstallPwa={noop} onTab={noop} />
  </div>;
}

const show = () => createRoot(document.getElementById("root")!).render(<Fixture />);
// ?connecte=1 (26/12/2026) : compte anonyme de l'émulateur local, connecté avant le premier affichage ; l'essai répond à la place du serveur.
if (params.has("connecte") && auth?.emulatorConfig) void signInAnonymously(auth).then(show);
else show();

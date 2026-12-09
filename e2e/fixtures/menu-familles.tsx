// Page d'essai locale (données fictives, aucune base) : en-tête, colonne et Menu de l'Administrateur réels.
import { createRoot } from "react-dom/client";
import { Header } from "../../src/components/layout/Header";
import { BottomNavigation } from "../../src/components/layout/BottomNavigation";
import { MenuModule } from "../../src/modules/menu/MenuModule";
import { StaffChildrenEntry } from "../../src/components/personnel/StaffChildrenContent";
import type { AppData, AppUser, School, SchoolYear } from "../../src/types";
import "../../src/styles.css";

const year: SchoolYear = { id: "annee-essai", schoolId: "ecole-essai", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-01", status: "active" };
const school: School = { id: "ecole-essai", name: "Complexe Scolaire Les Étoiles", address: "12, avenue des Écoles, Lubumbashi", email: "", phone: "+243 900 000 000", activeSchoolYearId: year.id, status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0 };
const user: AppUser = { id: "admin-essai", name: "Marie KABILA", email: "marie.kabila@example.invalid", role: "school_admin", schoolId: school.id, status: "active" };
const data = { users: [user], schools: [school], schoolYears: [year], students: [], parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] } as unknown as AppData;
const roleLabels = new Proxy({}, { get: () => "Administrateur d'école" }) as Record<AppUser["role"], string>;
const noop = () => undefined;

function Fixture() {
  return <div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">
    <Header user={user} data={data} yearData={data} school={school} year={year} unreadNotifications={0} notificationsOpen={false} isRefreshing={false} refreshError=""
      onRefresh={noop} onToggleNotifications={noop} onCloseNotifications={noop} onRealtimeNotifications={noop} onRealtimeMessages={noop} roleLabels={roleLabels} />
    <main className="acadea-mobile-tables w-full min-w-0 flex-1 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
      <div className="grid gap-6">
        <MenuModule user={user} data={data} yearData={data} school={school} years={[year]} selectedYear={year} onYearChange={noop} updateData={noop} onLogout={noop}
          valvesUploadsEnabled onCreateParentFromDirectory={noop} onEditParentFromDirectory={noop} createId={() => "id-essai"}
          nextSchoolYearDefaults={() => ({ name: "2027-2028", startsAt: "", endsAt: "" })} schoolEducationLevelChoices={[]} feeTargetHasOption={() => false}
          formatFeeTargetLabel={() => "Classe"} renderFinancialReport={() => null} renderActivityHistory={() => null} maxValveDocumentBytes={1000} onOpenBiometrics={noop}
          renderStaffChildren={() => <StaffChildrenEntry school={school} menu="admin" />} />
      </div>
    </main>
    <BottomNavigation user={user} activeTab="menu" showInstallButton={false} onInstallPwa={noop} onTab={noop} />
  </div>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);

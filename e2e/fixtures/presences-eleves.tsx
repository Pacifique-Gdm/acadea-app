// Page d'essai locale (25/12/2026) : présence des élèves et réglages de l'heure limite. Composants réels, données fictives.
// ?ecran=semaine|reglages|messages|enregistrer&theme=clair|sombre
import { createRoot } from "react-dom/client";
import { AttendanceSettingsDrawer } from "../../src/components/discipline/AttendanceSettingsDrawer";
import { DisciplineAttendanceDrawer } from "../../src/components/discipline/DisciplineAttendanceDrawer";
import { MessageDrawerContent } from "../../src/components/messages/MessageDrawerContent";
import { PresenceDeskPage } from "../../src/modules/biometrics/PresenceDeskPage";
import type { AppNotification, AppUser, AttendanceRecord, AttendanceSettings, School, SchoolClassRecord, SchoolYear, Student } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import { startCoupureMots } from "../../src/utils/coupureMots";

startCoupureMots(); // Comme le vrai site : textes justifiés.

const params = new URLSearchParams(location.search);
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
declare global { interface Window { __relu?: AttendanceRecord[]; __donnees: { students: Student[]; attendance: AttendanceRecord[]; classes: SchoolClassRecord[]; settings: AttendanceSettings; notifications?: AppNotification[] } } }
const school = { id: "a", name: "Complexe Scolaire Essai", schoolType: "Primaire et Secondaire", educationLevels: ["Primaire", "Secondaire"], timeZone: "Africa/Kinshasa" } as unknown as School;
const year = { id: "y", name: "2026-2027", schoolId: "a" } as unknown as SchoolYear;
const { students, attendance, classes, settings } = window.__donnees;

createRoot(document.getElementById("root")!).render(<main className="grid min-w-0 gap-4 bg-[#f6f8fb] px-3 py-5 sm:px-6">
  {params.get("ecran") === "enregistrer" ? <PresenceDeskPage schoolId="a" scope="students" startUnregistered />
    : params.get("ecran") === "messages" ? <MessageDrawerContent user={{ id: "moi", name: "Compte Fictif", role: params.get("role") ?? "discipline_director", schoolId: "a" } as unknown as AppUser} data={{ users: [] }} school={school}
      yearData={{ auditLogs: [], messages: [], notifications: window.__donnees.notifications ?? [], parents: [], students, users: [] }} roleLabels={{} as Record<AppUser["role"], string>} onOpenArrivalTime={() => undefined} onOpenUnregisteredStudents={() => undefined} />
    : params.get("ecran") === "reglages"
    ? <AttendanceSettingsDrawer school={school} year={year} user={{ id: "dd", name: "Directeur Fictif", role: "discipline_director", schoolId: "a", sectionIds: [] } as unknown as AppUser} students={students} settings={settings} onSave={async () => undefined} />
    : <DisciplineAttendanceDrawer students={students} attendance={attendance} classRecords={classes} settings={settings} school={school} year={year} onSaveManualAttendance={async () => ({ created: 0, existing: 0, failed: 0 })} loadDayPassages={async () => []}
      onReadDay={window.__relu ? async () => window.__relu! : undefined} />}
</main>);

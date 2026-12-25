// Page d'essai locale (24/12/2026) : onglet Présence du Directeur de discipline, une carte par classe.
// Composant réel, données fictives, aucune base ni serveur. ?theme=clair|sombre
import { createRoot } from "react-dom/client";
import { DisciplineAttendanceDrawer } from "../../src/components/discipline/DisciplineAttendanceDrawer";
import { DisciplineBottomNavigation } from "../../src/components/layout/DisciplineBottomNavigation";
import type { AttendanceRecord, School, SchoolClassRecord, SchoolYear, Student } from "../../src/types";
import { startLateralLayout } from "../../src/utils/affichageLateral";
import "../../src/styles.css";

if (new URLSearchParams(location.search).get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
startLateralLayout();

const scope = { schoolId: "ecole-essai", schoolYearId: "annee-essai" };
const school = { id: "ecole-essai", name: "Complexe Scolaire Essai", schoolType: "Maternelle, Primaire et Secondaire", educationLevels: ["Primaire", "Secondaire"], timeZone: "Africa/Lubumbashi" } as unknown as School;
const year = { id: "annee-essai", name: "2026-2027", schoolId: "ecole-essai" } as unknown as SchoolYear;
const noms = ["Kabeya", "Ilunga", "Mwamba", "Ngalula", "Tshibangu", "Kalala", "Mbuyi", "Kasongo", "Lukusa", "Mutombo", "Banza", "Kapinga"];
const prenoms = ["Béatrice", "Jean", "Grâce", "Paul", "Ruth", "David", "Esther", "Joël", "Sarah", "Daniel", "Merveille", "Caleb"];
// Deux classes à option, puis une classe dont les sous-classes A et B sont fermées : leurs 10 élèves partagent une carte, les 2 autres ont la leur.
const groupes = [
  { className: "1ère Humanité", option: "Mécanique", section: "Secondaire" },
  { className: "1ère Humanité", option: "Pédagogie générale", section: "Secondaire" },
  { className: "5ème Primaire", section: "Primaire", classId: "cinquieme" },
];
const students = groupes.flatMap((groupe, rang) => noms.map((nom, index) => ({
  ...scope, ...groupe, id: `eleve-${rang}-${index}`, nom, postnom: noms[(index + 4 + rang) % noms.length], prenom: prenoms[(index + rang) % prenoms.length],
  matricule: `ACD-27-${String(100 + rang * 20 + index).padStart(4, "0")}`, sexe: index % 2 ? "M" : "F", status: "ACTIVE",
  ...(rang === 2 && index < 10 ? { subClassId: index % 2 ? "cinquieme-b" : "cinquieme-a" } : {}),
}))) as unknown as Student[];
const classRecords = [
  { ...scope, id: "cinquieme", name: "5ème Primaire", section: "Primaire", active: true },
  ...["A", "B"].map((label) => ({ ...scope, id: `cinquieme-${label.toLowerCase()}`, name: "5ème Primaire", section: "Primaire", parentClassId: "cinquieme", subClassLabel: label, active: false })),
] as unknown as SchoolClassRecord[];
const statuts = ["present", "present", "late", "present", "absent"] as const;
const attendance = students.flatMap((student, index) => ["2026-12-21", "2026-12-22"].map((attendanceDate, day) => ({
  ...scope, id: `a-${index}-${day}`, studentId: student.id, attendanceDate, status: statuts[(index + day) % 5], source: "biometric", recordedAt: `${attendanceDate}T05:50:00Z`,
}))) as unknown as AttendanceRecord[];
const noop = () => undefined;

// Même cadre que DisciplinePortal.tsx : en-tête, zone principale qui défile, barre du bas (téléphone vertical).
createRoot(document.getElementById("root")!).render(<div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">
  <header className="h-14 shrink-0 border-b border-slate-200 bg-white px-3 py-3 text-sm font-bold text-ink">Complexe Scolaire Essai</header>
  <main className="grid w-full min-w-0 flex-1 gap-4 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8"><div className="min-w-0">
    <DisciplineAttendanceDrawer classRecords={classRecords} students={students} attendance={attendance} school={school} year={year} onSaveManualAttendance={async () => ({ created: 0, existing: 0, failed: 0 })} loadDayPassages={async () => []} initialConnection={{ connected: true, since: "2026-09-01" }} />
  </div></main>
  <DisciplineBottomNavigation activeTab="attendance" showInstallButton={false} onInstallPwa={noop} onTab={noop} />
</div>);

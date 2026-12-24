// Page d'essai locale (23/12/2026) : « Présence manuelle exceptionnelle » et « Sanctions » du Directeur de discipline,
// composants réels, données fictives, aucune base ni serveur. ?ecran=presence|sanctions&theme=clair|sombre
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import { DisciplineAttendanceDrawer } from "../../src/components/discipline/DisciplineAttendanceDrawer";
import { DisciplineStatus } from "../../src/components/discipline/DisciplineStatus";
import { DisciplineBottomNavigation } from "../../src/components/layout/DisciplineBottomNavigation";
import { PhoneBackHost } from "../../src/components/layout/PhoneBackHost";
import type { AttendanceRecord, DisciplineSanction, School, SchoolClassRecord, SchoolYear, Student } from "../../src/types";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const ecran = params.get("ecran") ?? "presence";
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }

const school = { id: "ecole-essai", name: "Complexe Scolaire Essai", schoolType: "Maternelle, Primaire et Secondaire", educationLevels: ["Primaire", "Secondaire"], timeZone: "Africa/Lubumbashi" } as unknown as School;
const year = { id: "annee-essai", name: "2026-2027", schoolId: "ecole-essai" } as unknown as SchoolYear;
const noms = ["Kabeya", "Ilunga", "Mwamba", "Ngalula", "Tshibangu", "Kalala", "Mbuyi", "Kasongo", "Lukusa", "Mutombo", "Banza", "Kapinga", "Nsenga", "Kanku", "Mukendi"];
const prenoms = ["Béatrice", "Jean", "Grâce", "Paul", "Ruth", "David", "Esther", "Joël", "Sarah", "Daniel", "Merveille", "Caleb", "Divine", "Josué", "Naomi"];
const classes = [["1ère année primaire", ""], ["2ème année primaire", ""], ["6ème Humanité", "Scientifique"]];
const students = [...noms, ...noms].map((nom, index) => ({ id: `eleve-${index}`, schoolId: "ecole-essai", schoolYearId: "annee-essai", nom, postnom: noms[(index + 4) % noms.length], prenom: prenoms[index % prenoms.length], matricule: `ACD-27-${String(100 + index).padStart(4, "0")}`, className: classes[Math.floor(index / 10)][0], option: classes[Math.floor(index / 10)][1] || undefined, sexe: index % 2 ? "M" : "F" })) as unknown as Student[];
// Un nom très long, pour vérifier qu'il est coupé proprement (points de suspension) sans rien faire déborder.
students.splice(3, 0, { id: "eleve-long", schoolId: "ecole-essai", schoolYearId: "annee-essai", nom: "Mukendi-Tshilombo", postnom: "Kalambayi Mwanza-Ngoyi", prenom: "Béatrice-Merveille Divine", matricule: "ACD-27-0999", className: "1ère année primaire", sexe: "F" } as unknown as Student);
const classRecords = [{ id: "classe-vide", schoolId: "ecole-essai", schoolYearId: "annee-essai", name: "3ème année primaire", section: "Primaire", active: true }] as unknown as SchoolClassRecord[];
// Mardi 22/12/2026 : 8 élèves de « 1ère année primaire » déjà marqués (empreinte) ; 3 ne le sont pas.
const attendance = students.slice(0, 8).map((student, index) => ({ id: `a-${index}`, schoolId: "ecole-essai", schoolYearId: "annee-essai", studentId: student.id, attendanceDate: "2026-12-22", status: index === 4 ? "late" : "present", source: "biometric", recordedAt: "2026-12-22T05:50:00Z" })) as unknown as AttendanceRecord[];
const sanctions = students.slice(0, 5).map((student, index) => ({ id: `s-${index}`, schoolId: "ecole-essai", schoolYearId: "annee-essai", studentId: student.id, studentName: `${student.nom} ${student.prenom}`, className: student.className, reason: "Retards répétés", description: "", sanctionType: "Avertissement", duration: 2, startDate: `2026-12-1${index}`, expectedEndDate: `2026-12-2${index}`, status: index % 2 ? "completed" : "active", recurrenceNumber: 1, createdBy: "u", createdByName: "Directeur de discipline", createdAt: `2026-12-1${index}T08:00:00Z` })) as unknown as DisciplineSanction[];
const noop = () => undefined;
// Enregistrement fictif : compte les présences créées et garde celles qui existent déjà (même règle que le portail).
const saved = new Set(attendance.map((record) => `${record.studentId}__${record.attendanceDate}`));
const saveManual = async (inputs: { studentId: string; attendanceDate: string }[]) => {
  let created = 0, existing = 0;
  for (const input of inputs) { const key = `${input.studentId}__${input.attendanceDate}`; if (saved.has(key)) existing += 1; else { saved.add(key); created += 1; } }
  (window as unknown as { __enregistrees: unknown[] }).__enregistrees = inputs;
  return { created, existing, failed: 0 };
};

function Portail({ children, onglet }: { children: ReactNode; onglet: "attendance" | "status" }) {
  // Même cadre que DisciplinePortal.tsx : en-tête, zone principale qui défile, barre du bas.
  return <div className="flex h-screen flex-col overflow-hidden bg-[#f6f8fb]">
    <header className="h-14 shrink-0 border-b border-slate-200 bg-white px-3 py-3 text-sm font-bold text-ink">Complexe Scolaire Essai</header>
    <main className="grid w-full min-w-0 flex-1 gap-4 overflow-y-auto px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">{children}</main>
    <DisciplineBottomNavigation activeTab={onglet} showInstallButton={false} onInstallPwa={noop} onTab={noop} />
  </div>;
}

function Fixture() {
  if (ecran === "sanctions") return <Portail onglet="status"><DisciplineStatus students={students} sanctions={sanctions} onNewSanction={noop} onOpenStudent={noop} onExportPdf={async () => undefined} /></Portail>;
  return <Portail onglet="attendance"><div className="min-w-0">
    <DisciplineAttendanceDrawer classRecords={classRecords} students={students} attendance={attendance} school={school} year={year} onSaveManualAttendance={saveManual as never} loadDayPassages={async () => []} initialConnection={{ connected: true, since: "2026-12-01" }} />
  </div></Portail>;
}
// Retour du téléphone comme dans l'application (App.tsx monte PhoneBackHost) : history.back ferme un seul niveau.
createRoot(document.getElementById("root")!).render(<><Fixture /><PhoneBackHost /></>);

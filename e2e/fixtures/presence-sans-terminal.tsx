// Page d'essai locale (24/12/2026) : présences d'une école SANS terminal connecté, puis connectée. Composants réels, données
// fictives ; les réponses du serveur sont remplacées par l'essai. ?ecran=eleves|personnel|empreintes-personnel|empreintes-eleves|passages-super-admin|terminaux-super-admin&theme=clair|sombre&tiroir=1 (dans un tiroir, comme dans le Menu)
// &semaine=lente : la lecture d'un jour prend 3 secondes (présence manuelle d'une classe)
import { createRoot } from "react-dom/client";
import { DisciplineAttendanceDrawer } from "../../src/components/discipline/DisciplineAttendanceDrawer";
import { AdminDrawer } from "../../src/components/ui/AdminDrawer";
import { StaffAttendanceSheet } from "../../src/modules/biometrics/StaffAttendanceSheet";
import { PresenceDeskPage } from "../../src/modules/biometrics/PresenceDeskPage";
import { PlatformPassagesScreen, PlatformTerminalsScreen } from "../../src/modules/platform/PlatformTerminalScreens";
import type { AttendanceRecord, School, SchoolYear, Student } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import { startCoupureMots } from "../../src/utils/coupureMots";
startCoupureMots();

const params = new URLSearchParams(location.search);
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const school = { id: "ecole-essai", name: "Complexe Scolaire Essai", schoolType: "Primaire uniquement", educationLevels: ["Primaire"], timeZone: "Africa/Kinshasa" } as unknown as School;
const year = { id: "annee-essai", name: "2026-2027", schoolId: "ecole-essai" } as unknown as SchoolYear;
const students = ["Kabeya", "Ilunga", "Mwamba", "Ngalula"].map((nom, index) => ({ id: `e${index}`, schoolId: "ecole-essai", schoolYearId: "annee-essai", nom, postnom: "Fictif", prenom: "", matricule: `ACD-27-010${index}`, className: "1ère année primaire", sexe: index % 2 ? "M" : "F", status: "ACTIVE" })) as unknown as Student[];
// Lundi 21/12/2026 : un « présent » et un « absent » saisis à la main.
const attendance = [["e0", "present"], ["e1", "absent"]].map(([studentId, status], index) => ({ id: `a${index}`, schoolId: "ecole-essai", schoolYearId: "annee-essai", studentId, attendanceDate: "2026-12-21", status, source: "manual", recordedAt: "2026-12-21T07:00:00Z" })) as unknown as AttendanceRecord[];

const ecran = params.get("ecran") ?? "";
// Mêmes tiroirs que l'Administrateur et le Secrétaire (personnel), puis le Directeur de discipline (élèves).
const empreintes = ecran === "empreintes-personnel"
  ? <AdminDrawer title="Empreintes et Cartes · Enseignants et personnel" shortTitle="Empreintes et Cartes" width="full" onClose={() => undefined}><PresenceDeskPage schoolId={school.id} scope="personnel" terminalExport={{ schoolId: school.id, schoolYearId: year.id, schoolName: school.name, students }} /></AdminDrawer>
  : ecran === "empreintes-eleves" ? <AdminDrawer title="Empreintes et Cartes · Élèves" shortTitle="Empreintes et Cartes" width="full" onClose={() => undefined}><PresenceDeskPage schoolId={school.id} scope="students" /></AdminDrawer>
  // Super admin : mêmes tiroirs que son Menu.
  : ecran === "passages-super-admin" ? <AdminDrawer title="Passages des terminaux" width="full" onClose={() => undefined}><PlatformPassagesScreen refreshToken={0} schools={[{ id: "ecole-a", name: "École Fictive A" }, { id: "ecole-b", name: "École Fictive B" }]} /></AdminDrawer>
  : ecran === "terminaux-super-admin" ? <AdminDrawer title="Terminaux et appareils" width="full" onClose={() => undefined}><PlatformTerminalsScreen refreshToken={0} /></AdminDrawer> : null;
const semaineLente = async () => { await new Promise((done) => setTimeout(done, 3000)); return attendance; };

createRoot(document.getElementById("root")!).render(<main className="grid min-w-0 gap-4 bg-[#f6f8fb] px-3 py-5 sm:px-6">
  {empreintes ?? (params.get("tiroir") ? <AdminDrawer title="Fiche de présence" width="full" onClose={() => undefined}><StaffAttendanceSheet school={school} /></AdminDrawer> : params.get("ecran") === "personnel" ? <StaffAttendanceSheet school={school} />
    : <DisciplineAttendanceDrawer students={students} attendance={attendance} school={school} year={year} onSaveManualAttendance={async () => ({ created: 0, existing: 0, failed: 0 })} loadDayPassages={async () => []} onShowWeek={params.get("semaine") === "lente" ? semaineLente : undefined} />)}
</main>);

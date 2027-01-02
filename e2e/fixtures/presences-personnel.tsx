// Page d'essai locale (25/12/2026) : « Horaires du personnel », « Fiche de présence » et présence du personnel hors ligne.
// Écrans réels, données fictives. ?ecran=horaires|fiche|hors-ligne|terminaux&theme=clair|sombre
import { createRoot } from "react-dom/client";
import { OfflineDraftForms } from "../../src/components/offline/OfflineDraftForms";
import { PlatformTerminalsScreen } from "../../src/modules/platform/PlatformTerminalScreens";
import { StaffAttendanceSheet } from "../../src/modules/biometrics/StaffAttendanceSheet";
import { StaffSchedulePage } from "../../src/modules/biometrics/StaffSchedulePage";
import { rememberAttendanceConnection } from "../../src/services/attendanceConnectionMemory";
import type { OfflineContext } from "../../src/services/offlineContext";
import { saveOfflineContext } from "../../src/services/offlineQueue";
import type { PlatformTerminalRow } from "../../src/services/provisioning";
import type { School } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";

const params = new URLSearchParams(location.search);
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const school = { id: "a", name: "Complexe Scolaire Essai", timeZone: "Africa/Kinshasa" } as unknown as School;
const scope = { userId: "sec", schoolId: "a", schoolYearId: "y" };
const context: OfflineContext = { role: "secretary", savedAt: "2026-12-15T06:00:00Z", schoolId: "a", schoolYearId: "y", students: [], classes: [], fees: [], courses: [], existingAttendanceIds: [],
  staff: [{ id: "caisse", name: "Ilunga Tshibanda Paul" }, { id: "garde", name: "Mutombo Banza Pierre" }] };

const terminal = (terminalId: string, schoolName: string, extra: Partial<PlatformTerminalRow>): PlatformTerminalRow => ({ schoolId: terminalId, schoolName, terminalId, terminalName: "Entrée", deviceId: `pc-${terminalId}`, deviceName: "Ordinateur du secrétariat", lastReceivedAt: "2026-12-15T08:55:00Z", passagesToday: 42, clockOffsetSeconds: 3, timeZone: "Africa/Kinshasa", lastKeyRefusedAt: null, syncVersion: "1.4.0", status: "green", reasons: [], ...extra });
const terminals = [
  terminal("t1", "Complexe Scolaire Les Bâtisseurs de l'Avenir", { status: "red", reasons: ["not_read_1_day"], lastReceivedAt: "2026-12-14T07:10:00Z", passagesToday: 0 }),
  terminal("t2", "Institut Technique Fictif de Lubumbashi", { status: "red", reasons: ["password_refused", "clock"], clockOffsetSeconds: 640, timeZone: "Africa/Lubumbashi" }),
  terminal("t3", "École Primaire Fictive", {}),
];

function show() {
  const ecran = params.get("ecran");
  createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb] p-3">
    {ecran === "fiche" ? <StaffAttendanceSheet school={school} /> : ecran === "hors-ligne" ? <OfflineDraftForms scope={scope} role="secretary" /> : ecran === "terminaux" ? <PlatformTerminalsScreen refreshToken={0} initialRows={terminals} initialCheckedAt="2026-12-15T09:00:00Z" /> : <StaffSchedulePage schoolId="a" />}</main>);
}
rememberAttendanceConnection("a", { connected: true, since: "2026-12-10" });
void saveOfflineContext(scope, context).then(show);

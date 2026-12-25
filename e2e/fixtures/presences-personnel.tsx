// Page d'essai locale (25/12/2026) : « Horaires du personnel », « Fiche de présence » et présence du personnel hors ligne.
// Écrans réels, données fictives. ?ecran=horaires|fiche|hors-ligne&theme=clair|sombre
import { createRoot } from "react-dom/client";
import { OfflineDraftForms } from "../../src/components/offline/OfflineDraftForms";
import { StaffAttendanceSheet } from "../../src/modules/biometrics/StaffAttendanceSheet";
import { StaffSchedulePage } from "../../src/modules/biometrics/StaffSchedulePage";
import { rememberAttendanceConnection } from "../../src/services/attendanceConnectionMemory";
import type { OfflineContext } from "../../src/services/offlineContext";
import { saveOfflineContext } from "../../src/services/offlineQueue";
import type { School } from "../../src/types";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const school = { id: "a", name: "Complexe Scolaire Essai", timeZone: "Africa/Kinshasa" } as unknown as School;
const scope = { userId: "sec", schoolId: "a", schoolYearId: "y" };
const context: OfflineContext = { role: "secretary", savedAt: "2026-12-15T06:00:00Z", schoolId: "a", schoolYearId: "y", students: [], classes: [], fees: [], courses: [], existingAttendanceIds: [],
  staff: [{ id: "caisse", name: "Ilunga Tshibanda Paul" }, { id: "garde", name: "Mutombo Banza Pierre" }] };

function show() {
  const ecran = params.get("ecran");
  createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb] p-3">
    {ecran === "fiche" ? <StaffAttendanceSheet school={school} /> : ecran === "hors-ligne" ? <OfflineDraftForms scope={scope} role="secretary" /> : <StaffSchedulePage schoolId="a" />}</main>);
}
rememberAttendanceConnection("a", { connected: true, since: "2026-12-10" });
void saveOfflineContext(scope, context).then(show);

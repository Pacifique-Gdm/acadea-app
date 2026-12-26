// Page d'essai locale (F3, 26/12/2026) : changer l'heure d'une période déjà utilisée. Composant réel, données fictives.
// ?compte=ecole|section&horaire=publie|valide&theme=clair|sombre
import { createRoot } from "react-dom/client";
import { AdminDrawer } from "../../src/components/ui/AdminDrawer";
import { StudyPeriodsModule } from "../../src/modules/studies/StudyPeriodsModule";
import type { AppUser, School, SchoolYear } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";
import { startCoupureMots } from "../../src/utils/coupureMots";
startCoupureMots();

const params = new URLSearchParams(location.search);
if (params.get("theme") === "sombre") { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
const scope = { schoolId: "ecole-essai", schoolYearId: "annee-essai" };
const period = (id: string, label: string, order: number, startTime: string, endTime: string, extra = {}) => ({ ...scope, id, label, order, startTime, endTime, type: "course", vacation: "morning", dayScope: "weekdays", active: true, createdBy: "d", createdAt: "n", updatedAt: "n", ...extra });
const valide = params.get("horaire") === "valide", section = params.get("compte") === "section";
const data = {
  classes: [{ ...scope, id: "c7", name: "7ème EB", section: "CTEB", active: true, vacation: "morning" }], sourceClasses: [], students: [],
  periods: [period("p1", "Première heure", 1, "07:30", "08:20"), period("p2", "Deuxième heure", 2, "08:20", "09:10", { nextHours: { startTime: "08:30", endTime: "09:20" } })],
  timetables: [{ ...scope, id: "v1", version: 1, status: valide ? "VALID" : "PUBLISHED", activePublished: !valide }],
  timetableEntries: ["p1", "p2"].map((periodId) => ({ ...scope, id: periodId, scheduleId: "v1", classId: "c7", periodId, dayOfWeek: "monday" })),
  attendanceSettings: undefined, sectionScope: section ? ["CTEB"] : [],
} as unknown as Parameters<typeof StudyPeriodsModule>[0]["data"];
createRoot(document.getElementById("root")!).render(<AdminDrawer title="Périodes & tranches horaires" shortTitle="Périodes" width="full" onClose={() => undefined}>
  <StudyPeriodsModule user={{ id: "d", role: "study_director" } as unknown as AppUser} school={{ id: "ecole-essai", name: "Complexe Scolaire Essai" } as unknown as School} year={{ id: "annee-essai", name: "2026-2027" } as unknown as SchoolYear} data={data} />
</AdminDrawer>);

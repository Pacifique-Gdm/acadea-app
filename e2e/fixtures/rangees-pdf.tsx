// Page d'essai locale (30/12/2026) : rangées finies par « PDF » que l'essai sur émulateurs n'ouvre pas. Écrans réels, données fictives.
// ?ecran=cotes|statistiques
import { createRoot } from "react-dom/client";
import { SecretaryStatisticsDrawer } from "../../src/modules/secretary/SecretaryMedicalTools";
import { ConsolidatedGradesView } from "../../src/modules/teacher/ConsolidatedGradesView";
import type { School, SchoolYear } from "../../src/types";
import "../../src/styles.css";
import "../../src/styles/lot2-fenetres.css";
import "../../src/styles/barreUneLigne.css";
import "../../src/styles/textesJustifies.css";
import "../../src/styles/titres.css";

const ecran = new URLSearchParams(location.search).get("ecran");
const school = { id: "s", name: "Complexe Scolaire Essai", educationLevels: ["Primaire", "CTEB", "Secondaire"], classes: ["1ère Humanité"] } as unknown as School;
const year = { id: "y", name: "2026-2027", schoolId: "s", startsAt: "2026-09-07", endsAt: "2027-07-02" } as unknown as SchoolYear;

createRoot(document.getElementById("root")!).render(<main className="min-h-screen bg-[#f6f8fb] px-3 py-5 sm:px-6">
  {ecran === "cotes" && <ConsolidatedGradesView report={{ courses: [], students: [] }} school={school} year={year} className="1ère Humanité" />}
  {ecran === "statistiques" && <SecretaryStatisticsDrawer open onClose={() => undefined} students={[]} records={[]} school={school} year={year} />}
</main>);

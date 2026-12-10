// Page d'essai locale du petit lot du 10/12/2026 (données fictives, aucune base, aucun vrai serveur).
// ?ecran=connexion | medical | repartition ; &sombre=1 pour le mode sombre.
import { createRoot } from "react-dom/client";
import { LoginScreen } from "../../src/components/auth/LoginScreen";
import { SecretaryMedicalRecordsDrawer } from "../../src/modules/secretary/SecretaryMedicalTools";
import { FeeAllocationEntry } from "../../src/modules/menu/FeeAllocationDrawer";
import { auth } from "../../src/firebase";
import type { AppUser, School, SchoolYear, Student } from "../../src/types";
import type { StudentMedicalRecord } from "../../src/modules/secretary/secretaryTypes";
import { HeaderRotation } from "../../src/components/layout/HeaderRotation";
import { DisciplineHistoryDrawer } from "../../src/components/discipline/DisciplineHistoryDrawer";
import { outgoingCorrespondencePdfSections } from "../../src/modules/secretary/outgoingCorrespondencePdf";
import type { Correspondence } from "../../src/modules/secretary/secretaryTypes";
import type { DisciplineSanction } from "../../src/types";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const ecran = params.get("ecran") ?? "connexion";
if (params.get("sombre") === "1") document.documentElement.classList.add("dark");

const year: SchoolYear = { id: "annee-essai", schoolId: "ecole-essai", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-01", status: "active" };
const school: School = { id: "ecole-essai", name: "Complexe Scolaire Les Étoiles", address: "12, avenue des Écoles, Lubumbashi", email: "", phone: "+243 900 000 000", activeSchoolYearId: year.id, status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0 };
const secretary: AppUser = { id: "secretaire-essai", name: "Jeanne MBUYI", email: "secretaire@example.invalid", role: "secretary", schoolId: school.id, status: "active" };
const admin: AppUser = { id: "admin-essai", name: "Marie KABILA", email: "admin@example.invalid", role: "school_admin", schoolId: school.id, status: "active" };
const student = (id: string, nom: string, postnom: string, prenom: string) => ({ id, schoolId: school.id, schoolYearId: year.id, matricule: `MAT-${id}`, nom, postnom, prenom, className: "6ème Primaire", status: "active" }) as unknown as Student;
const students = [student("1", "KABEYA", "MUTOMBO", "Grâce-Divine"), student("2", "ILUNGA", "WA ILUNGA KASONGO", "Jean-Baptiste Emmanuel"), student("3", "MWAMBA", "KALENGA", "Esther")];
const records = [{ id: "1", studentId: "1", schoolId: school.id, schoolYearId: year.id, bloodGroup: "O", rhesus: "+", height: "1,42 m", weight: "36 kg",
  medicalHistory: "Paludisme sévère en 2024, hospitalisée une semaine à l'hôpital Sendwe de Lubumbashi.", allergies: "Pénicilline, arachides", chronicDiseases: "Aucune", currentTreatments: "", disabilityOrSpecialNeed: "",
  vaccinations: "BCG, Polio, Rougeole, Fièvre jaune", medicalObservations: "Porte des lunettes en classe.", emergencyContactName: "Papa KABEYA MUTOMBO Jean-Pierre", emergencyContactPhone: "+243 970 000 000 / +243 810 000 000",
  emergencyContactRelationship: "Père", attendingPhysician: "Dr NGOY", physicianPhone: "+243 990 000 000", referenceHealthCenter: "Centre de santé Sainte-Famille, avenue Kasaï 45",
  createdBy: "secretaire-essai", createdAt: "2026-10-12T08:00:00Z", updatedAt: "2026-10-12T08:00:00Z" }] as unknown as StudentMedicalRecord[];

// Répartition : réponses fictives du serveur (aucun appel réel), mêmes formes que les tests de feeAllocationTables.
const salaries = "a".repeat(32), upkeep = "b".repeat(32), bonus = "c".repeat(32);
const row = (fee: string, className: string, table: 1 | 2, rubricId: string, rubricName: string, amountMinor: number, basisPoints: number) =>
  ({ feeTypeId: fee, className, classOptionKey: null, table, rubricId, rubricName, amountMinor, studentsCount: 12, rubricShare: basisPoints, tariffMinor: 10000, rubricMode: "percent", basisPoints });
const workspace = {
  school: { id: school.id, name: school.name, activeSchoolYearId: year.id }, year: { id: year.id, schoolId: school.id, name: year.name, status: "active", startsAt: null, endsAt: null },
  currency: "USD", canConfigure: true, operational: false,
  fees: [{ id: "minerval", name: "Minerval", className: "6ème Primaire", classOptionKey: null, amount: 100 }, { id: "transport", name: "Frais de transport scolaire", className: "6ème Primaire", classOptionKey: null, amount: 50 }],
  configs: [{ id: "c", schoolId: school.id, schoolYearId: year.id, feeTypeId: "minerval", className: "6ème Primaire", currency: "USD", draftRevision: 1, rubrics: [] }],
  forecast: { status: "complete", revision: null, calculatedAt: "", studentCount: 12, rows: [
    row("minerval", "6ème Primaire", 1, salaries, "Salaires et primes des enseignants", 72000, 6000), row("minerval", "6ème Primaire", 1, upkeep, "Entretien des bâtiments", 36000, 3000), row("minerval", "6ème Primaire", 1, bonus, "Fonctionnement", 12000, 1000),
    row("transport", "6ème Primaire", 1, salaries, "Salaires et primes des enseignants", 36000, 6000) ] },
  ledger: null,
};
async function fakeServer(input: RequestInfo | URL, init?: RequestInit) {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/")) return realFetch(input, init);
  const body = JSON.parse(String(init?.body ?? "{}")) as { action?: string; schoolId?: string };
  const action = (body.action ?? "").replace("fee-allocation.", "");
  const answer = (value: object, status = 200) => new Response(JSON.stringify({ ...value, operational: false }), { status, headers: { "Content-Type": "application/json" } });
  if (action === "get-forecast-revision" || action === "get-shared-revision") return answer({ schoolId: body.schoolId, token: "empreinte-essai" });
  if (action === "get-workspace" || action === "get-shared-workspace") return answer(workspace);
  if (action === "list-rubric-catalog") return answer({ rubrics: [] });
  console.log("ACTION-ESSAI", action);
  return answer({ error: "Réponse fictive absente pour cette page d'essai.", code: "essai" }, 404);
}
const realFetch = window.fetch.bind(window);
const fakeUser = { uid: admin.id, getIdToken: async () => "jeton-essai", _startProactiveRefresh: () => undefined, _stopProactiveRefresh: () => undefined, stsTokenManager: { accessToken: "jeton-essai" } };
if (ecran === "repartition") {
  window.fetch = fakeServer as typeof fetch;
}

function Fixture() {
  if (ecran === "connexion") return <LoginScreen onLogin={async () => undefined} platformLogoUrl="" />;
  if (ecran === "medical") return <SecretaryMedicalRecordsDrawer open onClose={() => undefined} user={secretary} students={students} records={records} school={school} year={year} />;
  if (ecran === "repartition") return <div className="p-4"><FeeAllocationEntry user={admin} schools={[school]} institution={school} /></div>;
  if (ecran === "coordination") {
    const address = "Avenue de la Libération n° 1452, Quartier Industriel, Commune de Limete, Kinshasa, République démocratique du Congo";
    const line = (title: string, withAddress: boolean) => <div className="grid gap-1"><p className="px-3 text-xs font-bold text-slate-500">{title}</p>
      <header className="border-b border-slate-200 bg-white py-2"><div className="flex items-center gap-3 px-4"><div className="h-9 w-9 shrink-0 rounded bg-slate-100" />
        <HeaderRotation primaryClassName="text-sm sm:text-base" items={[{ primary: address, secondary: "+243 810 000 000 · coordination@example.invalid" }]} address={withAddress ? address : undefined} />
        <div className="flex shrink-0 gap-2"><span className="h-9 w-9 rounded bg-slate-100" /><span className="h-9 w-9 rounded bg-slate-100" /></div></div></header></div>;
    return <div className="grid gap-6 bg-[#F5F7FB] py-4">{line("Avant (adresse coupée par « … »)", false)}{line("Après (adresse entière)", true)}</div>;
  }
  if (ecran === "dates") {
    const sanction = { id: "s1", studentName: "KABEYA Grâce", className: "6ème Primaire", reason: "Retards répétés", sanctionType: "Avertissement", description: "", duration: 3, startDate: "2026-10-12", expectedEndDate: "2026-10-15", status: "active", createdAt: "2026-10-12T08:00:00Z", createdByName: "Préfet", recurrenceNumber: 1 } as unknown as DisciplineSanction;
    const letter = { id: "c1", referenceNumber: "CS/SEC/0045/2026", date: "2026-10-12", subject: "Convocation à la réunion des parents", sender: "", recipient: "", content: "",
      outgoing: { issuePlace: "Kinshasa", priority: "very_urgent", confidentiality: "public", announcedAttachments: [], copies: [], recipient: { salutation: "mr", functionTitle: "le Directeur provincial", fullName: "Jean MUKENDI" },
        salutation: "Monsieur,", introduction: "Nous avons l'honneur de vous inviter à la réunion des parents.", signatories: [], signer: { name: "Marie KABILA", functionTitle: "Directrice", signatureSpace: "small", stampRequired: false } } } as unknown as Correspondence;
    return <div className="grid gap-6 bg-[#F5F7FB] p-4">
      <section><h2 className="mb-2 font-bold">Discipline — historique</h2><DisciplineHistoryDrawer sanctions={[sanction]} /></section>
      <section><h2 className="mb-2 font-bold">PDF du courrier sortant (haut de la lettre)</h2><div className="bg-white p-6 text-[13px] text-black shadow" dangerouslySetInnerHTML={{ __html: outgoingCorrespondencePdfSections(letter).slice(0, 4).join("") }} /></section>
    </div>;
  }
  return <p>Écran inconnu</p>;
}

void (async () => {
  if (ecran === "repartition" && auth) {
    await auth.authStateReady();
    Object.defineProperty(auth, "currentUser", { configurable: true, get: () => fakeUser });
  }
  createRoot(document.getElementById("root")!).render(<Fixture />);
})();

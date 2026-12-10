// Page d'essai locale (données fictives, aucune base, rien n'est envoyé) : Accueil réel de l'école, rôle Administrateur.
// Sert aux captures 320, 375 et 1366 des icônes des cartes, en dollars (?monnaie=USD) et en francs congolais (?monnaie=CDF),
// avec de grands montants : 98 400,00 $ ou 250 000 000,00 FC pour « Officiel ».
import { createRoot } from "react-dom/client";
import { Dashboard } from "../../src/modules/dashboard/Dashboard";
import type { AppUser, Expense, FeeType, Payment, School, SchoolYear, Student } from "../../src/types";
import "../../src/styles.css";

const currency = new URLSearchParams(location.search).get("monnaie") === "CDF" ? "CDF" : "USD";
const year = { id: "annee-essai", schoolId: "ecole-essai", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-01", status: "active", currency } as SchoolYear;
const school = { id: "ecole-essai", name: "Complexe Scolaire Les Étoiles", address: "Lubumbashi", email: "", phone: "", activeSchoolYearId: year.id, status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0, currency } as School;

// Dollars : 41 élèves × 2 400 $ = 98 400,00 $. Francs : 100 élèves × 2 500 000 FC = 250 000 000,00 FC.
const studentCount = currency === "CDF" ? 100 : 41;
const feeAmount = currency === "CDF" ? 2_500_000 : 2_400;
const classes = ["7e EB", "8e EB", "1re Humanités", "2e Humanités"];
const base = { schoolId: school.id, schoolYearId: year.id };
const students = Array.from({ length: studentCount }, (_, index): Student => ({
  ...base, id: `eleve-${index}`, matricule: `E${index}`, nom: "ÉLÈVE", postnom: "ESSAI", prenom: `N${index}`, sexe: index % 2 ? "F" : "M",
  birthDate: "2012-01-01", address: "", phone: "", className: classes[index % classes.length], section: "Secondaire", status: "ACTIVE",
} as unknown as Student));
const feeTypes: FeeType[] = [{ ...base, id: "frais-scolaires", name: "Frais scolaires" as FeeType["name"], amount: feeAmount }];
const paidPerStudent = currency === "CDF" ? 1_874_500 : 1_830.5;
const payments = students.map((student, index): Payment => ({
  ...base, id: `paiement-${index}`, studentId: student.id, feeTypeId: "frais-scolaires", currency, amount: paidPerStudent,
  paidAt: "2026-11-15T09:00:00.000Z", cashierName: "Caissier essai",
}));
const expenses: Expense[] = [{ ...base, id: "depense-1", amount: currency === "CDF" ? 23_870_500 : 12_350.5, currency, category: "Fournitures", description: "Essai", spentAt: "2026-11-20T10:00:00.000Z", createdAt: "2026-11-20T10:00:00.000Z", cashierName: "Caissier essai" }];
const users = [
  ...["admin-1", "admin-2"].map((id) => ({ id, role: "school_admin" })),
  ...["caisse-1", "caisse-2", "caisse-3"].map((id) => ({ id, role: "cashier" })),
  { id: "discipline-1", role: "discipline_director" },
].map((user) => ({ ...user, name: user.id, email: `${user.id}@example.invalid`, schoolId: school.id, status: "active" }) as AppUser);
const parents = students.slice(0, Math.ceil(studentCount * 0.8)).map((student, index) => ({ id: `parent-${index}`, schoolId: school.id, studentIds: [student.id], name: `Parent ${index}` }));

function Fixture() {
  return <div className="min-h-screen bg-[#f6f8fb]">
    <main className="acadea-mobile-tables w-full min-w-0 px-3 py-5 pb-28 sm:px-6 sm:pb-32 lg:px-8">
      <Dashboard data={{ students, parents: parents as never, users, feeTypes, payments, expenses }} school={school} year={year} />
    </main>
  </div>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);

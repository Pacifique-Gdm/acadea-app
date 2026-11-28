// Demande de l'utilisateur (28/11/2026) : répartition activée → rubrique obligatoire pour la dépense ET la paie ;
// si la rubrique a des sous-rubriques, la sous-rubrique est obligatoire aussi. Le serveur refuse, rien n'est enregistré.
// Les anciennes sous-rubriques qui ont des « Fonctions concernées » restent lues sans erreur.
import { describe, expect, it } from "vitest";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { getAllocationSpendOptions, manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationRubrics } from "./feeAllocationRubrics.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { createPersonnelPayment } from "./personnelPayroll.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import { SUB_RUBRICS_PHRASE } from "./feeAllocationSubRubrics.js";

const admin = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32);
let sequence = 0;

async function activeSchoolWithCatalog() {
  const db = completeAllocationFixture();
  const lifecycle = (action: string, extra = {}) => manageFeeAllocationLifecycle({ db, caller: admin, now: at, body: { action, requestId: `required-${++sequence}-request`, ...extra } });
  await lifecycle("publish-configuration", { versionId: "version" });
  db.records.set("payments/old", { schoolId: "school", schoolYearId: "year", currency: "USD", amount: 25, createdAt: "2026-11-01", provenance: "financial-api", clientRequestIdHash: "proof" });
  await reconcileFixture(db, admin, at);
  const opening = await lifecycle("prepare-opening", { cashCountMinor: 2500, lines: [{ rubricId, amountMinor: 2500 }], confirmation: "RAPPROCHER LA CAISSE" });
  await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
  await lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
  db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
  db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name: "Personnel", hidden: false });
  return db;
}
const pay = (db: ReturnType<typeof completeAllocationFixture>, amount: number, key: string) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z",
  body: { action: "create-payment", schoolYearId: "year", studentId: "student", feeTypeId: "fee", amount, clientRequestId: key } });
const spend = (db: ReturnType<typeof completeAllocationFixture>, amount: number, key: string, extra = {}) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T12:00:00.000Z",
  body: { action: "create-expense", schoolYearId: "year", amount, category: "Fournitures", description: "Achat test", beneficiary: "Fournisseur", paymentMethod: "Espèces", reference: "", clientRequestId: key, ...extra } });
const salary = (db: ReturnType<typeof completeAllocationFixture>, amount: number, key: string, extra = {}) => createPersonnelPayment({ db, caller: cashier, now: "2026-11-13T12:30:00.000Z",
  body: { action: "create-personnel-payment", schoolYearId: "year", beneficiaryId: "teacher", kind: "salary", periodMonth: 11, periodYear: 2026, paidAt: "2026-11-13",
    amount, recoveries: [], deduction: 0, deductionReason: "", cnss: 0, tax: 0, description: "", clientRequestId: key, ...extra } });
const count = (db: ReturnType<typeof completeAllocationFixture>, prefix: string) => [...db.records.keys()].filter((key) => key.startsWith(prefix)).length;

describe("Répartition NON activée : rien d'obligatoire, enregistrement comme aujourd'hui", () => {
  it("le Caissier ne reçoit aucune rubrique (aucun champ à l'écran)", async () => {
    const db = completeAllocationFixture();
    expect(await getAllocationSpendOptions({ db, caller: cashier, body: { schoolId: "school", schoolYearId: "year" }, now: at })).toMatchObject({ required: false, rubrics: [] });
  });
  it("dépense sans rubrique acceptée, sans aucun mouvement de répartition", async () => {
    const db = completeAllocationFixture();
    await pay(db, 80, "off-payment-0001");
    const result = await spend(db, 10, "off-expense-0001");
    expect(result.expense).toMatchObject({ amount: 10 });
    expect(result.expense).not.toHaveProperty("allocationRubricId");
    expect(result.expense).not.toHaveProperty("allocationSubRubricId");
    expect([...db.records.values()].filter((v: { sourceType?: string }) => v?.sourceType === "expense")).toHaveLength(0);
  });
  it("paie sans rubrique acceptée ; la dépense liée n'a ni rubrique ni sous-rubrique", async () => {
    const db = completeAllocationFixture();
    await pay(db, 80, "off-payment-0002");
    const result = await salary(db, 20, "off-salary-0001");
    const expense = [...db.records.values()].find((v: { personnelPaymentId?: string }) => v?.personnelPaymentId === result.payment.id);
    expect(expense).toMatchObject({ amount: 20, provenance: "personnel-payroll" });
    expect(expense).not.toHaveProperty("allocationRubricId");
    expect(expense).not.toHaveProperty("allocationSubRubricId");
  });
});

describe("Rubrique obligatoire (répartition activée)", () => {
  it("rubrique SANS sous-rubriques : dépense et paie sans rubrique refusées, rien enregistré ; avec la rubrique, acceptées", async () => {
    const db = await activeSchoolWithCatalog();
    await pay(db, 30, "required-payment-0001");
    const before = { expenses: count(db, "expenses/"), payroll: count(db, "personnelPayments/") };
    await expect(spend(db, 1, "required-expense-0001")).rejects.toThrow("Sélectionnez une rubrique active");
    await expect(salary(db, 1, "required-salary-0001")).rejects.toThrow("Sélectionnez une rubrique active");
    expect({ expenses: count(db, "expenses/"), payroll: count(db, "personnelPayments/") }).toEqual(before);
    await expect(spend(db, 1, "required-expense-0002", { allocationRubricId: rubricId })).resolves.toMatchObject({ expense: { allocationRubricId: rubricId } });
    await expect(salary(db, 1, "required-salary-0002", { allocationRubricId: rubricId })).resolves.toBeTruthy();
  });

  it("rubrique AVEC sous-rubriques (anciennes « Fonctions concernées » comprises) : sous-rubrique manquante refusée, choisie acceptée", async () => {
    const db = await activeSchoolWithCatalog();
    // Anciennes données : une sous-rubrique enregistrée avec des « Fonctions concernées ».
    const { rubric } = await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "save-sub-rubrics", rubricId, confirmation: SUB_RUBRICS_PHRASE, requestId: `required-${++sequence}-request`,
      subRubrics: [{ name: "Enseignant", mode: "percent", basisPoints: 5000, functions: ["teacher", "service"] }, { name: "Entretien", mode: "fixed", fixedMinor: 500, functions: [] }] } });
    await pay(db, 30, "required-payment-0002");
    const enseignant = rubric.subRubrics[0].id;
    expect(db.records.get(`feeAllocationRubrics/${rubricId}`).subRubrics[0].functions).toEqual(["teacher", "service"]);

    // Anciennes données toujours lues sans erreur par la liste du Caissier.
    const options = await getAllocationSpendOptions({ db, caller: cashier, body: { schoolId: "school", schoolYearId: "year" }, now: at }) as { rubrics: { id: string; subRubrics?: { id: string; functions?: string[] }[] }[] };
    const subs = options.rubrics.find((r) => r.id === rubricId)!.subRubrics!;
    expect(subs.map((s) => s.id)).toEqual([enseignant, rubric.subRubrics[1].id, "UNALLOCATED"]);
    expect(subs[0].functions).toEqual(["teacher", "service"]);

    const before = { expenses: count(db, "expenses/"), payroll: count(db, "personnelPayments/") };
    await expect(spend(db, 0.5, "required-expense-0003", { allocationRubricId: rubricId })).rejects.toThrow("Choisissez la sous-rubrique.");
    await expect(salary(db, 0.5, "required-salary-0003", { allocationRubricId: rubricId })).rejects.toThrow("Choisissez la sous-rubrique.");
    await expect(spend(db, 0.5, "required-expense-0004")).rejects.toThrow("Sélectionnez une rubrique active");
    await expect(salary(db, 0.5, "required-salary-0004")).rejects.toThrow("Sélectionnez une rubrique active");
    expect({ expenses: count(db, "expenses/"), payroll: count(db, "personnelPayments/") }).toEqual(before);

    await expect(spend(db, 0.5, "required-expense-0005", { allocationRubricId: rubricId, allocationSubRubricId: enseignant }))
      .resolves.toMatchObject({ expense: { allocationRubricId: rubricId, allocationSubRubricId: enseignant } });
    await expect(salary(db, 0.5, "required-salary-0005", { allocationRubricId: rubricId, allocationSubRubricId: enseignant })).resolves.toBeTruthy();

    // Réenregistrer les sous-rubriques sans changer les fonctions (le formulaire les renvoie telles quelles) : gardées.
    await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "save-sub-rubrics", rubricId, requestId: `required-${++sequence}-request`,
      subRubrics: rubric.subRubrics.map((s: { id: string; name: string; mode: string; basisPoints?: number; fixedMinor?: number; functions: string[] }) => ({ ...s, name: s.name === "Enseignant" ? "Enseignants" : s.name })) } });
    expect(db.records.get(`feeAllocationRubrics/${rubricId}`).subRubrics[0]).toMatchObject({ name: "Enseignants", functions: ["teacher", "service"] });
  });
});

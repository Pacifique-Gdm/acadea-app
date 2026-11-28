// 1.42.6 (28/11/2026) — prévu rapide pour l'AFFICHAGE, exact pour l'ARGENT.
// Liste des rubriques et liste du Caissier : le prévu gardé est repris tant que son empreinte (signal élèves/frais, frais,
// configurations, état) est la même, même après 1 h ; recalcul seulement si quelque chose a changé ou s'il est absent.
// Enregistrement d'une dépense : toujours le calcul complet, même si l'empreinte semble identique (aucun délai pour l'argent).
import { afterEach, describe, expect, it, vi } from "vitest";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { getAllocationSpendOptions, manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationRubrics } from "./feeAllocationRubrics.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import { buildAllocationWorkspace } from "./feeAllocationPhase2.js";
import { SUB_RUBRICS_PHRASE } from "./feeAllocationSubRubrics.js";
import { buildAllocationTables, projectAllocations, type AllocationRow } from "../../src/utils/feeAllocationView";
import type { AllocationWorkspace } from "../../src/services/feeAllocation";

const admin = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32);
let sequence = 0;
afterEach(() => { vi.useRealTimers(); });

/** École d'essai : 25 $ d'ouverture, rubrique « Personnel » avec un montant fixe et un pourcentage, des paiements. */
async function school() {
  const db = completeAllocationFixture();
  const lifecycle = (action: string, extra = {}) => manageFeeAllocationLifecycle({ db, caller: admin, now: at, body: { action, requestId: `fp-${++sequence}-request`, ...extra } });
  await lifecycle("publish-configuration", { versionId: "version" });
  db.records.set("payments/old", { schoolId: "school", schoolYearId: "year", currency: "USD", amount: 25, createdAt: "2026-11-01", provenance: "financial-api", clientRequestIdHash: "proof" });
  await reconcileFixture(db, admin, at);
  const opening = await lifecycle("prepare-opening", { cashCountMinor: 2500, lines: [{ rubricId, amountMinor: 2500 }], confirmation: "RAPPROCHER LA CAISSE" });
  await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
  await lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
  db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
  db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name: "Personnel", hidden: false });
  const { rubric } = await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "save-sub-rubrics", rubricId, confirmation: SUB_RUBRICS_PHRASE, requestId: `fp-${++sequence}-request`,
    subRubrics: [{ name: "Ouvrier", mode: "fixed", fixedMinor: 500, functions: [] }, { name: "Enseignant", mode: "percent", basisPoints: 5000, functions: [] }] } });
  await executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z", body: { action: "create-payment", schoolYearId: "year", studentId: "student", feeTypeId: "fee", amount: 30, clientRequestId: "fp-payment-000001" } });
  const caches = () => [...db.records.keys()].filter((key) => key.startsWith("feeAllocationForecastCaches/"));
  const cashierView = async () => ((await getAllocationSpendOptions({ db, caller: cashier, body: { schoolId: "school", schoolYearId: "year" }, now: at }) as { rubrics: { id: string; subRubrics?: { id: string; availableMinor: number }[] }[] })
    .rubrics.find((r) => r.id === rubricId)!.subRubrics!);
  const tableThree = async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-13T12:30:00.000Z"));
    try {
      const workspace = await buildAllocationWorkspace({ db, caller: admin, school: db.records.get("schools/school"), schoolId: "school", body: {}, retryPending: false }) as unknown as AllocationWorkspace;
      return buildAllocationTables(projectAllocations([workspace], { kind: "fee", value: "", from: "", to: "" })).three.find((row: AllocationRow) => row.rubricId === rubricId)!;
    } finally { vi.useRealTimers(); }
  };
  /** Prévu gardé faussé (prévu du montant fixe multiplié par 10) : s'il était repris, la part de l'ouverture changerait. */
  const spoilCaches = (extra: Record<string, unknown> = {}) => {
    for (const key of caches()) {
      const kept = db.records.get(key);
      db.records.set(key, { ...kept, ...extra, forecast: { ...kept.forecast, rows: kept.forecast.rows.map((row: { rubricId: string; amountMinor: number }) => row.rubricId === rubricId ? { ...row, amountMinor: row.amountMinor * 10 } : row) } });
    }
  };
  const spend = (amount: number, key: string) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T12:40:00.000Z", body: { action: "create-expense", schoolYearId: "year", amount,
    category: "Fournitures", description: "Achat", beneficiary: "Fournisseur", paymentMethod: "Espèces", clientRequestId: key, allocationRubricId: rubricId, allocationSubRubricId: rubric.subRubrics[0].id } });
  return { db, rubric, caches, cashierView, tableThree, spoilCaches, spend };
}


/** Compte les lectures de la liste des élèves (signe d'un recalcul du prévu). */
function countStudentReads(db: ReturnType<typeof completeAllocationFixture>) {
  const original = db.collection; let reads = 0;
  (db as { collection: unknown }).collection = (name: string) => { if (name === "students") reads++; return original(name); };
  return () => reads;
}
const listRubrics = async (db: ReturnType<typeof completeAllocationFixture>) => ((await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "list-rubrics", schoolId: "school" } })) as { rubrics: { id: string; subView?: { id: string; availableMinor: number }[] }[] })
  .rubrics.find((r) => r.id === rubricId)!.subView!.filter((s) => s.id !== "UNALLOCATED");

describe("1.42.6 — prévu gardé repris selon son empreinte (affichage), toujours recalculé pour l'argent", () => {
  it("plus d'1 h sans aucun changement : repris SANS recalcul, et les chiffres sont ceux du tableau 3", async () => {
    const { db, caches, cashierView, tableThree } = await school();
    const three = await tableThree();
    for (const key of caches()) db.records.set(key, { ...db.records.get(key), savedAt: "2020-01-01T00:00:00.000Z" });
    const reads = countStudentReads(db);
    const shown = await cashierView();
    const listed = await listRubrics(db);
    expect(reads()).toBe(0);
    expect(shown.map((s) => s.availableMinor)).toEqual(three.subLines!.map((l) => l.availableMinor));
    expect(listed.map((s) => s.availableMinor)).toEqual(three.subLines!.filter((l) => l.id !== "UNALLOCATED").map((l) => l.availableMinor));
  });

  it("un élève change (signal), un frais est ajouté, ou le prévu gardé est absent : recalcul, chiffres = tableau 3", async () => {
    for (const change of ["élève", "frais", "absent"] as const) {
      const { db, caches, cashierView, tableThree, spoilCaches } = await school();
      await tableThree();
      if (change === "élève") {
        db.records.set("students/student-new", { ...db.records.get("students/student"), id: "student-new", nom: "NOUVEAU" });
        for (const key of [...db.records.keys()].filter((k) => k.startsWith("feeAllocationForecastSignals/"))) db.records.set(key, { ...db.records.get(key), revision: "apres-nouvel-eleve" });
        spoilCaches();
      }
      if (change === "frais") { db.records.set("feeTypes/fee-new", { ...db.records.get("feeTypes/fee"), id: "fee-new", name: "Nouveau frais" }); spoilCaches(); }
      if (change === "absent") for (const key of caches()) db.records.delete(key);
      const reads = countStudentReads(db);
      const shown = await cashierView();
      expect(reads(), change).toBeGreaterThan(0);
      const three = await tableThree();
      expect(shown.map((s) => s.availableMinor), change).toEqual(three.subLines!.map((l) => l.availableMinor));
    }
  });

  it("argent : même avec une empreinte identique (changement pas encore signalé), la dépense est contrôlée avec le calcul complet", async () => {
    const { tableThree, spoilCaches, spend, cashierView } = await school();
    const available = (await tableThree()).subLines![0].availableMinor;
    expect(available).toBeGreaterThan(0);
    // Prévu gardé faussé et daté de maintenant, sans changer son empreinte : l'affichage le reprend (petit délai accepté)…
    spoilCaches({ savedAt: new Date().toISOString() });
    expect((await cashierView())[0].availableMinor).not.toBe(available);
    // … mais l'argent jamais : la dépense est contrôlée avec le calcul complet.
    await expect(spend((available + 1) / 100, "fp-expense-over-0001")).rejects.toThrow("Ouvrier");
    await spend(available / 100, "fp-expense-exact-001");
  });
});

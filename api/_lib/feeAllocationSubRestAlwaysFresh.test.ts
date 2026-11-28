// 1.43.0 (28/11/2026), correction de la mère — « Répartir le Reste » touche l'argent : toujours le calcul complet du prévu, jamais un prévu gardé,
// même récent et avec la même empreinte (le signal des élèves peut arriver avec un petit délai). Rien d'écrit dans le prévu gardé.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationRubrics } from "./feeAllocationRubrics.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import { buildAllocationWorkspace } from "./feeAllocationPhase2.js";
import { SUB_REST_PHRASE, SUB_RUBRICS_PHRASE } from "./feeAllocationSubRubrics.js";

const admin = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32);
let sequence = 0;
// Heure figée dans la période de recette de l'école d'essai.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-13T12:30:00.000Z")); });
afterEach(() => { vi.useRealTimers(); });

/** École d'essai : rubrique « Personnel » avec un montant fixe (converti en % avec le prévu) et un pourcentage ; un paiement avant les sous-rubriques (dans « Reste »). */
async function school() {
  const db = completeAllocationFixture();
  const lifecycle = (action: string, extra = {}) => manageFeeAllocationLifecycle({ db, caller: admin, now: at, body: { action, requestId: `sr-${++sequence}-request`, ...extra } });
  await lifecycle("publish-configuration", { versionId: "version" });
  await reconcileFixture(db, admin, at);
  const opening = await lifecycle("prepare-opening", { cashCountMinor: 0, lines: [{ rubricId, amountMinor: 0 }], confirmation: "RAPPROCHER LA CAISSE" });
  await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
  await lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
  db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
  db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name: "Personnel", hidden: false });
  await executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z", body: { action: "create-payment", schoolYearId: "year", studentId: "student", feeTypeId: "fee", amount: 30, clientRequestId: "sr-payment-000001" } });
  await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "save-sub-rubrics", rubricId, confirmation: SUB_RUBRICS_PHRASE, requestId: `sr-${++sequence}-request`,
    subRubrics: [{ name: "Ouvrier", mode: "fixed", fixedMinor: 500, functions: [] }, { name: "Enseignant", mode: "percent", basisPoints: 5000, functions: [] }] } });
  // Les tableaux ouverts : le prévu est gardé (empreinte à jour).
  await buildAllocationWorkspace({ db, caller: admin, school: db.records.get("schools/school"), schoolId: "school", body: {}, retryPending: false });
  const caches = () => [...db.records.keys()].filter((key) => key.startsWith("feeAllocationForecastCaches/"));
  const redistribute = async () => ((await manageFeeAllocationRubrics({ db, caller: admin, now: "2026-11-13T12:00:00.000Z",
    body: { action: "redistribute-sub-rest", rubricId, confirmation: SUB_REST_PHRASE, requestId: `sr-${++sequence}-request` } })) as { redistributed: { lines: { amountMinor: number }[] } }).redistributed.lines.map((l) => l.amountMinor);
  return { db, caches, redistribute };
}

describe("1.43.0 — « Répartir le Reste » : toujours le calcul complet du prévu", () => {
  it("prévu gardé faussé mais récent et de même empreinte : les montants sont ceux du calcul complet, rien n'est réécrit", async () => {
    const exact = await (await school()).redistribute();
    const { db, caches, redistribute } = await school();
    expect(caches().length).toBe(1);
    // Prévu gardé faussé (prévu de la rubrique multiplié par 10), daté de maintenant, même clé : il ne doit pas servir.
    for (const key of caches()) {
      const kept = db.records.get(key);
      db.records.set(key, { ...kept, savedAt: new Date().toISOString(), forecast: { ...kept.forecast, rows: kept.forecast.rows.map((row: { rubricId: string; amountMinor: number }) => row.rubricId === rubricId ? { ...row, amountMinor: row.amountMinor * 10 } : row) } });
    }
    const spoiled = JSON.stringify(db.records.get(caches()[0]));
    expect(await redistribute()).toEqual(exact);
    expect(exact.length).toBe(2);
    expect(JSON.stringify(db.records.get(caches()[0]))).toBe(spoiled);
  });
});

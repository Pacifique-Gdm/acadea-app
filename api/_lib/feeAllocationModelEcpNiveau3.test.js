// « Modèle ECP » (30/11/2026) — version 3 : sous-sous-rubriques (3e niveau) pour les paiements, les dépenses et les
// salaires. Données fictives. Confirmation écrite de Pacifique : centime à la plus grosse ligne au 3e niveau seulement.
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { getAllocationSpendOptions, manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationRubrics } from "./feeAllocationRubrics.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { createPersonnelPayment } from "./personnelPayroll.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import { SUB_RUBRICS_PHRASE, childRubricDeltas, nextSubBalances, splitChildCumulative, subRubricAmountsKey, subRubricBalanceView, validateSubRubrics, withSavedChildren } from "./feeAllocationSubRubrics.js";

const admin = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32);
const id = (c) => c.repeat(16);
let sequence = 0;
afterEach(() => vi.unstubAllEnvs());

describe("3e niveau : calcul", () => {
  const assis = [{ id: id("4"), name: "Hiérarchie", mode: "percent", basisPoints: 4000 }, { id: id("5"), name: "PROVED", mode: "percent", basisPoints: 1000 }, { id: id("6"), name: "Directions provinciales", mode: "percent", basisPoints: 300 }];
  it("cas ECP : Assis 15 540 FC → Hiérarchie 6 216 + PROVED 1 554 + Directions 466,20, le reste (7 303,80) dans « ↳ Reste »", () => {
    const shares = splitChildCumulative(assis, 1554000);
    expect([...shares.values()]).toEqual([621600, 155400, 46620]);
    expect(1554000 - [...shares.values()].reduce((a, b) => a + b, 0)).toBe(730380);
  });
  it("groupe à 100 % : le centime qui reste va à la plus grosse ligne ; aucune part ne baisse ; la somme est exacte", () => {
    const full = [{ id: id("7"), name: "A", mode: "percent", basisPoints: 5000 }, { id: id("8"), name: "B", mode: "percent", basisPoints: 3000 }, { id: id("9"), name: "C", mode: "percent", basisPoints: 2000 }];
    expect([...splitChildCumulative(full, 10001).values()]).toEqual([5001, 3000, 2000]);
    const groups = [full, [3333, 3333, 3334], [7000, 2999, 1], [2500, 2500, 2500, 2500], [9999, 1]].map((list) => Array.isArray(list[0]) || typeof list[0] === "object" ? list
      : list.map((bp, i) => ({ id: String(i + 1).repeat(16), name: `L${i}`, mode: "percent", basisPoints: bp })));
    const problems = [];
    for (const group of groups) {
      let previous = splitChildCumulative(group, 0);
      for (let cumul = 1; cumul <= 30000; cumul += 1) {
        const now = splitChildCumulative(group, cumul);
        if ([...now.values()].reduce((a, b) => a + b, 0) !== cumul || group.some((line) => now.get(line.id) < previous.get(line.id))) problems.push(`${group.length}:${cumul}`);
        previous = now;
      }
    }
    expect(problems).toEqual([]);
  });
  it("groupe à moins de 100 % : même règle que le 2e niveau (arrondi vers le bas, le reste dans « ↳ Reste »)", () => {
    expect([...splitChildCumulative(assis, 999).values()]).toEqual([399, 99, 29]);
  });
  it("paiements successifs : parts cumulées exactes ; l'argent reçu avant la création reste dans « ↳ Reste »", () => {
    const first = childRubricDeltas(assis, 0, 1000, undefined);
    expect(first.deltas).toEqual([{ childId: id("4"), amountMinor: 400 }, { childId: id("5"), amountMinor: 100 }, { childId: id("6"), amountMinor: 30 }]);
    const second = childRubricDeltas(assis, 1000, 2500, first.record);
    expect(second.deltas.map((line) => line.amountMinor)).toEqual([600, 150, 45]);
    // Créées alors que la sous-rubrique avait déjà reçu 1 000 : la base est 1 000, rien n'est repris avant.
    expect(childRubricDeltas(assis, 1000, 1500, undefined).deltas.map((line) => line.amountMinor)).toEqual([200, 50, 15]);
  });
  it("validation : 3e niveau accepté ; 4e niveau, doublon d'identifiant et plus de 100 % refusés", () => {
    const [sub] = validateSubRubrics([{ id: id("2"), name: "Assis", mode: "percent", basisPoints: 700, children: assis }]);
    expect(sub.children.map((child) => child.name)).toEqual(["Hiérarchie", "PROVED", "Directions provinciales"]);
    expect(() => validateSubRubrics([{ name: "Assis", mode: "percent", basisPoints: 700, children: [{ name: "X", mode: "percent", basisPoints: 10, children: [] }] }])).toThrow("Trois niveaux au plus");
    expect(() => validateSubRubrics([{ id: id("2"), name: "Assis", mode: "percent", basisPoints: 700, children: [{ id: id("2"), name: "X", mode: "percent", basisPoints: 10 }] }])).toThrow("double");
    expect(() => validateSubRubrics([{ name: "Assis", mode: "percent", basisPoints: 700, children: [{ name: "X", mode: "percent", basisPoints: 6000 }, { name: "Y", mode: "percent", basisPoints: 5000 }] }])).toThrow("100 %");
  });
  it("anciennes sous-rubriques (sans 3e niveau) : même forme, même empreinte, mêmes soldes qu'avant", () => {
    const old = [{ id: id("1"), name: "Ouvrier", mode: "fixed", fixedMinor: 400, functions: [] }, { id: id("2"), name: "Enseignant", mode: "percent", basisPoints: 3000, functions: ["teacher"] }];
    expect(validateSubRubrics(old)).toEqual(old);
    expect(validateSubRubrics(old).some((sub) => "children" in sub)).toBe(false);
    // Empreinte calculée comme avant la version 3.
    expect(subRubricAmountsKey(old)).toBe(createHash("sha256").update(JSON.stringify(["montant-fixe-en-pourcentage", old.map((s) => [s.id, s.mode, s.basisPoints ?? null, s.fixedMinor ?? null])])).digest("hex"));
    expect(nextSubBalances({ subBalances: { [id("2")]: { receivedMinor: 10, spentMinor: 4 } } }, [{ subRubricId: id("2"), amountMinor: 5 }])).toEqual({ [id("2")]: { receivedMinor: 15, spentMinor: 4 } });
    expect(withSavedChildren(old, old, old)).toBe(old);
    expect(subRubricBalanceView({ receivedMinor: 100, spentMinor: 0, reservedMinor: 0, subBalances: {} }, old, "Personnel").some((row) => "children" in row)).toBe(false);
  });
  it("soldes : chaque sous-sous-rubrique, puis « Reste (sous-rubrique) » = sous-rubrique moins ses enfants", () => {
    const subs = [{ id: id("2"), name: "Assis", mode: "percent", basisPoints: 5000, functions: [], children: assis }];
    const view = subRubricBalanceView({ receivedMinor: 2000, spentMinor: 300, reservedMinor: 0, subBalances: { [id("2")]: { receivedMinor: 1000, spentMinor: 300, children: { [id("4")]: { receivedMinor: 400, spentMinor: 300 } } } } }, subs, "Appui");
    expect(view[0].children.map((row) => [row.name, row.receivedMinor, row.spentMinor, row.availableMinor])).toEqual([
      ["Hiérarchie", 400, 300, 100], ["PROVED", 0, 0, 0], ["Directions provinciales", 0, 0, 0], ["Reste (Assis)", 600, 0, 600]]);
    expect(view[0].children.reduce((n, row) => n + row.availableMinor, 0)).toBe(view[0].availableMinor);
  });
});

async function activeSchool() {
  const db = completeAllocationFixture();
  const lifecycle = (action, extra = {}) => manageFeeAllocationLifecycle({ db, caller: admin, now: at, body: { action, requestId: `niveau3-${++sequence}-request`, ...extra } });
  await lifecycle("publish-configuration", { versionId: "version" });
  await reconcileFixture(db, admin, at);
  const opening = await lifecycle("prepare-opening", { cashCountMinor: 0, lines: [{ rubricId, amountMinor: 0 }], confirmation: "RAPPROCHER LA CAISSE" });
  await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
  await lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
  db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
  db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name: "Appui", hidden: false });
  return db;
}
const rubricsCall = (db, action, extra = {}) => manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action, requestId: `niveau3-rubric-${++sequence}-request`, ...extra } });
const pay = (db, amount, key) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z", body: { action: "create-payment", schoolYearId: "year", studentId: "student", feeTypeId: "fee", amount, clientRequestId: key } });
const spend = (db, amount, key, sub) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T12:00:00.000Z", body: { action: "create-expense", schoolYearId: "year", amount, category: "Fournitures", description: "Achat", beneficiary: "Fournisseur", paymentMethod: "Espèces", clientRequestId: key, allocationRubricId: rubricId, allocationSubRubricId: sub } });
const balance = (db) => [...db.records].find(([p, v]) => p.startsWith("feeAllocationBalances/") && v.rubricId === rubricId)[1];
const subsWithChildren = [{ name: "Enseignants debout", mode: "percent", basisPoints: 5000, functions: [] },
  { name: "Assis", mode: "percent", basisPoints: 5000, functions: ["teacher"], children: [{ name: "Hiérarchie", mode: "percent", basisPoints: 4000 }, { name: "PROVED", mode: "percent", basisPoints: 1000 }, { name: "Directions provinciales", mode: "percent", basisPoints: 300 }] }];

describe("3e niveau : paiements, dépenses et salaires de bout en bout", () => {
  it("paiement partagé jusqu'au 3e niveau ; dépense et salaire vérifiés au niveau le plus bas", async () => {
    const db = await activeSchool();
    const { rubric } = await rubricsCall(db, "save-sub-rubrics", { rubricId, subRubrics: subsWithChildren, confirmation: SUB_RUBRICS_PHRASE });
    const [debout, assis] = rubric.subRubrics, [hierarchie] = assis.children;
    await pay(db, 25, "niveau3-paiement-0001");
    const own = balance(db).subBalances[assis.id];
    // Assis reçoit 50 % de la rubrique ; ses enfants 40 %, 10 % et 3 % de ce qu'a reçu Assis.
    expect(own.receivedMinor).toBe(1000);
    expect(own.children).toEqual({ [hierarchie.id]: { receivedMinor: 400, spentMinor: 0 }, [assis.children[1].id]: { receivedMinor: 100, spentMinor: 0 }, [assis.children[2].id]: { receivedMinor: 30, spentMinor: 0 } });
    expect(balance(db).subBalances[debout.id]).toEqual({ receivedMinor: 1000, spentMinor: 0 });

    // La liste des choix des formulaires montre le 3e niveau avec son solde.
    const options = await getAllocationSpendOptions({ db, caller: cashier, body: { schoolId: "school", schoolYearId: "year" }, now: at });
    const assisOption = options.rubrics.find((r) => r.id === rubricId).subRubrics.find((s) => s.id === assis.id);
    expect(assisOption.children.map((c) => [c.name, c.availableMinor])).toEqual([["Hiérarchie", 400], ["PROVED", 100], ["Directions provinciales", 30], ["Reste (Assis)", 470]]);

    // 3e choix obligatoire ; solde vérifié au niveau le plus bas.
    await expect(spend(db, 1, "niveau3-depense-0001", assis.id)).rejects.toThrow("Choisissez la sous-sous-rubrique.");
    await expect(spend(db, 1, "niveau3-depense-0002", `${assis.id}/${"f".repeat(16)}`)).rejects.toThrow("Sous-sous-rubrique inconnue");
    await spend(db, 3, "niveau3-depense-0003", `${assis.id}/${hierarchie.id}`);
    expect(balance(db).subBalances[assis.id]).toMatchObject({ spentMinor: 300, children: { [hierarchie.id]: { receivedMinor: 400, spentMinor: 300 } } });
    await expect(spend(db, 2, "niveau3-depense-0004", `${assis.id}/${hierarchie.id}`)).rejects.toThrow("Hiérarchie");
    await spend(db, 4.7, "niveau3-depense-0005", `${assis.id}/UNALLOCATED`);
    await expect(spend(db, 0.01, "niveau3-depense-0006", `${assis.id}/UNALLOCATED`)).rejects.toThrow("Reste (Assis)");
    // Une sous-rubrique sans 3e niveau marche comme avant.
    await spend(db, 2, "niveau3-depense-0007", debout.id);
    expect(balance(db).subBalances[debout.id]).toEqual({ receivedMinor: 1000, spentMinor: 200 });

    // Salaire : même choix, même contrôle.
    const body = { action: "create-personnel-payment", schoolYearId: "year", beneficiaryId: "teacher", kind: "salary", periodMonth: 11, periodYear: 2026, paidAt: "2026-11-13", amount: 1, deduction: 0, deductionReason: "", cnss: 0, tax: 0, recoveries: [], description: "Test", allocationRubricId: rubricId, allocationSubRubricId: `${assis.id}/${assis.children[1].id}`, clientRequestId: "niveau3-salaire-0001" };
    await createPersonnelPayment({ db, caller: cashier, body, now: "2026-11-13T12:00:00.000Z" });
    expect(balance(db).subBalances[assis.id].children[assis.children[1].id]).toEqual({ receivedMinor: 100, spentMinor: 100 });
    await expect(createPersonnelPayment({ db, caller: cashier, body: { ...body, amount: 0.01, clientRequestId: "niveau3-salaire-0002" }, now: "2026-11-13T12:00:00.000Z" })).rejects.toThrow("PROVED");

    // Deuxième paiement : les parts du 3e niveau continuent sur le cumul.
    await pay(db, 25, "niveau3-paiement-0002");
    expect(balance(db).subBalances[assis.id].children[hierarchie.id]).toEqual({ receivedMinor: 800, spentMinor: 300 });

    // L'écran des sous-rubriques (sans « children ») garde le 3e niveau.
    const again = await rubricsCall(db, "save-sub-rubrics", { rubricId, subRubrics: rubric.subRubrics.map(({ children: _c, ...sub }) => sub) });
    expect(again.rubric.subRubrics[1].children.map((c) => c.id)).toEqual(assis.children.map((c) => c.id));
  });
});

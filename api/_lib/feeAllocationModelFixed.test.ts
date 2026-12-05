// « Modèle : montant fixe et brouillon » (29/11/2026) — « Utiliser le modèle » avec des montants fixes, côté école.
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fixture } from "./feeAllocationPhase2.test.js";
import { manageFeeAllocationModel } from "./feeAllocationModel.js";
import { buildModelPlan, modelDifferences, modelMissingAmounts, modelSummary, type ModelSnapshot } from "./feeAllocationModelPlan.js";
import { AllocationModelScreen } from "../../src/modules/menu/FeeAllocationModel";
import type { SchoolAllocationModel } from "../../src/services/feeAllocationModel";
import type { FeeAllocationConfig } from "../../src/types/feeAllocation";

const allocations = [{ rubricId: "p", basisPoints: 5000 }, { rubricId: "f", mode: "fixed" as const, fixedUsdMinor: 1000 }];
const template: ModelSnapshot & { version: number; name: string } = {
  version: 3, name: "Modèle", feeTypes: [{ id: "typeminerval", label: "Minerval", allocations }], defaultAllocations: allocations,
  rubrics: [{ id: "p", name: "Personnel", subRubrics: [{ id: "o", name: "Ouvrier", mode: "fixed", fixedUsdMinor: 200, fixedCdfMinor: 560000 }] }, { id: "f", name: "Fonctionnement", subRubrics: [] }],
};
const fee = (id: string, name: string, amountMinor: number) => ({ id, name, label: name, className: "1ère", amountMinor, draftRevision: 0, typeId: "typeminerval", rubrics: [] });
const plan = (fees: ReturnType<typeof fee>[], currency = "USD", model: ModelSnapshot = template) => buildModelPlan({ template: model, catalog: [], fees, currency });

describe("calcul avec montants fixes", () => {
  it("l'école prend le montant de sa monnaie ; « Non affecté » se calcule selon le frais", () => {
    const group = plan([fee("f1", "Minerval", 10000)]).groups[0];
    expect(group.rows.map((row) => [row.name, row.basisPoints, row.fixedMinor])).toEqual([["Personnel", 5000, null], ["Fonctionnement", 1000, 1000]]);
    expect(group).toMatchObject({ restModelBasisPoints: 4000, restSchoolBasisPoints: 4000, totalBasisPoints: 10000, skipped: false, error: null });
    expect(plan([fee("f1", "Minerval", 10000)]).subRubrics[0]).toMatchObject({ restModelBasisPoints: 10000, restModelFixedMinor: 200, restSchoolFixedMinor: 200 });
  });
  it("montant non fourni dans la monnaie de l'école : la ligne n'est pas reprise, et c'est dit", () => {
    expect(plan([fee("f1", "Minerval", 10000000)], "CDF").groups[0].rows.map((row) => row.name)).toEqual(["Personnel"]);
    expect(modelMissingAmounts(template, "CDF")).toEqual(["Montant en FC non fourni par la coordination pour Fonctionnement : rien n'est ajouté pour ces lignes."]);
    expect(modelMissingAmounts(template, "USD")).toEqual([]);
  });
  it("frais plus petit que le modèle : pas préparé, ligne rouge ; les autres le sont", () => {
    const result = plan([fee("f1", "Minerval", 10000), fee("f2", "Minerval maternelle", 800)]);
    expect(result.errors).toEqual([]);
    expect(result.groups.map((group) => group.skipped)).toEqual([false, true]);
    expect(result.groups[1].skippedText).toBe("Minerval maternelle : le modèle demande $10,00 et 50 %, plus que ce frais de $8,00. Ce frais n'est pas préparé ; réglez-le à la main avec « + Ajouter ».");
  });
  it("des montants fixes qui font exactement le frais ne sont pas un dépassement", () => {
    const third = (rubricId: string) => ({ rubricId, mode: "fixed" as const, fixedUsdMinor: 100 });
    const lines = [third("a"), third("b"), third("c")];
    const model: ModelSnapshot = { rubrics: ["a", "b", "c"].map((id) => ({ id, name: id, subRubrics: [] })), feeTypes: [], defaultAllocations: lines };
    expect(plan([fee("f1", "Frais", 300)], "USD", model).groups[0]).toMatchObject({ skipped: false, error: null, restSchoolBasisPoints: 0 });
  });
  it("différences et résumé : montants par élève, « Non affecté » seulement entre pourcentages", () => {
    const previous: ModelSnapshot = { ...template, rubrics: [{ ...template.rubrics[0], subRubrics: [] }, template.rubrics[1]],
      feeTypes: [{ id: "typeminerval", label: "Minerval", allocations: [{ rubricId: "p", basisPoints: 5000 }, { rubricId: "f", basisPoints: 1500 }] }], defaultAllocations: [{ rubricId: "p", basisPoints: 5000 }, { rubricId: "f", basisPoints: 1500 }] };
    expect(modelDifferences(previous, template, "USD")).toEqual(["Fonctionnement : 15 % → $10,00 par élève", "Nouvelle sous-rubrique : ↳ Ouvrier ($2,00 par élève, dans Personnel)"]);
    expect(modelSummary(template)).toBe("2 rubriques et 1 sous-rubrique, en pourcentages et montants fixes, plus « Non affecté ».");
  });
});

describe("écran et enregistrement chez l'école", () => {
  it("affiche le montant et son %, « ↳ Reste » moins le montant, « Non affecté », et la ligne rouge du frais trop petit", () => {
    const model = { schoolId: "s", schoolYearId: "y", currency: "USD", coordinationName: "Coordination", template, copy: null, active: false, lockedCount: 0, catalog: [],
      fees: [fee("f1", "Minerval", 10000), fee("f2", "Minerval maternelle", 800)] } as unknown as SchoolAllocationModel;
    const html = renderToStaticMarkup(createElement(AllocationModelScreen, { model, onClose: () => {}, onSaved: () => {} }));
    for (const text of ["10,00\u00a0$ (10 %)", "100 % − 2,00\u00a0$", ">Non affecté</td>", "↳ Reste", "data-model-skipped", "frais de 100,00\u00a0$ par élève", "« Non affecté » et « ↳ Reste » se calculent tout seuls."]) expect(html).toContain(text);
    expect(html).not.toContain('role="alert"');
  });
  it("le serveur enregistre le montant fixe en brouillon et laisse le frais trop petit", async () => {
    const db = fixture();
    db.records.set("coordinations/co", { status: "active", name: "Coordination" });
    db.records.set("coordinationAllocationTemplates/co", { ...template, coordinationId: "co" });
    db.records.set("feeAllocationRubricCatalogs/s__y", { schoolId: "s", schoolYearId: "y" });
    db.records.set("feeTypes/f2", { ...db.records.get("feeTypes/f2"), amount: 8 });
    const caller = { uid: "a", role: "school_admin", schoolId: "s" };
    const view = await manageFeeAllocationModel({ db, caller, body: { action: "get-model" } }) as unknown as SchoolAllocationModel;
    const result = await manageFeeAllocationModel({ db, caller, body: { action: "apply-model", requestId: "model-fixed-request-1", version: 3, schoolYearId: view.schoolYearId, choices: {},
      revisions: Object.fromEntries(view.fees.map((item) => [item.id, item.draftRevision])) } });
    expect(result).toMatchObject({ draftCount: 1, skippedCount: 1 });
    const configs = [...db.records].filter(([path]) => path.startsWith("feeAllocationConfigs/")).map(([, value]) => value as FeeAllocationConfig);
    expect(configs.map((config) => config.feeTypeId)).toEqual(["f1"]);
    expect(configs[0].draft!.rubrics.map((rubric) => [rubric.name, rubric.mode, rubric.fixedMinor ?? rubric.basisPoints])).toEqual([["Personnel", "percent", 5000], ["Fonctionnement", "fixed", 1000]]);
  });
});

describe("au niveau sous-rubrique, le reste s'appelle « Reste »", () => {
  it("cas sociaux et message de solde insuffisant", () => {
    expect(readFileSync("src/modules/menu/SocialSubRubrics.tsx", "utf8")).toContain("<span>Reste ({rubricName})</span>");
    expect(readFileSync("api/_lib/feeAllocationExpenses.js", "utf8")).toContain("row.id === SUB_UNALLOCATED ? `Reste (${catalogEntry.name})` : row.name");
  });
});

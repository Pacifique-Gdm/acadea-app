// « Modèle ECP » (30/11/2026) — version 2, serveur : « Utiliser le modèle » avec catégories, « Tout ce qui reste »
// et une classe « À choisir » ; le choix de l'école est retenu. Données fictives.
import { describe, expect, it } from "vitest";
import { fixture } from "./feeAllocationPhase2.test.js";
import { manageFeeAllocationModel } from "./feeAllocationModel.js";
import type { SchoolAllocationModel } from "../../src/services/feeAllocationModel";
import type { FeeAllocationConfig } from "../../src/types/feeAllocation";

const usd = (amount: number) => ({ fixedUsdMinor: amount * 100 });
const template = {
  version: 1, name: "ECP fictif", coordinationId: "co",
  categories: [
    { id: "catnormal01", name: "Enseignement normal", section: "Secondaire", options: [{ name: "Pédagogie générale", aliases: [] }] },
    { id: "catcommerce", name: "Technique social et commercial", section: "Secondaire", options: [{ name: "Commerciale et Gestion", aliases: ["Comm & Gestion"] }] },
  ],
  rubrics: [{ id: "fonction001", name: "Fonctionnement", subRubrics: [] }, { id: "ecc00000001", name: "Frais ECC", subRubrics: [] }, { id: "appui000001", name: "Appui", subRubrics: [] }],
  feeTypes: [{ id: "fraisscol01", label: "Minerval", allocations: [
    { rubricId: "fonction001", mode: "category", byCategory: { catnormal01: usd(50), catcommerce: usd(58) } },
    { rubricId: "ecc00000001", mode: "fixed", ...usd(20) },
    { rubricId: "appui000001", mode: "rest" },
  ] }],
  defaultAllocations: [],
};
const caller = { uid: "a", role: "school_admin", schoolId: "s" };

function setup() {
  const db = fixture();
  db.records.set("coordinations/co", { status: "active", name: "Coordination" });
  db.records.set("coordinationAllocationTemplates/co", template);
  db.records.set("feeAllocationRubricCatalogs/s__y", { schoolId: "s", schoolYearId: "y" });
  db.records.set("feeTypes/f1", { ...db.records.get("feeTypes/f1"), className: "3ème Humanité", classOptionKey: "3ème Humanité::option::COMM & GESTION", amount: 300 });
  db.records.set("feeTypes/f2", { ...db.records.get("feeTypes/f2"), className: "2ème Humanité", classOptionKey: "2ème Humanité::option::Coiffure", amount: 200 });
  return db;
}
const apply = (db: ReturnType<typeof fixture>, view: SchoolAllocationModel, requestId: string, choices: Record<string, unknown>) => manageFeeAllocationModel({ db, caller,
  body: { action: "apply-model", requestId, version: 1, schoolYearId: view.schoolYearId, choices, revisions: Object.fromEntries(view.fees.map((item) => [item.id, item.draftRevision])) } });

describe("modèle ECP : « Utiliser le modèle » côté serveur", () => {
  it("« À choisir » refusé ; une fois choisi : montants exacts en brouillon, choix et catégories retenus", async () => {
    const db = setup();
    const view = await manageFeeAllocationModel({ db, caller, body: { action: "get-model" } }) as unknown as SchoolAllocationModel;
    expect(view.template.categories).toHaveLength(2);
    await expect(apply(db, view, "model-ecp-request-1", {})).rejects.toThrow("Choisissez la catégorie de « 2ème Humanité — Coiffure » pour continuer.");
    expect([...db.records.keys()].some((path) => path.startsWith("feeAllocationConfigs/"))).toBe(false);

    const result = await apply(db, view, "model-ecp-request-2", { classCategories: { "2ème Humanité::option::Coiffure": "catnormal01" } });
    expect(result).toMatchObject({ draftCount: 2 });
    const drafts = Object.fromEntries([...db.records].filter(([path]) => path.startsWith("feeAllocationConfigs/")).map(([, value]) => value as FeeAllocationConfig)
      .map((config) => [config.feeTypeId, config.draft!.rubrics.map((rubric) => [rubric.name, rubric.mode, rubric.fixedMinor])]));
    // 300 $ en commercial (reconnu par l'autre nom) : 58 + 20 + 222 = 300, rien dans « Non affecté ».
    expect(drafts.f1).toEqual([["Fonctionnement", "fixed", 5800], ["Frais ECC", "fixed", 2000], ["Appui", "fixed", 22200]]);
    // 200 $ en « Enseignement normal » choisi par l'école : 50 + 20 + 130.
    expect(drafts.f2).toEqual([["Fonctionnement", "fixed", 5000], ["Frais ECC", "fixed", 2000], ["Appui", "fixed", 13000]]);

    const again = await manageFeeAllocationModel({ db, caller, body: { action: "get-model" } }) as unknown as SchoolAllocationModel;
    expect(again.copy?.classCategories).toEqual({ "2ème Humanité::option::Coiffure": "catnormal01" });
    expect(again.copy?.snapshot?.categories).toHaveLength(2);
  });
  it("refuse des choix de catégorie mal formés", async () => {
    const db = setup();
    const view = await manageFeeAllocationModel({ db, caller, body: { action: "get-model" } }) as unknown as SchoolAllocationModel;
    await expect(apply(db, view, "model-ecp-request-3", { classCategories: { x: "pas valable !" } })).rejects.toThrow("Choix invalides.");
    await expect(apply(db, view, "model-ecp-request-4", { classCategories: ["catnormal01"] })).rejects.toThrow("Choix invalides.");
  });
});

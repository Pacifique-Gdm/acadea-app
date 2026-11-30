// « Modèle ECP » (30/11/2026) — version 3 : « Utiliser le modèle » copie le 3e niveau du modèle dans les sous-rubriques
// de l'école. Un ancien modèle (2 niveaux) donne exactement le même résultat qu'avant. Données fictives.
import { describe, expect, it } from "vitest";
import { buildModelPlan, type ModelSnapshot } from "./feeAllocationModelPlan.js";
import { validateSubRubrics } from "./feeAllocationSubRubrics.js";

const children = [{ id: "hierarchie1", name: "Hiérarchie", basisPoints: 4000 }, { id: "proved00001", name: "PROVED", basisPoints: 1000 }, { id: "directions1", name: "Directions provinciales", basisPoints: 300 }];
const template = (withChildren: boolean): ModelSnapshot => ({
  rubrics: [{ id: "appui000001", name: "Appui aux besoins des enseignants", subRubrics: [{ id: "debout00001", name: "Enseignants debout", basisPoints: 9300 },
    { id: "assis000001", name: "Assis", basisPoints: 700, ...(withChildren ? { subRubrics: children } : {}) }] }],
  feeTypes: [], defaultAllocations: [{ rubricId: "appui000001", basisPoints: 10000 }],
});
const fee = { id: "f1", name: "Frais scolaires", label: "Frais scolaires", className: "1ère", amountMinor: 30000000, draftRevision: 0, typeId: "default", rubrics: [] };
const plan = (model: ModelSnapshot, catalog: unknown[] = []) => buildModelPlan({ template: model, catalog: catalog as never, fees: [fee] as never, currency: "CDF" });

describe("modèle ECP, version 3 : le 3e niveau dans « Utiliser le modèle »", () => {
  it("une nouvelle sous-rubrique reçoit ses sous-sous-rubriques ; elles passent la validation du serveur", () => {
    const [sub] = plan(template(true)).subRubrics;
    const assis = sub.final.find((item) => item.name === "Assis") as { children?: unknown[] };
    expect(assis.children).toEqual([{ name: "Hiérarchie", mode: "percent", basisPoints: 4000, functions: [] }, { name: "PROVED", mode: "percent", basisPoints: 1000, functions: [] },
      { name: "Directions provinciales", mode: "percent", basisPoints: 300, functions: [] }]);
    const saved = validateSubRubrics(sub.final as never);
    expect(saved[1].children?.map((child: { name: string }) => child.name)).toEqual(["Hiérarchie", "PROVED", "Directions provinciales"]);
  });
  it("sous-rubrique déjà chez l'école : elle garde son identifiant ; un 3e niveau différent du modèle compte comme un changement", () => {
    const catalog = [{ id: "c".repeat(32), name: "Appui aux besoins des enseignants", subRubrics: [{ id: "1".repeat(16), name: "Enseignants debout", mode: "percent", basisPoints: 9300, functions: [] },
      { id: "2".repeat(16), name: "Assis", mode: "percent", basisPoints: 700, functions: ["teacher"] }] }];
    const [sub] = plan(template(true), catalog).subRubrics;
    expect(sub.changed).toBe(true);
    expect(sub.final[1]).toMatchObject({ id: "2".repeat(16), name: "Assis", functions: ["teacher"], children: [{ name: "Hiérarchie" }, { name: "PROVED" }, { name: "Directions provinciales" }] });
    // Déjà identique : rien ne change, les identifiants des sous-sous-rubriques sont gardés.
    const same = [{ ...catalog[0], subRubrics: [catalog[0].subRubrics[0], { ...catalog[0].subRubrics[1], children: children.map((child, i) => ({ id: String(i + 3).repeat(16), name: child.name, mode: "percent", basisPoints: child.basisPoints, functions: [] })) }] }];
    expect(plan(template(true), same).subRubrics[0]).toMatchObject({ changed: false });
  });
  it("ancien modèle à 2 niveaux : aucune sous-sous-rubrique ajoutée, celles de l'école sont gardées", () => {
    const [sub] = plan(template(false)).subRubrics;
    expect(sub.final.some((item) => "children" in item)).toBe(false);
    const kept = [{ id: "c".repeat(32), name: "Appui aux besoins des enseignants", subRubrics: [{ id: "2".repeat(16), name: "Assis", mode: "percent", basisPoints: 500, functions: [], children: [{ id: "3".repeat(16), name: "X", mode: "percent", basisPoints: 100, functions: [] }] }] }];
    const result = plan(template(false), kept).subRubrics[0];
    expect(result.final.find((item) => item.name === "Assis")).toMatchObject({ children: [{ name: "X" }] });
  });
});

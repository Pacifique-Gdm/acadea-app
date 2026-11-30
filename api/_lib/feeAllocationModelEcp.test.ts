// « Modèle ECP » (30/11/2026) — version 2, côté école : catégorie de chaque classe, montants exacts au centime,
// versements partiels en proportion, Primaire non concerné, « À choisir » bloquant, frais trop petit en rouge.
import { describe, expect, it } from "vitest";
import { buildModelPlan, classCategory, classSection, draftRubricsOfGroup, proposedFeeTypeId, type ModelFee } from "./feeAllocationModelPlan.js";
import { allocateFeeReceiptCumulative, validateFeeAllocationRubrics } from "./feeAllocationMath.js";
import { splitSubRubricCumulative } from "./feeAllocationSubRubrics.js";

const fc = (amount: number) => ({ fixedCdfMinor: Math.round(amount * 100) });
const pct = (value: number) => ({ basisPoints: Math.round(value * 100) });
/** Le vrai modèle ECP Kinshasa 2026-2027 de la consigne (identifiants fictifs). */
const template = {
  categories: [
    { id: "catmaternel", name: "Enseignement Maternel", section: "Maternelle" as const, options: [] },
    { id: "catcteb0001", name: "Cycle terminal de l'Éducation de base", section: "CTEB" as const, options: [] },
    { id: "catnormal01", name: "Enseignement normal", section: "Secondaire" as const, options: [{ name: "Sciences", aliases: [] }, { name: "Pédagogie générale", aliases: [] }, { name: "Littéraire", aliases: [] }] },
    { id: "catcommerce", name: "Technique social et commercial", section: "Secondaire" as const, options: [{ name: "Commerciale et Gestion", aliases: ["Comm & Gestion", "Comm/Gest", "CG"] }] },
    { id: "catagricol1", name: "Agricole, industriel, arts et métiers", section: "Secondaire" as const, options: [{ name: "Électricité", aliases: [] }] },
  ],
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "Frais ECC", subRubrics: [{ id: "synodeprov1", name: "Synode provincial ECC / Kinshasa", ...pct(20) }] },
    { id: "appui000001", name: "Appui aux besoins des enseignants", subRubrics: [{ id: "debout00001", name: "Enseignants debout", ...pct(93) }, { id: "assis000001", name: "Assis", ...pct(7) }] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", allocations: [
    { rubricId: "fonction001", mode: "category" as const, byCategory: { catmaternel: fc(21000), catcteb0001: fc(35000), catnormal01: fc(50000), catcommerce: fc(58000), catagricol1: fc(75000) } },
    { rubricId: "ecc00000001", mode: "fixed" as const, ...fc(20000) },
    { rubricId: "appui000001", mode: "rest" as const },
  ] }],
  defaultAllocations: [],
};
let n = 0;
const fee = (name: string, className: string, amount: number, option = ""): ModelFee => ({
  id: `frais${++n}`, name, label: name, amountMinor: Math.round(amount * 100), draftRevision: 0, rubrics: [], className,
  classOptionKey: option ? `${className}::option::${option}` : null,
});
const plan = (fees: ModelFee[], choices = {}) => buildModelPlan({ template, catalog: [], fees, currency: "CDF", choices });
const amounts = (group: { rows: Array<{ name: string; fixedMinor: number | null }> }) => Object.fromEntries(group.rows.map((row) => [row.name, row.fixedMinor]));
const ids = new Map([["fonctionnement", "a".repeat(32)], ["frais ecc", "b".repeat(32)], ["appui aux besoins des enseignants", "c".repeat(32)]]);

describe("modèle ECP côté école : catégorie de chaque classe", () => {
  it("sections d'Acadéa ; option reconnue par un autre nom ou une autre écriture ; jamais de devinette", () => {
    expect(["Maternelle 1", "4ème Primaire", "7ème CTEB", "3ème Humanité"].map(classSection)).toEqual(["Maternelle", "Primaire", "CTEB", "Secondaire"]);
    expect(classCategory(template, fee("F", "3ème Humanité", 1, "COMM & GESTION")).categoryId).toBe("catcommerce");
    expect(classCategory(template, fee("F", "3ème Humanité", 1, "CG")).status).toBe("alias");
    expect(classCategory(template, fee("F", "2ème Humanité", 1, "Pédagogie générale")).status).toBe("found");
    expect(classCategory(template, fee("F", "2ème Humanité", 1, "Coiffure")).status).toBe("choose");
    expect(classCategory(template, fee("F", "2ème Humanité", 1, "Coiffure"), "catagricol1")).toMatchObject({ status: "chosen", categoryId: "catagricol1" });
    expect(classCategory(template, fee("F", "4ème Primaire", 1)).status).toBe("primary");
  });
  it("un frais du Primaire suit « Tout autre frais » ; le choix de l'école reste prioritaire", () => {
    expect(proposedFeeTypeId(template, "Frais scolaires 4ème", undefined, "4ème Primaire")).toBe("default");
    expect(proposedFeeTypeId(template, "Frais scolaires 4ème", "fraisscol01", "4ème Primaire")).toBe("fraisscol01");
    expect(proposedFeeTypeId(template, "Frais scolaires 3ème", undefined, "3ème Humanité")).toBe("fraisscol01");
  });
});

describe("modèle ECP : cas de contrôle 3ème Commerciale et Gestion à 300 000 FC", () => {
  const commercial = fee("Frais scolaires", "3ème Humanité", 300000, "COMM & GESTION");
  const result = plan([commercial]);
  const group = result.groups[0];
  it("Fonctionnement 58 000 ; ECC 20 000 ; Appui 222 000 ; total 300 000,00 ; rien dans « Non affecté »", () => {
    expect(result.errors).toEqual([]);
    expect(amounts(group)).toEqual({ Fonctionnement: 5800000, "Frais ECC": 2000000, "Appui aux besoins des enseignants": 22200000 });
    const rubrics = draftRubricsOfGroup(group, ids);
    const validated = validateFeeAllocationRubrics(rubrics, commercial.amountMinor);
    expect(validated.unallocatedMinor).toBe(0);
    expect(validated.shares.reduce((total, share) => total + share.amountMinor, 0)).toBe(30000000);
  });
  it("3 versements inégaux (50 000, 120 000,55, 129 999,45) : partagés en proportion, totaux exacts au centime", () => {
    const { shares } = validateFeeAllocationRubrics(draftRubricsOfGroup(group, ids), commercial.amountMinor);
    const at = (cumulMinor: number) => Object.fromEntries(allocateFeeReceiptCumulative(shares, cumulMinor).map((line) => [line.rubricId, line.amountMinor]));
    // Premier versement de 50 000 FC. Le 1er niveau garde son arrondi actuel (accord du 30/11) : le centime qui reste
    // va à la plus grosse rubrique, d'où 9 666,66 / 3 333,33 / 37 000,01 (et non 9 666,67 / 37 000). Total : 50 000,00.
    expect(at(5000000)).toMatchObject({ ["a".repeat(32)]: 966666, ["b".repeat(32)]: 333333, ["c".repeat(32)]: 3700001 });
    let previous = at(0);
    for (const cumul of [5000000, 17000055, 30000000]) {
      const now = at(cumul);
      // Un centime donné n'est jamais repris ; chaque versement est entièrement partagé.
      for (const id of Object.keys(now)) expect(now[id]).toBeGreaterThanOrEqual(previous[id] ?? 0);
      expect(Object.values(now).reduce((a, b) => a + b, 0)).toBe(cumul);
      previous = now;
    }
    expect(previous).toMatchObject({ ["a".repeat(32)]: 5800000, ["b".repeat(32)]: 2000000, ["c".repeat(32)]: 22200000, UNALLOCATED: 0 });
  });
  it("Appui : Debout 206 460 + Assis 15 540 = 222 000 ; Hiérarchie 6 216 et Directions 466,20 sont DANS Assis", () => {
    const appui = splitSubRubricCumulative([{ id: "debout", mode: "percent", basisPoints: 9300 }, { id: "assis", mode: "percent", basisPoints: 700 }], 22200000);
    expect([appui.get("debout"), appui.get("assis")]).toEqual([20646000, 1554000]);
    const assis = splitSubRubricCumulative([{ id: "hierarchie", mode: "percent", basisPoints: 4000 }, { id: "directions", mode: "percent", basisPoints: 300 }], appui.get("assis")!);
    expect([assis.get("hierarchie"), assis.get("directions")]).toEqual([621600, 46620]);
    // Elles ne s'ajoutent pas : 58 000 + 20 000 + 206 460 + 15 540 = 300 000.
    expect(5800000 + 2000000 + appui.get("debout")! + appui.get("assis")!).toBe(30000000);
  });
});

describe("modèle ECP : école avec maternelle, primaire et secondaire", () => {
  const fees = [
    fee("Frais scolaires", "Maternelle 1", 150000),
    fee("Frais scolaires", "4ème Primaire", 10000),
    fee("Frais scolaires", "7ème CTEB", 200000),
    fee("Frais scolaires", "4ème Humanité", 320000, "Électricité"),
    fee("Frais scolaires", "2ème Humanité", 60000, "Pédagogie générale"),
  ];
  it("chaque classe a son montant ; le Primaire n'a aucun montant fixe et ne bloque jamais", () => {
    const result = plan(fees);
    expect(result.errors).toEqual([]);
    const byClass = Object.fromEntries(result.groups.map((group) => [group.fees[0].className, group]));
    expect(amounts(byClass["Maternelle 1"])).toEqual({ Fonctionnement: 2100000, "Frais ECC": 2000000, "Appui aux besoins des enseignants": 10900000 });
    expect(amounts(byClass["7ème CTEB"])["Fonctionnement"]).toBe(3500000);
    expect(amounts(byClass["4ème Humanité"])["Fonctionnement"]).toBe(7500000);
    // Primaire : « Tout autre frais » (vide ici) : aucun montant fixe, tout va dans « Non affecté ».
    expect(byClass["4ème Primaire"].typeId).toBe("default");
    expect(byClass["4ème Primaire"].rows).toEqual([]);
    expect(result.classes!.find((item) => item.section === "Primaire")).toMatchObject({ status: "primary", needed: false });
  });
  it("frais trop petit : ligne rouge courte, ce frais n'est pas préparé, les autres continuent ; jamais réduit", () => {
    const group = plan(fees).groups.find((item) => item.fees[0].className === "2ème Humanité")!;
    expect(group.skipped).toBe(true);
    expect(group.skippedText?.replace(/[\u00a0\u202f]/g, " ")).toBe("Frais scolaires 2ème Humanité — Pédagogie générale : 60 000 FC est plus petit que Fonctionnement + Frais ECC (70 000 FC). Corrigez le montant ou la catégorie.");
    expect(plan(fees).groups.filter((item) => !item.skipped)).toHaveLength(4);
  });
  it("option inconnue : « À choisir » bloque « Créer le brouillon » ; le choix de l'école débloque", () => {
    const unknown = fee("Frais scolaires", "2ème Humanité", 300000, "Coiffure");
    const blocked = plan([...fees, unknown]);
    expect(blocked.errors).toEqual(["Choisissez la catégorie de « 2ème Humanité — Coiffure » pour continuer."]);
    expect(blocked.groups.find((group) => group.fees.includes(unknown))!.skipped).toBe(true);
    const chosen = plan([...fees, unknown], { classCategories: { "2ème Humanité::option::Coiffure": "catagricol1" } });
    expect(chosen.errors).toEqual([]);
    expect(amounts(chosen.groups.find((group) => group.fees.includes(unknown))!)["Fonctionnement"]).toBe(7500000);
  });
});

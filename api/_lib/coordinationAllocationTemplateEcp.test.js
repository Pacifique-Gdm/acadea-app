// « Modèle ECP » (30/11/2026) — catégories, « Tout ce qui reste », montants selon la catégorie, trois niveaux et fusion, côté serveur.
import { describe, expect, it } from "vitest";
import { coordinationSchoolFacts, readAllocationEditorState, saveAllocationDraft, schoolSections, templateMissingCurrencies, validateAllocationTemplate } from "./coordinationAllocationTemplate.js";
import { optionMatchKey } from "./feeAllocationModelPlan.js";

const caller = { uid: "coord-1", role: "coordination_admin", coordinationId: "coord-a", profile: { name: "Coordinateur fictif" } };
const pct = (value) => ({ basisPoints: Math.round(value * 100) });
const fc = (amount) => ({ fixedCdfMinor: amount * 100 });

/** Le modèle ECP de la maquette, avec des identifiants fictifs. */
const categories = [
  { id: "catmaternel", name: "Maternel", section: "Maternelle", options: [] },
  { id: "catcteb0001", name: "CTEB", section: "CTEB", options: [] },
  { id: "catnormal01", name: "Normal", section: "Secondaire", options: [{ name: "Pédagogie générale", aliases: ["Pedagogie"] }] },
  { id: "catcommerce", name: "Technique social et commercial", section: "Secondaire", options: [{ name: "Commerciale et Gestion", aliases: [] }] },
];
const hierarchy = [
  { id: "proved00001", name: "PROVED", ...pct(10) },
  { id: "dirprov0001", name: "Directions provinciales", ...pct(3), mergedFrom: [{ name: "DIPROCOPE", ...pct(2) }, { name: "DIPROSERNIE", ...pct(1) }] },
];
const ecp = () => ({
  name: "Modèle ECP",
  categories,
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "ECC", subRubrics: [{ id: "synode00001", name: "Synode provincial", ...pct(20) }] },
    { id: "appui000001", name: "Appui", subRubrics: [
      { id: "debout00001", name: "Enseignants debout", ...pct(93) },
      { id: "assis000001", name: "Assis", ...pct(7), subRubrics: [{ id: "hierarchie1", name: "Hiérarchie", ...pct(40) }, ...hierarchy] },
    ] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", allocations: [
    { rubricId: "fonction001", mode: "category", byCategory: { catmaternel: fc(21000), catcteb0001: fc(35000), catnormal01: fc(50000), catcommerce: fc(58000) } },
    { rubricId: "ecc00000001", mode: "fixed", ...fc(20000) },
    { rubricId: "appui000001", mode: "rest" },
  ] }],
  defaultAllocations: [],
});

function fakeDb(initial = {}) {
  const records = new Map(Object.entries(initial));
  let reads = 0;
  const snapshot = (path) => ({ exists: records.has(path), data: () => structuredClone(records.get(path)) });
  const doc = (path) => ({ path, get: async () => { reads += 1; return snapshot(path); } });
  return {
    records, doc, reads: () => reads,
    collection: (name) => ({ where: (field, _, value) => ({ get: async () => ({
      docs: [...records].filter(([path, data]) => path.startsWith(`${name}/`) && data[field] === value).map(([, data]) => ({ data: () => data })) }) }) }),
    runTransaction: async (run) => {
      const writes = [];
      const result = await run({ get: (ref) => ref.get(), set: (ref, data) => writes.push([ref.path, data]), create: (ref, data) => writes.push([ref.path, data]) });
      writes.forEach(([path, data]) => records.set(path, structuredClone(data)));
      return result;
    },
  };
}

describe("modèle ECP : format", () => {
  it("accepte le modèle complet et le garde tel quel", () => {
    expect(validateAllocationTemplate(ecp())).toEqual(ecp());
  });
  it("un ancien modèle (sans catégories, deux niveaux) garde exactement la même forme", () => {
    const old = { name: "Ancien", rubrics: [{ id: "personnel01", name: "Personnel", subRubrics: [{ id: "ouvrier0001", name: "Ouvrier", basisPoints: 5000 }] }],
      feeTypes: [{ id: "minerval01", label: "Minerval", allocations: [{ rubricId: "personnel01", basisPoints: 10000 }] }], defaultAllocations: [] };
    const cleaned = validateAllocationTemplate(old);
    expect(cleaned).toEqual(old);
    expect("categories" in cleaned).toBe(false);
    expect("subRubrics" in cleaned.rubrics[0].subRubrics[0]).toBe(false);
  });
  it("refuse deux « Tout ce qui reste » dans un même type, et une valeur sur « Tout ce qui reste »", () => {
    const two = ecp();
    two.feeTypes[0].allocations[1] = { rubricId: "ecc00000001", mode: "rest" };
    expect(() => validateAllocationTemplate(two)).toThrow("une seule rubrique « Tout ce qui reste »");
    const valued = ecp();
    valued.feeTypes[0].allocations[2] = { rubricId: "appui000001", mode: "rest", basisPoints: 100 };
    expect(() => validateAllocationTemplate(valued)).toThrow("ne prend pas de valeur");
  });
  it("refuse une catégorie inconnue ou un montant par catégorie vide", () => {
    const unknown = ecp();
    unknown.feeTypes[0].allocations[0].byCategory = { autre000001: fc(10) };
    expect(() => validateAllocationTemplate(unknown)).toThrow("catégorie inconnue");
    const empty = ecp();
    empty.feeTypes[0].allocations[0].byCategory = {};
    expect(() => validateAllocationTemplate(empty)).toThrow("au moins un montant par catégorie");
  });
  it("une option (ou un autre nom) ne peut être que dans une seule catégorie, même écrite autrement", () => {
    const twice = ecp();
    twice.categories = [...categories.slice(0, 3), { ...categories[3], options: [{ name: "Commerciale et Gestion", aliases: ["Pédagogie Générale"] }] }];
    expect(() => validateAllocationTemplate(twice)).toThrow("déjà rangé ailleurs");
    expect(optionMatchKey("Commerciale & Gestion")).toBe(optionMatchKey("commerciale et gestion"));
    expect(optionMatchKey("Électricité")).toBe("electricite");
    // « et » au milieu d'un mot n'est pas retiré.
    expect(optionMatchKey("Mécanique générale")).toBe("mecaniquegenerale");
  });
  it("options seulement au Secondaire, une seule catégorie pour Maternelle et pour CTEB, jamais le Primaire", () => {
    const options = ecp();
    options.categories = [{ ...categories[0], options: [{ name: "Éveil", aliases: [] }] }, ...categories.slice(1)];
    expect(() => validateAllocationTemplate(options)).toThrow("seules les catégories du Secondaire");
    const two = ecp();
    two.categories = [...categories, { id: "catmatern02", name: "Maternel bis", section: "Maternelle", options: [] }];
    expect(() => validateAllocationTemplate(two)).toThrow("Une seule catégorie pour la section Maternelle");
    const primary = ecp();
    primary.categories = [...categories, { id: "catprimair1", name: "Primaire", section: "Primaire", options: [] }];
    expect(() => validateAllocationTemplate(primary)).toThrow("Section invalide");
  });
  it("trois niveaux au plus, total de chaque niveau ≤ 100 %, identifiants uniques à tous les niveaux", () => {
    const deep = ecp();
    deep.rubrics[2].subRubrics[1].subRubrics[0].subRubrics = [{ id: "quatrieme01", name: "Trop bas", ...pct(10) }];
    expect(() => validateAllocationTemplate(deep)).toThrow("trois niveaux au plus");
    const over = ecp();
    over.rubrics[2].subRubrics[1].subRubrics[0] = { id: "hierarchie1", name: "Hiérarchie", ...pct(90) };
    expect(() => validateAllocationTemplate(over)).toThrow("Les sous-sous-rubriques de « Assis » dépassent 100 %");
    const same = ecp();
    same.rubrics[2].subRubrics[1].subRubrics[0].id = "debout00001";
    expect(() => validateAllocationTemplate(same)).toThrow("Identifiant en double");
  });
  it("une fusion doit faire la somme de ses lignes et ne se fait qu'en pourcentage", () => {
    const wrong = ecp();
    wrong.rubrics[2].subRubrics[1].subRubrics[2].mergedFrom[1] = { name: "DIPROSERNIE", ...pct(2) };
    expect(() => validateAllocationTemplate(wrong)).toThrow("la fusion doit faire la somme");
    const fixed = ecp();
    fixed.rubrics[2].subRubrics[1].subRubrics[2] = { id: "dirprov0001", name: "Directions provinciales", mode: "fixed", ...fc(10), mergedFrom: hierarchy[1].mergedFrom };
    expect(() => validateAllocationTemplate(fixed)).toThrow("seules des lignes en pourcentage se fusionnent");
  });
  it("le contrôle des monnaies tient compte des montants par catégorie", () => {
    expect(templateMissingCurrencies(ecp())).toEqual(["USD"]);
  });
});

describe("modèle ECP : écoles de la coordination", () => {
  const schools = {
    "coordinationSchools/coord-a__s1": { coordinationId: "coord-a", schoolId: "s1", active: true },
    "coordinationSchools/coord-a__s2": { coordinationId: "coord-a", schoolId: "s2", active: true },
    "coordinationSchools/coord-a__s3": { coordinationId: "coord-a", schoolId: "s3", active: true },
    "schools/s1": { status: "active", currency: "CDF", educationLevels: ["Primaire", "Secondaire"], schoolOptions: ["pedagogie_generale"], schoolOptionDisplayNames: { pedagogie_generale: "Pédagogie générale" } },
    "schools/s2": { status: "active", currency: "CDF", schoolType: "Maternelle et Primaire" },
    "schools/s3": { status: "active", currency: "CDF", educationLevels: ["CTEB", "Secondaire"], schoolOptions: ["Pédagogie Générale", "Commerciale et Gestion"] },
  };
  it("lit les sections et les options réelles avec le nombre d'écoles, sans lecture en plus", async () => {
    const db = fakeDb(schools);
    expect(await coordinationSchoolFacts(db, "coord-a")).toEqual({
      currencies: ["CDF"],
      sections: ["Maternelle", "Primaire", "CTEB", "Secondaire"],
      options: [{ name: "Commerciale et Gestion", schools: 1 }, { name: "Pédagogie générale", schools: 2 }],
    });
    // Une lecture par école (pas d'année en cours ici) : les mêmes que pour les monnaies.
    expect(db.reads()).toBe(3);
  });
  it("l'écran reçoit les écoles ; les anciens appels gardent la même réponse", async () => {
    const db = fakeDb(schools);
    expect(await readAllocationEditorState({ db, caller })).toEqual({ draft: null, draftRevision: 0, currencies: ["CDF"] });
    expect((await readAllocationEditorState({ db, caller, withSchools: true })).schools.sections).toEqual(["Maternelle", "Primaire", "CTEB", "Secondaire"]);
  });
  it("reconnaît les sections écrites de plusieurs façons", () => {
    expect(schoolSections({ schoolType: "Mixte" })).toEqual(["Maternelle", "Primaire", "CTEB", "Secondaire"]);
    expect(schoolSections({ educationLevels: ["Humanités"] })).toEqual(["Secondaire"]);
    expect(schoolSections({})).toEqual([]);
  });
});

describe("modèle ECP : brouillon", () => {
  const draft = () => ({
    name: "ECP",
    categories: [{ id: "catnormal01", name: "Normal", section: "Secondaire", options: [{ name: "Pédagogie générale", aliases: ["Pedagogie"] }] }],
    rubrics: [{ id: "appui000001", name: "Appui", subRubrics: [{ id: "assis000001", name: "Assis", percent: "7",
      children: [{ id: "dirprov0001", name: "Directions provinciales", percent: "3", merged: [{ name: "DIPROCOPE", percent: "2" }, { name: "DIPROSERNIE", percent: "" }] }] }] }],
    feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", percents: {}, category: { appui000001: { catnormal01: { usd: "", cdf: "50000" } } }, rest: "appui000001" }],
    defaultPercents: {},
    defaultRest: "appui000001",
  });
  it("garde les catégories, le troisième niveau, les fusions et « Tout ce qui reste », même incomplets", async () => {
    const db = fakeDb();
    await saveAllocationDraft({ db, caller, input: { form: draft(), revision: 0 }, now: "2026-11-30T08:00:00.000Z" });
    expect((await readAllocationEditorState({ db, caller })).draft.form).toEqual(draft());
  });
  it("refuse une section inconnue et un quatrième niveau ne passe pas", async () => {
    const db = fakeDb();
    const bad = draft();
    bad.categories[0].section = "Primaire";
    await expect(saveAllocationDraft({ db, caller, input: { form: bad, revision: 0 } })).rejects.toThrow("Brouillon invalide");
    const deep = draft();
    deep.rubrics[0].subRubrics[0].children[0].children = [{ id: "trop0000001", name: "x", percent: "1" }];
    await saveAllocationDraft({ db, caller, input: { form: deep, revision: 0 } });
    expect("children" in (await readAllocationEditorState({ db, caller })).draft.form.rubrics[0].subRubrics[0].children[0]).toBe(false);
  });
});

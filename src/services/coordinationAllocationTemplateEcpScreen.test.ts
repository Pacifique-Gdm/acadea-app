// « Modèle ECP » (30/11/2026) — écran du Coordinateur selon la maquette acceptée : modes, catégories, 3 niveaux, fusion.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  formRow, formToTemplateInput, removeCategory, removeRubric, rowMode, setRowMode, templateFormProblems, unrankedSchoolOptions, optionSchools, withFormRow, type TemplateForm,
} from "./coordinationAllocationTemplate";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const editor = read("src/modules/coordination/AllocationTemplateEditor.tsx");
const lines = read("src/modules/coordination/AllocationTemplateLines.tsx");
const categoriesFile = read("src/modules/coordination/AllocationTemplateCategories.tsx");

const form = (): TemplateForm => ({
  name: "ECP Kinshasa 2026-2027",
  categories: [
    { id: "catmaternel", name: "Enseignement Maternel", section: "Maternelle", options: [] },
    { id: "catcommerce", name: "Technique social et commercial", section: "Secondaire", options: [{ name: "Commerciale et Gestion", aliases: ["COMM & GESTION"] }] },
  ],
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "Frais ECC", subRubrics: [] },
    { id: "appui000001", name: "Appui", subRubrics: [{ id: "debout00001", name: "Enseignants debout", percent: "93" }, { id: "assis000001", name: "Assis", percent: "7" }] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", percents: {} }],
  defaultPercents: {},
});

describe("modes d'une rubrique dans un type de frais", () => {
  it("pourcentage, montant fixe, selon la catégorie, « Tout ce qui reste » ; un seul « reste » par type", () => {
    let row = formRow(form(), 0);
    row = setRowMode(row, "fonction001", "category");
    row = setRowMode(row, "ecc00000001", "fixed");
    row = setRowMode(row, "appui000001", "rest");
    expect([rowMode(row, "fonction001"), rowMode(row, "ecc00000001"), rowMode(row, "appui000001")]).toEqual(["category", "fixed", "rest"]);
    // Un deuxième « reste » remplace le premier, qui repasse en pourcentage.
    const moved = setRowMode(row, "ecc00000001", "rest");
    expect([rowMode(moved, "ecc00000001"), rowMode(moved, "appui000001")]).toEqual(["rest", "percent"]);
    expect(moved.fixed).toBeUndefined();
  });
  it("le modèle ECP saisi à l'écran donne exactement le format du serveur", () => {
    let next = form();
    let row = setRowMode(setRowMode(setRowMode(formRow(next, 0), "fonction001", "category"), "ecc00000001", "fixed"), "appui000001", "rest");
    row = { ...row, category: { fonction001: { catmaternel: { usd: "", cdf: "21 000" }, catcommerce: { usd: "", cdf: "58000" } } }, fixed: { ecc00000001: { usd: "", cdf: "20000" } } };
    next = withFormRow(next, 0, row);
    expect(templateFormProblems(next, ["CDF"])).toEqual([]);
    expect(formToTemplateInput(next).feeTypes[0].allocations).toEqual([
      { rubricId: "fonction001", mode: "category", byCategory: { catmaternel: { fixedCdfMinor: 2100000 }, catcommerce: { fixedCdfMinor: 5800000 } } },
      { rubricId: "ecc00000001", mode: "fixed", fixedCdfMinor: 2000000 },
      { rubricId: "appui000001", mode: "rest" },
    ]);
  });
  it("« Tout autre frais » se lit et s'écrit au même format", () => {
    const next = withFormRow(form(), "default", setRowMode(formRow(form(), "default"), "appui000001", "rest"));
    expect(next.defaultRest).toBe("appui000001");
    expect(formRow(next, "default").rest).toBe("appui000001");
  });
  it("retirer une rubrique ou une catégorie efface aussi leurs montants partout", () => {
    let next = withFormRow(form(), 0, { percents: { fonction001: "10" }, category: { ecc00000001: { catcommerce: { usd: "", cdf: "5" } } }, rest: "appui000001" });
    next = removeRubric(next, "appui000001");
    expect(next.rubrics.map((rubric) => rubric.id)).toEqual(["fonction001", "ecc00000001"]);
    expect(next.feeTypes[0].rest).toBeUndefined();
    next = removeCategory(next, "catcommerce");
    expect(next.categories!.map((category) => category.id)).toEqual(["catmaternel"]);
    expect(next.feeTypes[0].category).toEqual({ ecc00000001: {} });
  });
});

describe("catégories : options réelles des écoles", () => {
  const schools = { sections: ["Maternelle", "Secondaire"] as Array<"Maternelle" | "Secondaire">, options: [{ name: "Commerciale et Gestion", schools: 11 }, { name: "COMM & GESTION", schools: 2 }, { name: "Coiffure", schools: 1 }] };
  it("compte les écoles d'une option écrite autrement, et propose seulement les options pas encore rangées", () => {
    expect(optionSchools(schools, "commerciale & gestion")).toBe(11);
    expect(unrankedSchoolOptions(form(), schools)).toEqual([{ name: "Coiffure", schools: 1 }]);
  });
});

describe("écran du Coordinateur (maquette du 30/11)", () => {
  it("quatre modes pour une rubrique, « % » ou « Fixe » à chaque niveau", () => {
    expect(editor).toContain('<option value="category">Montant fixe selon la catégorie</option><option value="rest" disabled={restTaken}>Tout ce qui reste</option>');
    expect(lines).toContain(">%</button>");
    expect(lines).toContain(">Fixe</button>");
  });
  it("Fusionner : textes longs à l'ordinateur, courts au téléphone, grisé sous 2 lignes", () => {
    for (const text of ["`Fusionner les ${mergeCount} lignes cochées`", '"Fusionner les lignes cochées"', "`Fusionner (${mergeCount})`", '"Fusionner"', "disabled={mergeCount < 2}"]) expect(lines).toContain(text);
    expect(lines).not.toContain("Fusionner les 0");
  });
  it("Ajouter : nom de la sous-rubrique cochée ; au téléphone « Ajouter dans « nom » », le nom passe à la ligne", () => {
    for (const text of ["`Ajouter une sous-sous-rubrique à « ${addTo} »`", "`Ajouter dans « ${addTo} »`", "disabled={!addTo}", "[overflow-wrap:anywhere]"]) expect(lines).toContain(text);
  });
  it("« Défaire la fusion », composition en petit, « ↳↳ Reste » sous les sous-sous-rubriques", () => {
    expect(lines).toContain("Défaire la fusion");
    expect(lines).toContain('.join(" + ")');
    expect(editor).toContain("↳↳ Reste : {groupRestText(children)}");
  });
  it("« Ajouter une rubrique » et « Ajouter un type de frais » sur une ligne, 50/50 ; aucun bouton « Actualiser »", () => {
    expect(editor).toMatch(/<ButtonBar \{\.\.\.twoButtons\}>\s*<button[^\n]*>Ajouter une rubrique<\/button>\s*<button[^\n]*>Ajouter un type de frais<\/button>/);
    for (const text of [editor, lines, categoriesFile]) expect(text).not.toMatch(/Actualiser|↻/);
  });
  it("catégories : seulement les sections réelles, Primaire « non concernée », options et autres noms ajoutés à l'écran", () => {
    for (const text of ["Ajouter une option à cette catégorie", "Ajouter l'option", "Autre nom : choisir une option de vos écoles", "non concernée", "Supprimer la catégorie", "sections.includes(category.section)"]) expect(categoriesFile).toContain(text);
    // Même style blanc pour tous les « Ajouter ».
    expect(categoriesFile).not.toContain("primary-button");
  });
  it("les nouveaux fichiers ne lisent aucune donnée d'école", () => {
    for (const text of [lines, categoriesFile]) expect(text).not.toMatch(/firebase\/firestore|students|payments|schoolId/);
  });
});

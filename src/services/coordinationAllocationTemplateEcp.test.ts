// « Modèle ECP » (30/11/2026) — formulaire du Coordinateur : catégories, « Tout ce qui reste », montants selon la catégorie,
// trois niveaux et fusion. Le serveur revalide tout ; ces tests vérifient l'aller-retour et les lignes « quoi compléter ».
import { describe, expect, it } from "vitest";
import { validateAllocationTemplate } from "../../api/_lib/coordinationAllocationTemplate.js";
import { formToTemplateInput, mergeSubLines, rowMode, templateFormProblems, templateToForm, unmergeSubLine, type AllocationTemplate, type TemplateFormSub } from "./coordinationAllocationTemplate";

const pct = (value: number) => ({ basisPoints: Math.round(value * 100) });
const fc = (amount: number) => ({ fixedCdfMinor: amount * 100 });
const base = { coordinationId: "coord-a", version: 1, publishedAt: "2026-11-30T08:00:00.000Z" };
const input = {
  name: "Modèle ECP",
  categories: [
    { id: "catmaternel", name: "Maternel", section: "Maternelle" as const, options: [] },
    { id: "catnormal01", name: "Normal", section: "Secondaire" as const, options: [{ name: "Pédagogie générale", aliases: ["Pedagogie"] }] },
  ],
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "ECC", subRubrics: [{ id: "synode00001", name: "Synode provincial", ...pct(20) }] },
    { id: "appui000001", name: "Appui", subRubrics: [
      { id: "debout00001", name: "Enseignants debout", ...pct(93) },
      { id: "assis000001", name: "Assis", ...pct(7), subRubrics: [
        { id: "hierarchie1", name: "Hiérarchie", ...pct(40) },
        { id: "dirprov0001", name: "Directions provinciales", ...pct(3), mergedFrom: [{ name: "DIPROCOPE", ...pct(2) }, { name: "DIPROSERNIE", ...pct(1) }] },
        { id: "fixe0000001", name: "Antenne", mode: "fixed" as const, ...fc(100) },
      ] },
    ] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", allocations: [
    { rubricId: "fonction001", mode: "category" as const, byCategory: { catmaternel: fc(21000), catnormal01: fc(50000) } },
    { rubricId: "ecc00000001", mode: "fixed" as const, ...fc(20000) },
    { rubricId: "appui000001", mode: "rest" as const },
  ] }],
  defaultAllocations: [{ rubricId: "appui000001", mode: "rest" as const }],
};
const template: AllocationTemplate = { ...base, ...input };

describe("formulaire du modèle ECP", () => {
  it("aller-retour exact : modèle → formulaire → envoi, et le serveur l'accepte tel quel", () => {
    const form = templateToForm(template);
    expect(formToTemplateInput(form)).toEqual(input);
    expect(validateAllocationTemplate(formToTemplateInput(form))).toEqual(input);
    expect(templateFormProblems(form, ["CDF"])).toEqual([]);
  });
  it("mode de chaque rubrique : reste, par catégorie, fixe, pourcentage", () => {
    const form = templateToForm(template);
    expect(form.rubrics.map((rubric) => rowMode(form.feeTypes[0], rubric.id))).toEqual(["category", "fixed", "rest"]);
    expect(rowMode({ percents: {} }, "fonction001")).toBe("percent");
    expect(form.defaultRest).toBe("appui000001");
  });
  it("chaque montant par catégorie est demandé, avec la catégorie nommée", () => {
    const form = templateToForm(template);
    form.feeTypes[0].category = { fonction001: { catmaternel: { usd: "", cdf: "21000" }, catnormal01: { usd: "", cdf: "" } } };
    expect(templateFormProblems(form, ["CDF"])).toEqual(["Saisissez un montant pour « Fonctionnement » (Normal) dans « Frais scolaires »."]);
  });
  it("le troisième niveau est contrôlé comme le deuxième", () => {
    const form = templateToForm(template);
    const assis = form.rubrics[2].subRubrics[1];
    assis.children = [...(assis.children ?? []), { id: "trop0000001", name: "", percent: "60" }];
    expect(templateFormProblems(form, ["CDF"])).toEqual(["Chaque sous-sous-rubrique de « Assis » doit avoir un nom.", "Les sous-sous-rubriques de « Assis » dépassent 100 %."]);
  });
  it("une option rangée deux fois est signalée, même écrite autrement", () => {
    const form = templateToForm(template);
    form.categories = [...(form.categories ?? []), { id: "catautre001", name: "Autre", section: "Secondaire", options: [{ name: "Pédagogie Générale", aliases: [] }] }];
    expect(templateFormProblems(form, ["CDF"])).toContain("« Pédagogie Générale » est déjà dans la catégorie « Normal » : une option ne peut être que dans une seule catégorie.");
  });
});

describe("fusion des sous-sous-rubriques", () => {
  const lines = (): TemplateFormSub[] => [
    { id: "a", name: "DIPROCOPE", percent: "2" }, { id: "b", name: "Hiérarchie", percent: "40" }, { id: "c", name: "DIPROSERNIE", percent: "1" },
    { id: "d", name: "Fixe", percent: "", mode: "fixed", usd: "", cdf: "100" },
  ];
  it("fusionne les lignes cochées à la place de la première, et la défait", () => {
    const merged = mergeSubLines(lines(), ["a", "c"], "m");
    expect(merged.map((line) => line.id)).toEqual(["m", "b", "d"]);
    expect(merged[0]).toEqual({ id: "m", name: "DIPROCOPE + DIPROSERNIE", percent: "3", merged: [{ name: "DIPROCOPE", percent: "2" }, { name: "DIPROSERNIE", percent: "1" }] });
    expect(unmergeSubLine(merged, "m").map((line) => [line.name, line.percent])).toEqual([["DIPROCOPE", "2"], ["DIPROSERNIE", "1"], ["Hiérarchie", "40"], ["Fixe", ""]]);
  });
  it("rien ne change sous 2 lignes, et un montant fixe ne se fusionne pas", () => {
    expect(mergeSubLines(lines(), ["a"])).toEqual(lines());
    expect(mergeSubLines(lines(), ["a", "d"])).toEqual(lines());
  });
  it("une ligne déjà fusionnée apporte ses propres lignes", () => {
    const twice = mergeSubLines(mergeSubLines(lines(), ["a", "c"], "m"), ["m", "b"], "n");
    expect(twice[0].percent).toBe("43");
    expect(twice[0].merged?.map((part) => part.name)).toEqual(["DIPROCOPE", "DIPROSERNIE", "Hiérarchie"]);
  });
});

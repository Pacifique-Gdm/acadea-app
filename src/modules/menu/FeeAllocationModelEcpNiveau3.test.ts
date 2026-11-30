// « Modèle ECP » (30/11/2026) — version 3 : l'exemple de calcul de l'école montre le 3e niveau DANS sa sous-rubrique.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AllocationModelScreen } from "./FeeAllocationModel";
import type { SchoolAllocationModel } from "../../services/feeAllocationModel";

const fc = (amount: number) => ({ fixedCdfMinor: amount * 100 });
const assisChildren = [{ id: "hierarchie1", name: "Hiérarchie", basisPoints: 4000 }, { id: "proved00001", name: "PROVED", basisPoints: 1000 }, { id: "directions1", name: "Directions provinciales", basisPoints: 300 }];
const template = {
  version: 1, name: "ECP Kinshasa 2026-2027",
  categories: [{ id: "catcommerce", name: "Ens. Sec. Technique Social, Commercial et assimilé", section: "Secondaire" as const, options: [{ name: "Commerciale et Gestion", aliases: ["COMM & GESTION"] }] }],
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "Frais ECC", subRubrics: [] },
    { id: "appui000001", name: "Appui aux besoins des enseignants", subRubrics: [{ id: "debout00001", name: "Enseignants debout", basisPoints: 9300 }, { id: "assis000001", name: "Assis", basisPoints: 700, subRubrics: assisChildren }] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", allocations: [
    { rubricId: "fonction001", mode: "category" as const, byCategory: { catcommerce: fc(58000) } },
    { rubricId: "ecc00000001", mode: "fixed" as const, ...fc(20000) },
    { rubricId: "appui000001", mode: "rest" as const },
  ] }],
  defaultAllocations: [],
};
const fees = [{ id: "f1", name: "Frais scolaires", label: "Frais scolaires", amountMinor: 30000000, draftRevision: 0, rubrics: [], className: "3ème Humanité", classOptionKey: "3ème Humanité::option::COMM & GESTION", typeId: "fraisscol01" }];
const html = () => renderToStaticMarkup(createElement(AllocationModelScreen, { onClose: () => {}, onSaved: () => {},
  model: { schoolId: "s", schoolYearId: "y", currency: "CDF", coordinationName: "Coordination", template, copy: null, active: false, lockedCount: 0, catalog: [], fees } as unknown as SchoolAllocationModel }))
  .replace(/[\u00a0\u202f]/g, " ");

describe("exemple de calcul : 3e niveau", () => {
  it("Hiérarchie 6 216, PROVED 1 554 et Directions 466,20 sont affichées DANS Assis 15 540 ; le total reste 300 000", () => {
    const page = html();
    for (const text of ["↳ Assis (7 %)", "15 540,00 FC", "↳ Hiérarchie (40 % de Assis)", "6 216,00 FC", "↳ PROVED (10 % de Assis)", "1 554,00 FC", "↳ Directions provinciales (3 % de Assis)", "466,20 FC", "300 000,00 FC ✓"]) expect(page).toContain(text);
    expect(page.match(/data-model-example-child/g)).toHaveLength(3);
  });
});

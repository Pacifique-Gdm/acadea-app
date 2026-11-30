// « Modèle ECP » (30/11/2026) — version 3 : 3e champ « Sous-sous-rubrique » dans les formulaires de dépense et de paie.
// Il n'apparaît que si la sous-rubrique choisie a des sous-sous-rubriques ; il est alors obligatoire.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AllocationSubRubricSelect, subRubricBlocks, subRubricSpendCheck, subRubricSpendError } from "./AllocationSubRubricSelect";

const assis = "2".repeat(16), hierarchie = "4".repeat(16), debout = "1".repeat(16);
const options = { required: true, currency: "CDF", rubrics: [{ id: "r", name: "Appui", active: true, availableMinor: 5000, subRubrics: [
  { id: debout, name: "Enseignants debout", availableMinor: 1000 },
  { id: assis, name: "Assis", availableMinor: 1000, children: [{ id: hierarchie, name: "Hiérarchie", availableMinor: 400 }, { id: "UNALLOCATED", name: "Reste (Assis)", availableMinor: 600 }] },
  { id: "UNALLOCATED", name: "Non affecté (Appui)", availableMinor: 3000 }] }] };
const spend = { options } as never;
const html = (value: string) => renderToStaticMarkup(createElement(AllocationSubRubricSelect, { spend, rubricId: "r", value, onChange: () => undefined, debitMinor: 500 }));

describe("3e champ « Sous-sous-rubrique »", () => {
  it("sous-rubrique sans 3e niveau : comme avant, pas de 3e champ", () => {
    expect(subRubricSpendCheck(spend, "r", debout, 500)).toMatchObject({ kind: "ready", sub: { id: debout }, over: false });
    expect(html(debout)).not.toContain("data-child-rubric");
  });
  it("sous-rubrique avec 3e niveau : 3e champ obligatoire, bouton bloqué tant qu'il est vide", () => {
    const check = subRubricSpendCheck(spend, "r", assis, 500);
    expect(check.kind).toBe("chooseChild");
    expect(subRubricBlocks(check)).toBe(true);
    expect(subRubricSpendError(check)).toBe("Choisissez la sous-sous-rubrique.");
    const page = html(assis);
    expect(page).toContain("Sous-sous-rubrique obligatoire");
    expect(page).toContain("Hiérarchie — disponible");
    expect(page).toContain("Reste (Assis) — disponible");
  });
  it("choix fait : la valeur envoyée est « sous-rubrique/sous-sous-rubrique » ; le solde est celui du 3e niveau", () => {
    const check = subRubricSpendCheck(spend, "r", `${assis}/${hierarchie}`, 500);
    expect(check).toMatchObject({ kind: "ready", sub: { id: `${assis}/${hierarchie}`, name: "Hiérarchie" }, availableMinor: 400, over: true });
    expect(subRubricSpendError(check, "CDF")).toContain("Solde insuffisant sur « Hiérarchie »");
    expect(subRubricSpendCheck(spend, "r", `${assis}/UNALLOCATED`, 500)).toMatchObject({ kind: "ready", availableMinor: 600, over: false });
    expect(html(`${assis}/${hierarchie}`)).toMatch(new RegExp(`<option value="${hierarchie}" selected="">Hiérarchie`));
  });
});

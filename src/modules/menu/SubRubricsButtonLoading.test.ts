// 1.42.5 (28/11/2026) : dans le formulaire d'une rubrique, le bouton des sous-rubriques est visible dès l'ouverture,
// à sa place définitive, grisé avec « Chargement… » tant que la liste des rubriques n'est pas reçue ; puis il devient actif.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("../../services/feeAllocation", async (load) => ({ ...(await load<object>()), loadRubricCatalog: () => new Promise(() => undefined) }));
import { RubricSubRubricsAccess, SubRubricsSection } from "./SubRubricsPanel";
import { BUTTON_ROW } from "./FeeAllocationSharing";

const wrapperOf = (html: string) => html.match(/<span class="([^"]*)"><button/)?.[1];

describe("1.42.5 — bouton des sous-rubriques visible tout de suite", () => {
  it("à l'ouverture : bouton grisé « Chargement… », pleine largeur, dans la même ligne que le bouton final", () => {
    const loading = renderToStaticMarkup(createElement(RubricSubRubricsAccess, { schoolId: "school", rubricId: "r", active: true, onChanged: () => undefined }));
    // 18/12/2026 (chargement officiel partout) : chargement officiel décrit dans le bouton grisé, au lieu de « Chargement… » nu.
    expect(loading).toMatch(/<button[^>]*disabled=""[^>]*data-sub-rubrics-loading="true"><span data-testid="button-loading"/);
    expect(loading).toContain('<span class="sr-only">Chargement des sous-rubriques…</span>');
    expect(loading).toContain("w-full");
    const ready = renderToStaticMarkup(createElement(SubRubricsSection, { schoolId: "school", rubric: { id: "r", name: "Fonctionnement", subRubrics: [] } as never, open: false, onToggle: () => undefined, onSaved: () => undefined }));
    expect(ready).toContain("Ajouter sous-rubriques");
    // Même ligne, même classe : rien ne bouge quand le bouton devient actif.
    expect(wrapperOf(loading)).toBe(BUTTON_ROW);
    expect(wrapperOf(ready)).toBe(BUTTON_ROW);
    expect(ready).not.toContain("disabled");
  });
  it("répartition non activée : toujours le message, pas de bouton", () => {
    const html = renderToStaticMarkup(createElement(RubricSubRubricsAccess, { schoolId: "school", rubricId: "r", active: false, onChanged: () => undefined }));
    expect(html).toContain("data-sub-rubrics-inactive");
    expect(html).not.toContain("Chargement…");
  });
});

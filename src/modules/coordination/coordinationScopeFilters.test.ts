// 07/12/2026 : « Toutes les écoles (12) » se lit en entier à 320 px ; l'ordinateur ne change pas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCOPE_FILTER_LABEL, SCOPE_FILTER_SELECT } from "./coordinationScopeFilters";

describe("listes « École » et « Année scolaire » de la Coordination", () => {
  it.each(["CoordinationStudents.tsx", "CoordinationControl.tsx"])("%s : les deux listes suivent la même règle", (file) => {
    const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
    for (const [name, aria] of [["École", "Filtrer par école"], ["Année scolaire", "Année scolaire"]]) {
      expect(source).toContain(`<label className={SCOPE_FILTER_LABEL}><span className="font-bold">${name}</span><select className={SCOPE_FILTER_SELECT} aria-label="${aria}"`);
    }
  });

  it("toute la largeur sous 375 px ; aucune règle au-delà de 439 px", () => {
    expect(SCOPE_FILTER_LABEL.split(" ")).toContain("max-[374px]:col-span-2");
    const responsive = `${SCOPE_FILTER_LABEL} ${SCOPE_FILTER_SELECT}`.split(" ").filter((name) => name.includes(":"));
    for (const name of responsive) expect(name).toMatch(/max-\[(374|439)px\]:/);
  });
});

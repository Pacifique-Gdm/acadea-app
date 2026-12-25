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

  it("téléphone : dans la barre commune, texte entier à 14 px (24/12/2026) ; aucune règle propre à l'écran", () => {
    for (const file of ["CoordinationStudents.tsx", "CoordinationControl.tsx"]) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
      expect(source).toMatch(/<ButtonBar phoneOnly className="col-span-full">\n\s*<label className=\{SCOPE_FILTER_LABEL\}>.*\n\s*<label className=\{SCOPE_FILTER_LABEL\}>.*\n\s*<\/ButtonBar>/);
    }
    expect(`${SCOPE_FILTER_LABEL} ${SCOPE_FILTER_SELECT}`).not.toContain(":");
  });
});

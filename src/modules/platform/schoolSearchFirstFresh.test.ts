import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Version 1.70.0 : la liste des écoles ne doit pas montrer une école supprimée ou changée
// gardée dans la mémoire de 20 secondes du serveur, à l'ouverture de l'onglet « Écoles ».
describe("recherche des écoles : première lecture directe", () => {
  const hook = readFileSync("src/modules/platform/useSchoolSearch.ts", "utf8");
  it("la première recherche demande une relecture directe", () => {
    expect(hook).toContain("const fresh = useRef(true);");
    expect(hook).toContain("...(fresh.current ? { fresh: true } : {})");
  });
  it("les recherches suivantes reprennent la mémoire du serveur", () => {
    expect(hook).toContain("fresh.current = false;");
  });
});

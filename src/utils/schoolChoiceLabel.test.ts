// 11/12/2026 : deux écoles de même nom se distinguent par l'adresse dans les listes de choix.
import { describe, expect, it } from "vitest";
import { schoolChoiceLabel } from "./schoolChoiceLabel";

const schools = [
  { id: "a", name: "LYCÉE FRANCO-LATIN LAROUSSE", address: "Commune de Ngaliema" },
  { id: "b", name: "Lycée Franco-Latin  Larousse", address: "Commune de Limete" },
  { id: "c", name: "C.S LUMBULA", address: "Kinshasa" },
];
describe("nom d'école dans les listes", () => {
  it("même nom : adresse à côté", () => {
    expect(schoolChoiceLabel(schools[0], schools)).toBe("LYCÉE FRANCO-LATIN LAROUSSE — Commune de Ngaliema");
    expect(schoolChoiceLabel(schools[1], schools)).toBe("Lycée Franco-Latin  Larousse — Commune de Limete");
  });
  it("nom unique : inchangé", () => {
    expect(schoolChoiceLabel(schools[2], schools)).toBe("C.S LUMBULA");
  });
});

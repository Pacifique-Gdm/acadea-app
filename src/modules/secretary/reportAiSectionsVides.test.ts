import { describe, expect, it } from "vitest";
import { validateAiSectionsForScope } from "./reportAiSections";

// Essai du 9/12/2026 : l'écran refaisait le même refus que le serveur pour une rubrique laissée vide.
describe("rubriques vides à l'écran", () => {
  const sent = { subject: "Convocation", details: "", justification: "" };
  it("accepte une rubrique vide qui était vide", () => {
    expect(validateAiSectionsForScope("full_document", sent, { subject: "Convocation de parent", details: "", justification: "" })).toBe(true);
  });
  it("refuse une rubrique remplie qui revient vide, et une réponse toute vide", () => {
    expect(validateAiSectionsForScope("full_document", sent, { subject: "", details: "", justification: "" })).toBe(false);
    expect(validateAiSectionsForScope("full_document", sent, { subject: "  ", details: "Détail", justification: "" })).toBe(false);
  });
});

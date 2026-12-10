import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recipientCountLabel, recipientDirectoryQuestion, schoolCategoryQuestion, SEND_TO_LABEL } from "./administrativeRecipientSelection";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("Page Message : « Envoyer à », puis une question qui suit le choix (10/12/2026)", () => {
  it("la ligne du compte a le bon singulier et le bon pluriel", () => {
    expect(recipientCountLabel(0, "parent")).toBe("0 parent destinataire");
    expect(recipientCountLabel(1, "parent")).toBe("1 parent destinataire");
    expect(recipientCountLabel(2, "administratif")).toBe("2 administratifs destinataires");
    expect(recipientCountLabel(3, "école", "écoles")).toBe("3 écoles destinataires");
    expect(recipientCountLabel(2, "directeur de discipline", "directeurs de discipline")).toBe("2 directeurs de discipline destinataires");
  });

  it("le 2e champ porte une question selon le 1er choix", () => {
    expect(SEND_TO_LABEL).toBe("Envoyer à");
    expect(schoolCategoryQuestion("parents")).toBe("Quels parents ?");
    expect(schoolCategoryQuestion("administrative")).toBe("Quels administratifs ?");
    expect(schoolCategoryQuestion("teachers")).toBe("Quels enseignants ?");
    expect(schoolCategoryQuestion("coordination")).toBe("Quels coordinateurs ?");
    expect(recipientDirectoryQuestion("teacher")).toBe("Quels enseignants ?");
    expect(recipientDirectoryQuestion("subCoordination")).toBe("Quels sous-coordinateurs ?");
  });

  it("aucun écran Message n'appelle plus ses deux champs « Destinataires »", () => {
    const screens = {
      ecole: read("./MessagesModule.tsx"),
      parent: read("../parent/ParentPortal.tsx"),
      coordination: read("../coordination/CoordinationMessage.tsx"),
      plateforme: read("../platform/PlatformMessages.tsx"),
    };
    for (const source of Object.values(screens)) {
      expect(source).toContain("SEND_TO_LABEL");
      expect(source).not.toMatch(/>\s*Destinataires\s*</);
      for (const old of ["parent(s) sélectionné(s)", "école(s) trouvée(s)", "destinataire(s) trouvé(s)", "choisi(s)"]) expect(source).not.toContain(old);
    }
    expect(screens.coordination).toContain("{`Quels ${words[1]} ?`}");
    expect(screens.coordination).toContain("recipientCountLabel(chosenCount, words[0], words[1])");
    expect(screens.plateforme).toContain('school_admin: "Quelles écoles ?"');
    expect(screens.plateforme).toContain("recipientCountLabel(chosenPlaces, recipientWords[role][0], recipientWords[role][1])");
    // Droits d'envoi inchangés : les catégories proposées restent celles d'avant.
    expect(read("./administrativeRecipientSelection.ts")).toContain('{ value: "parents", label: "Parents d\'élèves" }');
  });
});

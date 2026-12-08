import { describe, expect, it } from "vitest";
import { aiFieldLabel, aiSectionsAsText, frenchAiText } from "./aiSectionText";

const labels = { mainMessage: "Message principal", effectiveDate: "Date d’application", subject: "Objet", conclusion: "Conclusion" };

describe("aucun code anglais dans l'assistant du Secrétariat", () => {
  it("nomme les informations manquantes en français", () => {
    expect(aiFieldLabel("effectiveDate", labels)).toBe("Date d’application");
    expect(aiFieldLabel("documentContext.endTime", labels)).toBe("Heure de fin");
    expect(aiFieldLabel("Nom du destinataire", labels)).toBe("Nom du destinataire");
    expect(aiFieldLabel("unknownField", labels)).toBe("");
  });

  it("remplace les codes dans les phrases sans toucher au français", () => {
    expect(frenchAiText("La rubrique mainMessage et « subject » sont vides.", labels)).toBe("La rubrique « Message principal » et « Objet » sont vides.");
    expect(frenchAiText("Vérifiez [effectiveDate].", labels)).toBe("Vérifiez « Date d’application ».");
    expect(frenchAiText("La date et la conclusion sont à relire « avant jeudi ».", labels)).toBe("La date et la conclusion sont à relire « avant jeudi ».");
  });

  it("copie le texte avec les noms des rubriques", () => {
    expect(aiSectionsAsText(["subject", "mainMessage"], { subject: "Réunion", mainMessage: "Samedi" }, labels)).toBe("Objet :\nRéunion\n\nMessage principal :\nSamedi");
  });
});

import { describe, expect, it } from "vitest";
import type { AiWritingRequest } from "./types.js";
import { buildInstructions, parseProviderResponse, validateInput } from "./writingAssistant.js";

// Essai du 9/12/2026 : 12 lettres et reformulations sur 13 refusées parce qu'une rubrique était vide.
const sections = { subject: "Convocation", salutation: "Monsieur,", introduction: "", mainMessage: "Votre fils a 6 absences. Venez le jeudi 17 décembre 2026 à 10 h.", details: "", justification: "", expectedFollowUp: "", conclusion: "", closingFormula: "" };
const input = validateInput({
  idempotencyKey: "123e4567-e89b-42d3-a456-426614174000", schoolId: "school-1", academicYearId: "year-1",
  documentType: "outgoing_correspondence", documentCategory: "courrier", documentTypeLabel: "Convocation", documentDate: "2026-12-09", scope: "full_document", sections,
  documentContext: { date: "2026-12-09", schoolName: "École test", academicYearName: "2026-2027" },
  action: "reformulate", tone: "administrative", length: "standard", additionalInstruction: "Rédiger toute la lettre.", originalText: "", consentConfirmed: true,
} as AiWritingRequest);
const answer = (changes: Record<string, string>) => ({ proposedText: "", scope: "full_document", warnings: [], missingInformation: [], sections: { subject: "Convocation de parent", salutation: "Monsieur,", introduction: "Nous avons l’honneur de vous écrire.", mainMessage: "Votre fils compte 6 absences. Nous vous prions de vous présenter le jeudi 17 décembre 2026 à 10 h.", details: "", justification: "", expectedFollowUp: "", conclusion: "Nous comptons sur votre présence.", closingFormula: "Veuillez agréer, Monsieur, l’expression de notre considération.", ...changes } });

describe("rubriques laissées vides par la secrétaire", () => {
  it("accepte une rubrique vide qui était vide, et la signale « à compléter »", () => {
    const result = parseProviderResponse(answer({}), input, "vide");
    expect(result.sections?.details).toBe("");
    expect(result.missingInformation).toEqual(expect.arrayContaining([
      { field: "details", message: "À compléter : aucune information fournie." },
      { field: "justification", message: "À compléter : aucune information fournie." },
      { field: "expectedFollowUp", message: "À compléter : aucune information fournie." },
    ]));
  });

  it("garde le message de l'IA quand elle a déjà signalé la rubrique", () => {
    const result = parseProviderResponse({ ...answer({}), missingInformation: [{ field: "details", message: "Lieu du rendez-vous non fourni." }] }, input, "signale");
    expect(result.missingInformation.filter((item) => item.field === "details")).toEqual([{ field: "details", message: "Lieu du rendez-vous non fourni." }]);
  });

  it("vide un simple tiret ou des points mis à la place d'une rubrique vide", () => {
    expect(parseProviderResponse(answer({ details: "—", justification: "..." }), input, "tiret").sections).toMatchObject({ details: "", justification: "" });
  });

  it("refuse toujours une rubrique remplie par la secrétaire qui revient vide", () => {
    expect(() => parseProviderResponse(answer({ mainMessage: "" }), input, "perdue")).toThrowError("incomplète");
    expect(() => parseProviderResponse(answer({ subject: "-" }), input, "perdue")).toThrowError("incomplète");
  });

  it("refuse une réponse entièrement vide", () => {
    const empty = Object.fromEntries(Object.keys(sections).map((key) => [key, ""]));
    expect(() => parseProviderResponse(answer(empty), input, "rien")).toThrowError("incomplète");
  });

  it("demande à l'IA de laisser vide ce qui manque au lieu d'inventer", () => {
    const text = buildInstructions(input);
    expect(text).toContain("retourne-la vide");
    expect(text).toContain("missingInformation");
    expect(text).toContain("N'invente jamais de fait");
  });
});

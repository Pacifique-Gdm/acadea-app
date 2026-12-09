import { describe, expect, it } from "vitest";
import { HttpsError } from "firebase-functions/v2/https";
import { containsForbiddenAiContent, sanitizeAiText } from "./sanitize.js";
import { STUDY_RESPONSE_FORMAT, buildStudyOpenAiBody, clarifyHomonyms, studyAiDay, validateStudyAiInput, validateStudyAiResponse, type StudyAiResponse } from "./studyAssistant.js";
import { buildInstructions, validateInput } from "./writingAssistant.js";
import type { AiWritingRequest } from "./types.js";

// Défauts vus pendant les 44 demandes du 9/12/2026 sur le site d'essai.
const context = { teachers: ["Kabeya Fictif Jean", "Kabeya Fictif Paul", "Mbala Fictive"], classes: ["8ème CTEB"], subjects: ["Mathématiques"], rooms: ["Salle 1"] };
const request = (prompt: string) => ({ schoolId: "school-1", schoolYearId: "year-1", prompt, idempotencyKey: "00000000-0000-4000-8000-000000000001", context });
const answer = (overrides: Partial<StudyAiResponse> = {}): StudyAiResponse => ({ intent: "APPLY_AVAILABILITY_CONSTRAINT", explanation: "Indisponible.", entityType: "teacher", entityQuery: "Kabeya", constraints: [{ type: "UNAVAILABLE_DAY", dayOfWeek: "mardi", time: "" }], preferences: [], requiresConfirmation: true, clarificationOptions: [], ...overrides });

describe("mots refusés à tort", () => {
  it("accepte « le diagnostic de la situation », refuse toujours les données médicales", () => {
    expect(containsForbiddenAiContent("L'équipe a fait le diagnostic de la situation des retards.")).toBe(false);
    for (const text of ["Diagnostic : asthme", "diagnostic médical de l'élève", "Il a été diagnostiqué épileptique", "Allergie aux arachides"]) expect(containsForbiddenAiContent(text), text).toBe(true);
    expect(sanitizeAiText("Diagnostic: information privée").sanitized).not.toContain("information privée");
  });

  it("accepte « Supprime les heures creuses », refuse toujours l'effacement d'une donnée", () => {
    expect(validateStudyAiInput(request("Supprime les heures creuses de la 8ème CTEB")).prompt).toContain("heures creuses");
    for (const prompt of ["Supprime l’horaire", "Supprimer toutes les classes", "supprime les enseignants", "Supprime tout"]) expect(() => validateStudyAiInput(request(prompt)), prompt).toThrow(HttpsError);
  });
});

describe("jours de la semaine seulement", () => {
  it("le schéma de l'IA n'accepte que les 7 jours ou rien", () => {
    const day = STUDY_RESPONSE_FORMAT.schema.properties.constraints.items.properties.dayOfWeek as { enum: readonly string[] };
    expect(day.enum).toEqual(["", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]);
  });

  it("vide un jour mal écrit, garde un vrai jour", () => {
    expect(studyAiDay("mercredi Dɛn?")).toBe("");
    expect(studyAiDay("mercredi 16/12/2026 UTC+1/UTC+2 ?")).toBe("");
    expect(studyAiDay(" Jeudi ")).toBe("jeudi");
    expect(studyAiDay("wednesday")).toBe("mercredi");
    expect(validateStudyAiResponse(answer({ constraints: [{ type: "UNAVAILABLE_DAY", dayOfWeek: "mercredi Dɛn?", time: "" }] })).constraints[0]!.dayOfWeek).toBe("");
  });
});

describe("même nom et information manquante", () => {
  it("deux Kabeya : l'IA demande lequel, ne choisit jamais seule", () => {
    const result = clarifyHomonyms(answer(), context.teachers);
    expect(result).toMatchObject({ intent: "NEEDS_CLARIFICATION", requiresConfirmation: false, clarificationOptions: ["Kabeya Fictif Jean", "Kabeya Fictif Paul"] });
    expect(result.explanation).toContain("Précisez lequel");
  });

  it("un nom complet ou unique ne demande rien", () => {
    expect(clarifyHomonyms(answer({ entityQuery: "Kabeya Fictif Paul" }), context.teachers).intent).toBe("APPLY_AVAILABILITY_CONSTRAINT");
    expect(clarifyHomonyms(answer({ entityQuery: "mbala" }), context.teachers).intent).toBe("APPLY_AVAILABILITY_CONSTRAINT");
  });

  it("les deux assistants doivent dire ce qui manque au lieu d'inventer", () => {
    expect(buildStudyOpenAiBody(validateStudyAiInput(request("Résume l’horaire")), "gpt-6.1-terra").instructions).toContain("dis précisément dans explanation ce qui manque");
    const writing = validateInput({ idempotencyKey: "123e4567-e89b-42d3-a456-426614174000", schoolId: "school-1", academicYearId: "year-1", documentType: "outgoing_correspondence", documentCategory: "courrier", documentTypeLabel: "Lettre", documentDate: "2026-12-09", scope: "full_document", sections: { subject: "Collecte de livres", salutation: "Monsieur,", introduction: "", mainMessage: "La collecte de livres a bien marché.", details: "", justification: "", expectedFollowUp: "", conclusion: "", closingFormula: "" }, documentContext: { date: "2026-12-09", schoolName: "École test", academicYearName: "2026-2027" }, action: "reformulate", tone: "administrative", length: "standard", additionalInstruction: "Ajoute un pourcentage de réussite.", originalText: "", consentConfirmed: true } as AiWritingRequest);
    expect(buildInstructions(writing)).toContain("dis précisément ce qui manque dans missingInformation");
  });
});

describe("confirmation fixée par le serveur (fin de « Confirmation IA incohérente »)", () => {
  it("une modification demande toujours confirmation, une simple explication jamais", () => {
    expect(validateStudyAiResponse(answer({ requiresConfirmation: false })).requiresConfirmation).toBe(true);
    expect(validateStudyAiResponse(answer({ intent: "SUMMARIZE_SCHEDULE", entityType: "none", entityQuery: "", constraints: [], requiresConfirmation: true })).requiresConfirmation).toBe(false);
  });
});

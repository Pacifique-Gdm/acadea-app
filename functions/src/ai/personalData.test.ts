import { describe, expect, it } from "vitest";
import { createPersonalDataMask, readKnownNames } from "./personalData.js";
import { buildOpenAiRequestBody, minimizeAiRequest, requestMask } from "./writingAssistant.js";
import { buildStudyOpenAiBody, maskStudyAiInput, validateStudyAiInput } from "./studyAssistant.js";
import type { AiWritingRequest } from "./types.js";

// Personnes inventées.
const names = {
  students: ["ILUNGA Exemple Tshala", "MWAMBA Fictif Grâce", "KABONGO De La Croix", "Jean Pierre Essai"],
  teachers: ["Mbuyi Modèle", "Kabongo Témoin"],
  parents: ["Ngalula Exemple"],
};
const hide = (text: string, options = {}) => {
  const data = createPersonalDataMask(names, [text], options);
  const masked = data.mask(text);
  return { masked, restored: data.restoreAll(masked), data };
};

describe("noms masqués puis remis", () => {
  it.each([
    ["Tshala Ilunga est absente.", "[ÉLÈVE 1] est absente."],
    ["L’élève ilunga exemple tshala est absente.", "L’élève [ÉLÈVE 1] est absente."],
    ["Le cahier d’Ilunga, rendu par Mbuyi.", "Le cahier d’[ÉLÈVE 1], rendu par [ENSEIGNANT 1]."],
    ["Tshala Ilunga a parlé. Tshala est partie.", "[ÉLÈVE 1] a parlé. [ÉLÈVE 1B] est partie."],
    ["Jean-Pierre Essai et Madame Ngalula", "[ÉLÈVE 1] et Madame [PARENT 1]"],
    ["Croix de la classe", "[ÉLÈVE 1] de la classe"],
    ["Kabongo arrive.", "[PERSONNE 1] arrive."],
    ["Mwamba Fictiff est malade", "[ÉLÈVE 1] est malade"],
    ["Monsieur Inconnu Personne et l’élève Nouvelle", "Monsieur [PERSONNE 1] et l’élève [ÉLÈVE 1]"],
    ["Mme. Inconnue, tél. 0810 000 000 ou 0820 000 000", "Mme. [PERSONNE 1], tél. [TÉLÉPHONE] ou [TÉLÉPHONE 2]"],
    ["Écrire à mbuyi.modele@exemple.test", "Écrire à [EMAIL]"],
    ["Élève : Inconnu Total, adresse : avenue Ilunga 12", "Élève : [ÉLÈVE 1], adresse: [ADRESSE]"],
  ])("%s", (text, expected) => {
    const { masked, restored } = hide(text);
    expect(masked).toBe(expected);
    expect(restored.replace("adresse:", "adresse :")).toBe(text);
  });

  it.each([
    "Grâce à vous, la réunion du lundi 7 décembre a eu lieu.", "Monsieur le Directeur, Madame la Préfète,", "les parents de la classe de 6e", "Madame, Monsieur,", "un exemple simple et un modèle de lettre",
  ])("ne touche pas « %s »", (text) => expect(hide(text).masked).toBe(text));

  it("respecte un repère déjà écrit par la personne et accepte une casse différente", () => {
    const { masked, data } = hide("[ÉLÈVE 1] et Tshala Ilunga");
    expect(masked).toBe("[ÉLÈVE 1] et [ÉLÈVE 2]");
    expect(data.restoreAll({ a: ["[élève  2]", "[ÉLÈVE 1]"] })).toEqual({ a: ["Tshala Ilunga", "[ÉLÈVE 1]"] });
  });

  it("signale un nom perdu ou un repère inventé", () => {
    const { masked, data } = hide("Tshala Ilunga et Mbuyi. Tshala est là.");
    expect(data.compare([masked], ["[ÉLÈVE 1B] et [ENSEIGNANT 1]"])).toEqual({ lost: [], invented: false });
    expect(data.compare([masked], ["[ÉLÈVE 1] et [ÉLÈVE 7]"])).toEqual({ lost: ["Mbuyi"], invented: true });
  });

  it("ne remet jamais un secret", () => expect(hide("mot de passe: abc123").restored).toBe("mot de passe: [MASQUÉ]"));

  it("accepte une page sans liste de noms ou une liste abîmée", () => {
    const empty = { students: [], teachers: [], parents: [] };
    expect(readKnownNames(undefined)).toEqual(empty);
    expect(readKnownNames({ students: [1, null, " ", "x".repeat(161)], teachers: "a" })).toEqual(empty);
  });

  it("reste rapide avec une grande école et un long texte", () => {
    const students = Array.from({ length: 5000 }, (_, index) => `Nom${"abcdefghij"[index % 10]} De Prenom${String.fromCharCode(97 + index % 26)}`);
    const text = "Noma est dans la cour de Prenomb. ".repeat(350), started = Date.now();
    createPersonalDataMask({ ...names, students }, [text]).mask(text);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("rien de nominatif dans l'envoi à OpenAI", () => {
  it("Secrétariat", () => {
    const input = { action: "reformulate", scope: "full_document", sections: { mainMessage: "Tshala Ilunga doit 25 000 FC à Mbuyi avant le 20-12-2026." }, originalText: "Tshala Ilunga", additionalInstruction: "Cite Ngalula", documentCategory: "courrier", documentType: "outgoing_correspondence", documentTypeLabel: "Lettre", documentContext: { academicYearName: "2026-2027" }, tone: "formal", length: "short", knownNames: names } as unknown as AiWritingRequest;
    const body = JSON.stringify(buildOpenAiRequestBody(minimizeAiRequest(input, requestMask(input)), "modele"));
    expect(body).not.toMatch(/tshala|ilunga|mbuyi|ngalula|mwamba/i);
    for (const kept of ["25 000 FC", "20-12-2026", "2026-2027", "[ÉLÈVE 1]", "[ENSEIGNANT 1]", "[PARENT 1]"]) expect(body).toContain(kept);
  });

  it("Direction des études : noms en minuscules reconnus, nom complet rendu à l'écran", () => {
    const input = validateStudyAiInput({ schoolId: "e", schoolYearId: "a", idempotencyKey: "c", prompt: "mbuyi ne travaille pas le lundi, prévenir Tshala Ilunga", context: { teachers: names.teachers, classes: ["6e A"] }, knownNames: { students: names.students } });
    const { masked, personalData } = maskStudyAiInput(input);
    const body = JSON.stringify(buildStudyOpenAiBody(masked, "modele"));
    expect(body).not.toMatch(/mbuyi|kabongo|tshala|ilunga|mwamba/i);
    expect(masked.prompt).toBe("[ENSEIGNANT 1] ne travaille pas le lundi, prévenir [ÉLÈVE 1]");
    expect(masked.context).toMatchObject({ teachers: ["[ENSEIGNANT 1]"], teacherCount: 2, classes: ["6e A"] });
    expect(personalData.restoreAll({ entityQuery: "[ENSEIGNANT 1]" })).toEqual({ entityQuery: "Mbuyi Modèle" });
  });
});

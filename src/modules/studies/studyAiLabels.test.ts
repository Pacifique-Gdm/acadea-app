import { describe, expect, it } from "vitest";
import { STUDY_AI_INTENTS } from "./studyAssistant";
import { frenchStudyText, studyConstraintLabel, studyIntentLabel, studyPreferenceLabel } from "./studyAiLabels";
import { aiErrorMessage, withoutHttpStatus } from "../../services/secretaryAi";
import { userFacingError } from "../../utils/userFacingError";

describe("aucun code anglais dans l'assistant de la Direction des études", () => {
  it("donne un texte français à chaque demande, règle et souhait", () => {
    for (const intent of STUDY_AI_INTENTS) expect(studyIntentLabel(intent)).toMatch(/^[a-zà-ÿ’ ]+$/);
    for (const type of ["UNAVAILABLE_DAY", "UNAVAILABLE_AFTER", "PREFER_MORNING", "REDUCE_GAPS", "DISTRIBUTE_SUBJECT"] as const) expect(studyConstraintLabel({ type, dayOfWeek: "", time: "" })).not.toMatch(/[A-Z_]/);
    expect(studyPreferenceLabel({ type: "MINIMIZE_CHANGES" })).toBe("changer le moins de cours possible");
  });

  it("précise le jour et l'heure", () => {
    expect(studyConstraintLabel({ type: "UNAVAILABLE_DAY", dayOfWeek: "WEDNESDAY", time: "" })).toBe("absent toute la journée le mercredi");
    expect(studyConstraintLabel({ type: "UNAVAILABLE_AFTER", dayOfWeek: "Vendredi", time: "11:00" })).toBe("absent après 11 h le vendredi");
    expect(studyConstraintLabel({ type: "UNAVAILABLE_AFTER", dayOfWeek: "", time: "09:30" })).toBe("absent après 9 h 30");
  });

  it("remplace un code glissé dans l'explication", () => {
    expect(frenchStudyText("Horaire PUBLISHED : UNAVAILABLE_DAY (monday).")).toBe("Horaire publié : absent toute la journée (lundi).");
    expect(frenchStudyText("Aucun changement le lundi.")).toBe("Aucun changement le lundi.");
  });

  it("affiche tels quels les messages de plafond et de longueur", () => {
    for (const [code, message] of [["functions/resource-exhausted", "L’assistant a atteint sa limite de dépense du mois. Il reviendra le mois prochain."], ["functions/invalid-argument", "Le texte dépasse la longueur permise. Choisissez moins de rubriques."]]) {
      const error = Object.assign(new Error(message), { code });
      expect(userFacingError(error, "")).toBe(message);
      expect(userFacingError(aiErrorMessage(error), "")).toBe(message);
      expect(aiErrorMessage(withoutHttpStatus(Object.assign(new Error(`${message} [429]`), { code })))).toBe(message);
    }
  });
});

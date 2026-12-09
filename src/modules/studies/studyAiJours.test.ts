import { describe, expect, it } from "vitest";
import { studyConstraintLabel } from "./studyAiLabels";

// Essai du 9/12/2026 : « absent toute la journée le mercredi Dɛn? » s'affichait à l'écran.
describe("jour affiché dans « Demande comprise »", () => {
  it("n'affiche jamais un jour mal écrit", () => {
    expect(studyConstraintLabel({ type: "UNAVAILABLE_DAY", dayOfWeek: "mercredi Dɛn?", time: "" })).toBe("absent toute la journée");
    expect(studyConstraintLabel({ type: "UNAVAILABLE_DAY", dayOfWeek: "mercredi-lundi ? mercredi : mercredi", time: "" })).toBe("absent toute la journée");
  });
  it("affiche les vrais jours, en français ou en anglais", () => {
    expect(studyConstraintLabel({ type: "UNAVAILABLE_DAY", dayOfWeek: "jeudi", time: "" })).toBe("absent toute la journée le jeudi");
    expect(studyConstraintLabel({ type: "UNAVAILABLE_DAY", dayOfWeek: "sunday", time: "" })).toBe("absent toute la journée le dimanche");
  });
});

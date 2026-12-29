import { describe, expect, it } from "vitest";
import { audienceText, busyText, dayKeyOf, meetingTrace } from "./meetingView";

const plain = (text: string) => text.replace(/\u00a0/g, " ");
describe("textes de l'écran « Réunions »", () => {
  it("dit qui est concerné", () => {
    const base = { sections: ["Primaire"], wholeSchool: false, teacherCount: 8 };
    expect(plain(audienceText({ ...base, audience: "all", wholeSchool: true }))).toBe("Toute l'école (8 enseignants)");
    expect(plain(audienceText({ ...base, audience: "section" }))).toBe("Section Primaire (8 enseignants)");
    expect(plain(audienceText({ ...base, audience: "all", sections: ["Maternelle", "Primaire"] }))).toBe("Sections Maternelle et Primaire (8 enseignants)");
    expect(plain(audienceText({ ...base, audience: "chosen", teacherCount: 1 }))).toBe("1 enseignant choisi");
  });
  it("dit qui a créé, avec la fonction et l'heure de l'école", () => {
    expect(plain(meetingTrace("Créée", { uid: "x", name: "Mukendi Alain", function: "Préfet d'études" }, "2026-12-15T09:30:00Z", "Africa/Kinshasa"))).toBe("Créée par Mukendi Alain, Préfet d'études, le 15/12/2026 à 10 h 30");
    expect(meetingTrace("Modifiée", null, null)).toBe("");
  });
  it("avertit sans bloquer, au singulier et au pluriel", () => {
    expect(plain(busyText(1))).toMatch(/^1 enseignant a cours à cette heure\. Vous pouvez quand même enregistrer/);
    expect(plain(busyText(3))).toMatch(/^3 enseignants ont cours/);
    expect(dayKeyOf("2026-12-17")).toBe("thursday");
  });
});

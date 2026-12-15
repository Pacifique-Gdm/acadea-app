import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alreadyDoneText, dateHourText, hourRangeText, hourText } from "./schoolTime.js";

// Correction de Pacifique (15/12/2026) : une heure ne se coupe jamais sur deux lignes.
describe("heures d'un seul tenant", () => {
  it("toutes les espaces d'une heure sont insécables", () => {
    expect(hourText("07:30")).toBe("07 h 30");
    expect(hourRangeText("07:30", "08:20")).toBe("07 h 30 – 08 h 20");
    expect(hourRangeText("07:30", "08:20")).not.toContain(" ");
  });
  it("date et heure au fuseau de l'école, même avec un fuseau inconnu", () => {
    expect(dateHourText("2026-12-12T13:05:00.000Z", "Africa/Kinshasa")).toBe("le 12/12/2026 à 14 h 05");
    expect(dateHourText("2026-12-12T13:05:00.000Z", "Africa/Lubumbashi")).toBe("le 12/12/2026 à 15 h 05");
    expect(dateHourText("2026-12-12T13:05:00.000Z", "Pas/Un/Fuseau")).toContain("14 h 05");
    expect(dateHourText(undefined)).toBe("");
  });
  it("« Déjà publié par… », même si l'auteur ou la date est inconnu", () => {
    expect(alreadyDoneText("publié", { name: "Jean Mukendi", functionLabel: "Directeur des études", at: "2026-12-12T13:05:00.000Z" })).toBe("Déjà publié par Jean Mukendi, Directeur des études, le 12/12/2026 à 14 h 05.");
    expect(alreadyDoneText("publié")).toBe("Déjà publié par une autre personne.");
  });
});

describe("deux boutons côte à côte", () => {
  it("moitié-moitié, jusqu'à 75 % pour le texte le plus long, jamais sur deux lignes", () => {
    const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    const rule = styles.slice(styles.indexOf(".button-pair > button {"), styles.indexOf("}", styles.indexOf(".button-pair > button {")));
    for (const part of ["flex: 1 1 calc(50% - 0.25rem)", "min-width: max-content", "max-width: 75%", "white-space: nowrap"]) expect(rule).toContain(part);
  });
});

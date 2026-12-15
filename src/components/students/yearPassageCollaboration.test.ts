// Passage d'année 1.74.0, étape 4 : Secrétaire et Administrateur, chaque étape tracée (écrans e2 et e8 de la maquette).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { traceLabel } from "./ArchivedStudentsImportDrawer";

const drawer = readFileSync(new URL("./ArchivedStudentsImportDrawer.tsx", import.meta.url), "utf8");
const menu = readFileSync(new URL("../../modules/menu/MenuModule.tsx", import.meta.url), "utf8");

describe("passage d'année : collaboration Secrétaire et Administrateur", () => {
  it("dit qui, avec quel rôle et quand", () => {
    const at = new Date(2027, 8, 2, 9, 14).toISOString();
    expect(traceLabel({ uid: "s", name: "Marie Kabila", role: "secretary", action: "saved", step: 1, at })).toBe("Marie Kabila, Secrétaire, le 2 septembre 2027 à 9 h 14");
    expect(traceLabel({ uid: "a", name: "Jean Mukendi", role: "school_admin", action: "confirmed", at })).toContain("Jean Mukendi, Administrateur, le 2 septembre 2027");
    expect(traceLabel(undefined)).toBe("");
  });

  it("ouvre l'outil aux deux rôles, propose de reprendre un passage en cours et enregistre chaque étape", () => {
    expect(drawer).toContain('(user.role === "secretary" || user.role === "school_admin")');
    expect(drawer).toContain("Passage d'année en cours par");
    expect(drawer).toContain("Reprendre ce passage");
    expect(drawer).toContain("Passage d'année déjà fait par");
    expect(drawer).toContain('mode: "save", step: nextStep');
    expect(menu).toContain('key: "yearPassage", title: "Passage d\'année"');
  });
});

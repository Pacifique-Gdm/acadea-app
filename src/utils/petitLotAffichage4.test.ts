import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Petit lot d'affichage n° 4 (demande de Pacifique).
describe("petit lot d'affichage n° 4", () => {
  it("Élèves à 320 : la liste grisée des options, sans flèche et centrée, affiche « Aucune option » en entier", () => {
    const css = readFileSync("src/modules/students/elevesTelephone.css", "utf8");
    expect(css).toMatch(/@media screen and \(max-width: 399\.98px\) \{\s*div\[data-page-line="eleves"\]\[data-eleves-trois\] > select\[aria-label="Option"\]:disabled \{ appearance: none;[^}]*font-size: 0\.6875rem;[^}]*text-align: center;/);
    // Le texte du téléphone reste « Aucune option » (décision de Pacifique du 16/12/2026).
    expect(readFileSync("src/modules/students/StudentsModule.tsx", "utf8")).toContain('phone ? "Aucune option" : "Aucune option disponible"');
  });
  it("Accueil sur ordinateur : chiffre juste sous le titre dans toutes les cartes, petite phrase alignée sur lui", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/@media \(min-width: 640px\) \{\s*\.sphere-block--icones \.sphere-value \{ margin-top: 0; \}\s*\.sphere-block--icones \.sphere-detail \{ margin-left: 46px; \}/);
  });
  it("terminal : libellés en français, jamais « Device ID » ni « Terminal ID »", () => {
    const source = readFileSync("src/modules/platform/PlatformModule.tsx", "utf8");
    expect(source).toContain("Identifiant de l'appareil");
    expect(source).toContain("Identifiant du terminal");
    expect(source).not.toMatch(/\b(Device|DEVICE|Terminal|TERMINAL) (ID|Id)\b/);
  });
});

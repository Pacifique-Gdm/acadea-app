import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Petit lot d'affichage n° 4 (demande de Pacifique).
describe("petit lot d'affichage n° 4", () => {
  it("Élèves à 320 : la liste grisée des options affiche « Aucune option » en entier : elle est dans la barre commune (24/12/2026)", () => {
    const eleves = readFileSync("src/modules/students/StudentsModule.tsx", "utf8");
    expect(eleves).toMatch(/<ButtonBar phoneOnly[^>]*data-eleves-filtres[^>]*>(?:(?!<\/ButtonBar>)[^])*aria-label="Option"/);
    // La barre donne à chaque liste la largeur de sa valeur entière.
    expect(readFileSync("src/styles.css", "utf8")).toMatch(/\[data-button-bar\] :is\(select, input\)[^{]*\{[^}]*min-width: max-content !important;[^}]*field-sizing: content;/);
    // Le texte du téléphone reste « Aucune option » (décision de Pacifique du 16/12/2026).
    expect(eleves).toContain('phone ? "Aucune option" : "Aucune option disponible"');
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

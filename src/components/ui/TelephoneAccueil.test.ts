// Accueil sur téléphone et bouton « Consulter les versions » (demande de Pacifique, 15/12/2026).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const css = read("src/styles.css");
const block = (title: string) => { const start = css.indexOf(title); expect(start).toBeGreaterThan(0); return css.slice(start, css.indexOf("\n}\n", start)); };

describe("Accueil sur téléphone", () => {
  it("les listes seules en pleine largeur, puis dates et boutons deux par deux, au téléphone seulement", () => {
    const phone = block("/* Accueil sur téléphone");
    expect(phone).toContain("@media screen and (max-width: 639.98px)");
    expect(phone).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(phone).toMatch(/:is\(button, input, \.dashboard-date-field\) \{ grid-column: auto; height:/);
  });
  it("s'applique aux Accueils de l'école et de la Coordination, « PDF » en dernier", () => {
    for (const path of ["src/modules/dashboard/Dashboard.tsx", "src/modules/coordination/CoordinationDashboard.tsx"]) {
      const source = read(path);
      const bar = source.slice(source.indexOf("data-accueil-filtres"));
      const places = ["Toutes les sections", "Date de début", "Date de fin", "Réinitialiser", "pdf-export-button"].map((mark) => bar.indexOf(mark));
      expect(places.every((place) => place > 0), path).toBe(true);
      expect(places, path).toEqual([...places].sort((a, b) => a - b));
    }
  });
});

describe("Répartition des frais : « Consulter les versions »", () => {
  it("le texte trop long passe à la ligne, centré, dans son bouton", () => {
    expect(read("src/modules/menu/FeeAllocationDrawer.tsx")).toMatch(/data-rangee-versions className=[^\n]*<Action [^\n]*Consulter les versions<\/Action>/);
    expect(css).toMatch(/\[data-rangee-versions\] > div > button \{[^}]*white-space: normal; text-align: center;/);
  });
});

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

describe("Parents / Tuteurs sur téléphone", () => {
  const source = read("src/components/parents/ParentsDirectoryDrawer.tsx");
  it("recherche sur toute la ligne, puis « Créer », « Supprimer », classes et « PDF » dans UNE seule barre commune (25/12/2026)", () => {
    const phone = block("/* Parents / Tuteurs sur téléphone");
    expect(phone).toContain("@media screen and (max-width: 639.98px)");
    expect(phone).toContain("div[data-parents-recherche] input { height: 2.5rem;");
    expect(source).toMatch(/<ButtonBar className="[^"]*" data-drawer-line-group data-parents-boutons>/);
    expect(source.match(/<ButtonBar/g)).toHaveLength(1);
    const bar = source.slice(source.indexOf("<ButtonBar"), source.indexOf("</ButtonBar>"));
    for (const item of ["onCreateParent", "onDeleteParent", "Toutes les classes", "printDirectory"]) expect(bar).toContain(item);
    expect(bar).not.toContain('data-line="search"');
  });
  it("noms courts au téléphone seulement ; le nom complet reste pour l'ordinateur et les lecteurs d'écran", () => {
    expect(source).toContain('{phone ? "Créer" : "Créer un parent"}');
    expect(source).toContain('{phone ? "Supprimer" : "Supprimer un parent"}');
    expect(source).toContain('aria-label="Créer un parent"');
    expect(source).toContain('aria-label="Supprimer un parent"');
    expect(source).toContain('phone ? "Rechercher" : "Nom, téléphone ou enfant…"');
  });
});

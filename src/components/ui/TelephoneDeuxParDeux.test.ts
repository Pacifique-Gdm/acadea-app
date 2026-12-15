// Élèves et Contrôle sur téléphone (demande de Pacifique, 15/12/2026) : éléments deux par deux, moitié-moitié, PDF en dernier.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PHONE_QUERY } from "../../hooks/useSmallPhone";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const bar = (path: string) => {
  const source = read(path);
  const start = source.indexOf("data-page-line");
  return source.slice(start, source.indexOf("</div>\n        </div>", start));
};
const inOrder = (text: string, marks: string[]) => {
  const places = marks.map((mark) => text.indexOf(mark));
  expect(places.every((place) => place >= 0), marks.join(" | ")).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
};

describe("Élèves et Contrôle sur téléphone", () => {
  const css = read("src/styles.css");
  const start = css.indexOf("/* Élèves et Contrôle sur téléphone");
  const phone = css.slice(start, css.indexOf("\n}\n", start));

  it("range les éléments deux par deux, même hauteur, sur une ligne, au téléphone seulement", () => {
    expect(phone).toContain("@media screen and (max-width: 639.98px)");
    expect(phone).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(phone).toMatch(/height: 2\.5rem;[^}]*white-space: nowrap/);
    expect(PHONE_QUERY).toBe("(max-width: 639px)");
  });
  it("« Ajouter un élève » et un « PDF » resté seul prennent toute la largeur", () => {
    expect(phone).toMatch(/\.primary-button:first-child,\n.*\.pdf-export-button:nth-child\(odd\) \{ grid-column: 1 \/ -1; \}/);
  });
  it("garde l'ordre demandé dans Élèves", () => {
    inOrder(bar("src/modules/students/StudentsModule.tsx"), ["Ajouter un élève", 'placeholder="Rechercher"', "studentStatusChoices.map", "Toutes les sections", "Toutes les classes", "Toutes les options", "pdf-export-button"]);
  });
  it("garde l'ordre demandé dans Contrôle, avec un texte d'aide court au téléphone seulement", () => {
    const control = bar("src/modules/control/ControlModule.tsx");
    inOrder(control, ['aria-label="Classe"', "<PaidAmountDropdown", 'placeholder="Filtre"', "Nom ou matricule", "Réinitialiser", "Avertissement", "Historique", "pdf-export-button"]);
    expect(control).toContain('placeholder={phone ? "Nom ou matricule" : "Nom, prénom ou matricule"}');
  });
});

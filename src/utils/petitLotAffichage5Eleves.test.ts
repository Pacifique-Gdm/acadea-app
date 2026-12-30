import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReliefTable } from "../modules/dashboard/AccueilRelief";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

// Petit lot d'affichage n° 5 (demande de Pacifique) : écran « Élèves ». Les largeurs réelles sont vérifiées par les
// captures (e2e/captures-petit-lot-5-eleves.local.spec.ts, 10 tailles) ; ici, ce qui doit rester dans le code.
const students = readFileSync("src/modules/students/StudentsModule.tsx", "utf8").replace(/\r\n/g, "\n");
const css = readFileSync("src/modules/students/elevesTelephone.css", "utf8").replace(/\r\n/g, "\n");
const bar = students.slice(students.indexOf('data-page-line="eleves"'), students.indexOf("</div>\n        </div>", students.indexOf('data-page-line="eleves"')));

describe("écran Élèves : bouton PDF", () => {
  it("icône et mot « PDF » dans la ligne des filtres, ordinateur et téléphone (30/12/2026)", () => {
    const button = bar.slice(bar.indexOf("<PdfButton onClick={() => void printStudentsPdf()}"));
    expect(button).toMatch(/^<PdfButton (?![^\n]*(?:iconOnly|data-pdf-icone))[^\n]*busy=\{isExporting\}/); // icône et mot : PdfButton.test.ts
    // Dernier élément de la ligne des filtres, après la liste des options.
    expect(bar.indexOf('aria-label="Option"')).toBeLessThan(bar.indexOf("printStudentsPdf"));
    expect(bar.trimEnd()).toMatch(/<PdfButton [^\n]*\/>\n\s*<\/ButtonBar>$/);
  });

  it("jamais seul sur sa ligne : une ligne si la barre est assez large, sinon deux rangées de trois", () => {
    expect(students).toContain('<div className="mb-3 w-full min-w-0 max-w-full" data-eleves-barre>');
    expect(css).toContain("div[data-eleves-barre] { container: eleves-barre / inline-size; }");
    expect(css).toContain('div[data-page-line="eleves"][data-eleves-trois] > :is(label, select) { flex: 1 1 calc((100% - 0.75rem) / 3 - 0.1px); min-width: 0; }');
    expect(css).toContain('html.acadea-lateral div[data-page-line="eleves"][data-eleves-trois] > :is(label, select) { flex: 1 1 calc((100% - 0.75rem) / 3 - 0.1px) !important; min-width: 0; }');
    // Icône et mot « PDF » : la largeur suit le mot, et aucune hauteur propre à cet écran : celle des filtres (mesurée à 320, 360 et 1440).
    expect(css.match(/> \.pdf-export-button \{ flex: 0 0 auto( !important)?; width: auto; padding: 0 0\.75rem; \}/g)).toHaveLength(2);
    expect(css).not.toMatch(/\.pdf-export-button \{[^}]*(?:height|2\.5rem)/);
    expect(css.match(/@container eleves-barre \(min-width: 46rem\)/g)).toHaveLength(1);
    // Téléphone tourné : marges plus petites (24/12/2026).
    expect(css).toContain('html.acadea-lateral div[data-page-line="eleves"][data-eleves-trois] > .pdf-export-button { flex: 0 0 auto !important; width: auto; padding: 0 0.5rem; }');
  });
});

describe("écran Élèves : tableau à l'horizontale", () => {
  it("titres et cellules sur une ligne : plus d'espace vide sous les titres", () => {
    expect(students).toContain('<table className="min-w-[980px] w-full text-left text-sm" data-eleves-tableau>');
    expect(css).toContain("html.acadea-lateral table[data-eleves-tableau] :is(th, td) { white-space: nowrap; }");
  });

  it("barre de défilement au-dessus du tableau, accrochée sous l'en-tête : visible et jamais sur la première ligne", () => {
    expect(students).toContain("<ReliefTable simple barreEnHautALHorizontale>");
    expect(renderToStaticMarkup(createElement(ReliefTable, { simple: true, barreEnHautALHorizontale: true, children: createElement("div", { className: "overflow-x-auto" }) }))).toContain('data-barre-au-dessus=""');
    expect(renderToStaticMarkup(createElement(ReliefTable, { simple: true, children: createElement("div", { className: "overflow-x-auto" }) }))).not.toContain("data-barre-au-dessus");
    expect(css).toContain("html.acadea-lateral .barre-tableau[data-barre-au-dessus] > .relief-barre-place { grid-row: 1; position: sticky; z-index: 5; height: auto; margin: 0; padding: 0 0 6px; }");
    const relief = readFileSync("src/modules/dashboard/AccueilRelief.tsx", "utf8");
    expect(relief).toContain("const floating = !enHaut && table.top < bottom - 90");
  });
});

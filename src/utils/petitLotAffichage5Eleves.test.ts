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

  // 30/12/2026, règle permanente de Pacifique : « TOUT reste sur UNE SEULE ligne. Si la place manque, la rangée DÉFILE ».
  it("une seule ligne dès 640 px et téléphone tourné : la rangée défile, jamais de retour à la ligne", () => {
    const bloc = css.slice(css.indexOf("@media screen and (min-width: 640px)"), css.indexOf("@media screen and (max-width: 639.98px)"));
    expect(bloc).toContain('div[data-page-line="eleves"][data-eleves-trois] { display: flex !important; flex-wrap: nowrap !important; align-items: stretch !important; gap: 0.5rem; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }');
    // Les filtres s'élargissent, aucun mot n'est coupé ; « Inscrire un élève » et « PDF » gardent la largeur de leur nom.
    expect(bloc).toContain('> * { flex: 1 0 auto !important; width: auto; min-width: max-content;');
    expect(bloc).toContain('> :is(div[data-inscrire], .pdf-export-button) { flex: 0 0 auto !important; }');
    expect(css).not.toMatch(/data-eleves-trois\][^{]*\{[^}]*(?:flex-wrap: wrap|text-overflow: ellipsis|position: sticky|mask)/);
    expect(css).not.toMatch(/\.pdf-export-button \{[^}]*(?:height|2\.5rem)/);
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

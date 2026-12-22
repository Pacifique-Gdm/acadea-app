// Petit lot d'affichage n° 2 (22/12/2026) : affichage seulement, aucun calcul ni montant ne change.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { feeRateLabelTone } from "./feeRateLabelTone";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const nbsp = "\\u00a0";

describe("petit lot d'affichage n° 2", () => {
  it("1. compte rendu de l'import : guillemets collés à leurs mots, « : » jamais seul en début de ligne", () => {
    const source = read("src/components/students/ImportStudentsDrawer.tsx");
    expect(source).toContain(`Les élèves «${nbsp}à placer${nbsp}» attendent leur classe dans «${nbsp}Élèves à${nbsp}placer${nbsp}»${nbsp}: ils ne doivent`);
    expect(source).toContain(`"À placer${nbsp}: pas encore de classe"`);
    expect(source).toContain("{frenchNbsp(row.message)}");
    expect(source).toContain("à${nbsp}${at.getHours()}${nbsp}h${nbsp}${String(at.getMinutes())".replaceAll("${nbsp}", nbsp));
    expect(source).not.toContain("Les élèves « à placer » attendent");
    const helper = source.slice(source.indexOf("function frenchNbsp"), source.indexOf("function ReportView"));
    const frenchNbsp = new Function(`${helper.replace(/\(text: string\)/, "(text)")}; return frenchNbsp;`)() as (text: string) => string;
    expect(frenchNbsp("Classe inconnue : « 1ère Sciences » n'existe pas ?")).toBe("Classe inconnue\u00a0: «\u00a01ère Sciences\u00a0» n'existe pas\u00a0?");
  });

  it("2. Coordination > Contrôle : « Options » sur téléphone, « Toutes les options » ailleurs", () => {
    const source = read("src/modules/coordination/CoordinationControl.tsx");
    expect(source).toContain("const phone = useCompactControls();");
    expect(source).toContain('<option value="">{phone ? "Options" : "Toutes les options"}</option>{page.options.map');
  });

  it("3. Parent : « Cotes de mes enfants », jamais « Côtes » (écran, fenêtre, courriel)", () => {
    for (const path of ["src/modules/parent/ParentPortal.tsx", "src/modules/parent/ParentPublishedGradesDrawer.tsx", "api/_lib/gradePublication.js"]) {
      const source = read(path);
      expect(source, path).toContain("Cotes de mes enfants");
      expect(source, path).not.toMatch(/Côtes/);
    }
  });

  it("5. tablette : « PDF » seul sur sa ligne prend toute la largeur ; fenêtres sous la bande orange du site d'essai", () => {
    const css = read("src/styles.css");
    expect(css).toContain(".sm\\:grid-cols-2 > .pdf-export-button:nth-child(odd of :not(.sm\\:hidden)) { grid-column: 1 / -1; }");
    expect(css).toContain("body:has([data-environment-banner]) [data-drawer-overlay] { top: 2.25rem; }");
    expect(css).toContain("@media screen and (min-width: 640px) { body:has([data-environment-banner]) [data-drawer-overlay] { top: 2.5rem; } }");
    const dashboard = read("src/modules/dashboard/Dashboard.tsx");
    expect(dashboard).toContain("sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto]");
  });

  it("7. Accueil : « Nombre de classes » attend la liste des classes de cette école et de cette année", () => {
    const dashboard = read("src/modules/dashboard/Dashboard.tsx");
    expect(dashboard).toContain("const classesReady = !schoolClassesAreLive() || classesSnapshot.scope === classesScope;");
    expect(dashboard).toContain("(items) => setClassesSnapshot({ scope: `${school.id}::${year.id}`, items })");
    expect(dashboard).toContain("const classesCard = classesReady ? { value: openClasses.total, detail: emptyClassesLabel(openClasses.empty) || undefined } : { value: undefined, detail: undefined };");
    expect(dashboard).toContain('{ label: "Nombre de classes", ...classesCard,');
  });

  it("8. étiquette d'un type de frais : même couleur que sa barre, à chaque palier", () => {
    const dashboard = read("src/modules/dashboard/Dashboard.tsx");
    const bar = dashboard.slice(dashboard.indexOf("function progressBarTone"), dashboard.indexOf("function exportDashboardPdf"));
    const family = (tone: string) => tone.match(/bg-(emerald|orange|red)-/)?.[1];
    const barTone = (rate: number) => bar.split("\n").find((line) => {
      const limit = line.match(/rate >= (\d+)/);
      return limit ? rate >= Number(limit[1]) : line.includes("return");
    }) ?? "";
    for (const rate of [0, 40, 49, 50, 60, 79, 80, 90, 99, 100, 120]) expect(family(feeRateLabelTone(rate)), `${rate} %`).toBe(family(barTone(rate)));
  });
});

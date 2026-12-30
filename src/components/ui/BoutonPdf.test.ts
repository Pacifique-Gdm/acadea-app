// Bouton « PDF » (demande de Pacifique, 15/12/2026) : même nom sur tous les écrans, toujours à droite, même hauteur que ses voisins.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const screens = (readdirSync("src", { recursive: true }) as string[]).map((name) => `src/${name.replace(/\\/g, "/")}`).filter((name) => name.endsWith(".tsx"));
const css = read("src/styles.css");

describe("bouton « PDF »", () => {
  it("aucun écran n'affiche plus « Exporter PDF » ou « Export PDF » sur un bouton", () => {
    expect(screens.length).toBeGreaterThan(50);
    for (const path of screens) expect(read(path), path).not.toMatch(/(\/>\s*|"|>)Export(er)? PDF("\}|\s*<\/button>)/);
  });
  it("reste à droite de sa ligne : tiroirs, barres des pages et tablettes", () => {
    expect(css).toContain("[data-drawer-panel] [data-drawer-line] .pdf-export-button { order: 1; margin-left: auto; }");
    expect(css).toContain("div[data-page-line] > .pdf-export-button { margin-left: auto; }");
    expect(css).toContain(".sm\\:grid-cols-2 > .pdf-export-button { grid-column-start: 2; }");
    for (const path of ["src/modules/control/ControlModule.tsx", "src/modules/students/StudentsModule.tsx"]) {
      const source = read(path);
      const bar = source.slice(source.indexOf("data-page-line"));
      // 18/12/2026 : chargement officiel dans le bouton. Petit lot n° 5 (Pacifique) : Élèves, icône seule (« PDF » lu seulement).
      // 24/12/2026 : dans Contrôle et Élèves, les boutons sont dans la barre commune (ButtonBar) ; « PDF » en reste le dernier.
      const end = path.endsWith("StudentsModule.tsx") ? /<PdfButton [^\n]*iconOnly[^\n]*busy=\{isExporting\}[^\n]*\/>\n\s*<\/ButtonBar>$/ : /<PdfButton (?![^\n]*iconOnly)[^\n]*busy=\{pdfExporting\} \/>\n\s*<\/ButtonBar>$/;
      expect(bar.slice(0, bar.indexOf("</div>\n        </div>")).trimEnd(), path).toMatch(end);
    }
  });
  it("a la même bordure (invisible) que les champs et les boutons voisins, donc la même hauteur", () => {
    expect(css).toMatch(/\.pdf-export-button \{\n\s*@apply [^;]*\bborder border-transparent\b/);
  });
  it("les deux-points ne commencent jamais une ligne dans la proposition provisoire", () => {
    expect(read("src/components/offline/OfflineDraftForms.tsx")).toContain("Proposition provisoire uniquement&nbsp;: ");
  });
});

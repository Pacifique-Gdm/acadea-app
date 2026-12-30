import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mediaKind } from "../../postcss.affichageLateral.js";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

// Petit lot de Pacifique (18/12/2026) : à l'horizontale, la barre du haut tient sur UNE ligne ; un matricule ne se coupe jamais.
const src = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const css = read("styles/barreUneLigne.css").replace(/\/\*[\s\S]*?\*\//g, "");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith(".tsx") && !name.includes(".test.") ? [path] : [];
  });
}

describe("Barre du haut sur une ligne à l'horizontale (18/12/2026)", () => {
  it("à l'horizontale et sur tablette 1024-1279 : une seule ligne ; « PDF » écrit au téléphone tourné (24/12/2026) et sur tablette (29/12/2026)", () => {
    const lateral = css.slice(0, css.indexOf("@media"));
    const tablet = css.slice(css.indexOf("@media"));
    for (const block of [lateral, tablet]) {
      expect(block).toMatch(/:is\(div\[data-page-line\], div\[data-barre-haut\]\) \{ display: flex !important; flex-wrap: nowrap !important;/);
      expect(block).toMatch(/\[data-compact-hide\] \{ display: none; \}/);
      expect(block).toMatch(/> select \{[^}]*text-overflow: ellipsis;/);
    }
    expect(tablet).toContain("> .pdf-export-button { flex: 0 0 auto !important; width: auto; gap: 0.25rem; margin: 0; padding: 0 0.5rem; }");
    expect(css).not.toMatch(/pdf-export-button[^}]*font-size: 0/);
    expect(lateral).toContain("> .pdf-export-button { flex: 0 0 auto !important; width: auto; margin: 0; }");
    expect(lateral).not.toContain("font-size: 0;");
    expect(tablet.startsWith("@media screen and (min-width: 1024px) and (max-width: 1279.98px) {")).toBe(true);
  });

  it("téléphone en vertical et ordinateur inchangés : aucune règle hors de l'horizontale ou de la tablette", () => {
    const lateral = css.slice(0, css.indexOf("@media"));
    for (const selector of lateral.split("}").map((block) => block.split("{")[0].trim()).filter(Boolean)) {
      expect(selector.startsWith("html.acadea-lateral "), selector).toBe(true);
    }
    expect(css.match(/@media/g)).toHaveLength(1);
    // Le module d'affichage horizontal ne touche pas ce bloc (ni recopié, ni réservé au vertical).
    expect(mediaKind("screen and (min-width: 1024px) and (max-width: 1279.98px)")).toBeNull();
    const main = read("main.tsx");
    expect(main.indexOf('import "./styles/barreUneLigne.css";')).toBeGreaterThan(main.indexOf('import "./styles/lateral.css";'));
  });

  it("boutons compacts aussi sur tablette 1024-1279, et toutes les barres du même modèle sont marquées", () => {
    const hook = read("hooks/useSmallPhone.ts");
    expect(hook).toContain('export const TABLET_LANDSCAPE_QUERY = "(min-width: 1024px) and (max-width: 1279.98px)";');
    expect(hook).toMatch(/export function useCompactControls\(\) \{[\s\S]*?useScreenMatches\(TABLET_LANDSCAPE_QUERY\);[\s\S]*?if \(tablet\) return true;/);
    expect(read("modules/students/StudentsModule.tsx")).toContain('aria-label="Inscrire un élève"');
    // 20/12/2026 (demande de Pacifique) : « Ajouter un élève » coupé en « Inscrire un élève » | « Importer les élèves ».
    expect(read("modules/students/StudentsModule.tsx")).toContain('<Plus className="h-4 w-4 shrink-0" /> Inscrire un élève');
    expect(read("modules/students/StudentsModule.tsx")).toContain('data-page-line="eleves"');
    expect(read("modules/control/ControlModule.tsx")).toContain("data-page-line");
    expect(read("modules/coordination/CoordinationControl.tsx")).toContain("<div data-barre-haut ");
    expect(read("modules/coordination/CoordinationStudents.tsx")).toContain("<div data-barre-haut ");
  });
});

describe("Un matricule ne se coupe jamais (18/12/2026)", () => {
  it("le composant Matricule garde le matricule sur une ligne", () => {
    expect(read("components/ui/Matricule.tsx")).toContain('<span className="whitespace-nowrap" data-matricule>{value}</span>');
  });
  it("aucun matricule affiché tel quel dans un écran : toujours par <Matricule />", () => {
    const raw = /(?<![$=])\{\w+(?:\.\w+)*\.matricule\}/;
    const offenders = tsxFiles(src).filter((file) => raw.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});

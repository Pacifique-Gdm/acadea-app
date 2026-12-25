import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? files(path) : /\.tsx$/.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
});

// Décision de Pacifique du 25/12/2026 : un bouton qui crée un PDF s'appelle « PDF », pour tous les rôles, au téléphone et sur ordinateur.
// Seul l'Aperçu PDF (utils/pdf.ts) garde « Imprimer » : là, le bouton lance vraiment l'impression.
describe("« PDF » à la place de « Imprimer »", () => {
  it("aucun écran n'écrit plus « Imprimer »", () => {
    expect(files("src").filter((path) => /\bImprimer\b/.test(readFileSync(path, "utf8")))).toEqual([]);
  });
  it("le mot est visible sur tous les écrans, aux cinq endroits", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css.indexOf(".pdf-word-tous { display: inline; }")).toBeGreaterThan(css.indexOf(".pdf-word { display: none; }"));
    const places = { "src/components/parents/ParentsDirectoryDrawer.tsx": 1, "src/modules/menu/PersonnelDrawerContent.tsx": 2, "src/modules/coordination/CoordinationMenu.tsx": 1, "src/modules/secretary/SecretaryMedicalTools.tsx": 1, "src/components/students/StudentAdministrativeTools.tsx": 1 };
    for (const [path, count] of Object.entries(places)) expect(readFileSync(path, "utf8").split('<span className="pdf-word pdf-word-tous">PDF</span>').length - 1, path).toBe(count);
  });
});

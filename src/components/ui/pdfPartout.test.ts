import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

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
    const places = { "src/components/parents/ParentsDirectoryDrawer.tsx": 1, "src/modules/menu/PersonnelDrawerContent.tsx": 2, "src/modules/coordination/CoordinationMenu.tsx": 3, "src/modules/secretary/SecretaryMedicalTools.tsx": 2, "src/components/students/StudentAdministrativeTools.tsx": 1 };
    for (const [path, count] of Object.entries(places)) expect(readFileSync(path, "utf8").match(/<PdfButton\b(?![^>]*iconOnly)/g)?.length, path).toBe(count);
  });
});

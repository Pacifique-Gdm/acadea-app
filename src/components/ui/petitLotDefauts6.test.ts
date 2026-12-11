// Petit lot d'affichage du 11/12/2026 : libellé du Super admin en français, dates des rapports en français,
// en-tête sur téléphone sans chevauchement pendant le fondu.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").split("\r\n").join("\n");

describe("petit lot du 11/12/2026", () => {
  it("1. Super admin : plus de « dashboard SaaS anonymisé », texte en français simple", () => {
    const platform = read("modules/platform/PlatformModule.tsx");
    expect(platform).not.toContain("SaaS anonymisé");
    expect(platform).toContain('{ primary: "Plateforme Acadéa", secondary: "tableau de bord de la plateforme, sans données des écoles" }');
  });

  it("3. rapports du secrétariat : date écrite en français dans le PDF, la liste PDF et le tableau", () => {
    const reports = read("modules/secretary/SecretaryReportsModule.tsx");
    expect(reports).toContain('{ label: "DATE", value: frenchLongDate(report.documentDate) }');
    expect(reports).toContain("<td>{frenchLongDate(report.documentDate)}</td>");
    expect(reports).not.toContain("<td>{report.documentDate}</td>");
    expect(read("modules/secretary/secretaryListPdf.ts")).toContain('{ header: "DATE", render: (item) => frenchLongDate(item.documentDate) }');
  });

  it("4. en-tête sur téléphone : l'ancienne information s'efface avant que la nouvelle apparaisse", () => {
    const styles = read("styles.css");
    expect(styles).toContain("@media (max-width: 639px) {\n  .header-rotation-item { transition: opacity 0.5s ease-in-out; }\n  .header-rotation-item[data-header-info-current=\"true\"] { transition-delay: 0.5s; }\n}");
    // « moins d'animations » : toujours aucun fondu.
    expect(styles).toContain("@media (prefers-reduced-motion: reduce) { .header-rotation-item { transition: none; } }");
  });
});

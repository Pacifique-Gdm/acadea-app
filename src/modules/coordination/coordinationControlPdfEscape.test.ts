import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pdfTable } from "../../utils/pdf";

const control = readFileSync("src/modules/coordination/CoordinationControl.tsx", "utf8");

// 17/12/2026 : pdfTable protège déjà chaque cellule ; une seconde protection affichait « &amp; » au lieu de « & ».
describe("PDF du Contrôle de la Coordination : « & » affiché tel quel", () => {
  it("pdfTable protège une seule fois", () => {
    const html = pdfTable([{ header: "École", render: (row: { name: string }) => row.name }], [{ name: "Complexe A & B <Lycée>" }], "Aucune.");
    expect(html).toContain("Complexe A &amp; B &lt;Lycée&gt;");
    expect(html).not.toContain("&amp;amp;");
  });
  it("les colonnes du Contrôle et de l'historique ne protègent plus une seconde fois", () => {
    expect(control).not.toContain("escapePdfHtml");
    expect(control).toContain('{ header: "Élève", render: (row) => `${row.student.nom} ${row.student.prenom}` }');
    expect(control).toContain('{ header: "École", render: (row) => schoolName(row.student.schoolId) }');
    expect(control).toContain('{ header: "Libellé", render: (row) => row.label }');
  });
});

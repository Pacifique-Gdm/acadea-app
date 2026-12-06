import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// Esthétique, point 1 : en-tête compact sur une ligne ; le reste dans la fiche « École ».
// + demandes de la mère : trait du total sur toute la ligne, accents de la fiche élève (Contrôle).
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const header = read("./Header.tsx");
const row = header.slice(header.indexOf("const compactRow = ("), header.indexOf("// Fiche « École »"));
const card = header.slice(header.indexOf("const schoolCard = schoolCardOpen && ("), header.indexOf("  return (\n    <>"));

describe("Esthétique 1 — en-tête compact", () => {
  it("une seule ligne : logo, nom de l'école, « rôle · année », puis flèche ronde et cloche à droite", () => {
    expect(row).toContain('data-testid="compact-header"');
    expect(row).toContain('className="flex min-w-0 items-center gap-2 sm:gap-3"');
    expect(row.indexOf("{logoContent}")).toBeLessThan(row.indexOf("<HeaderRotation"));
    expect(row.indexOf("<HeaderRotation")).toBeLessThan(row.indexOf("{headerTools()}"));
    expect(row.indexOf("{roleLabel} · {year.name}")).toBeLessThan(row.indexOf("{headerTools()}"));
    expect(row).toContain("<HeaderRotation items={[");
    const tools = header.slice(header.indexOf("const headerTools = () => ("), header.indexOf("const compactRow"));
    expect(tools.indexOf('aria-label="Actualiser"')).toBeLessThan(tools.indexOf('aria-label="Boîte à Messagerie"'));
    expect(tools).not.toContain("Année scolaire :");
  });

  it("devise, adresse, téléphones et e-mail ne sont plus dans la ligne : ils sont dans la fiche « École »", () => {
    for (const field of ["schoolMotto", "school.address", "school.phone", "school.email"]) {
      if (field === "school.email") expect(row).not.toContain(field); else expect(row).toContain(field);
      expect(card).toContain(field);
    }
    expect(header).toContain("Bonjour, ");
  });

  it("toucher le logo ouvre la fiche ; elle se ferme par la croix, Échap ou en touchant ailleurs", () => {
    expect(row).toContain("onClick={() => setSchoolCardOpen((open) => !open)}");
    expect(row).toContain('aria-label="Fiche de l\'école"');
    expect(row).toContain("aria-expanded={schoolCardOpen}");
    expect(card).toContain('role="dialog"');
    expect(card).toContain('aria-label="Fermer la fiche de l\'école"');
    expect(header).toContain('if (event.key === "Escape") setSchoolCardOpen(false);');
    expect(header).toContain('document.addEventListener("pointerdown", closeOutside);');
  });

  it("téléphone et ordinateur : même ligne ; fiche pleine largeur sur téléphone, à gauche (sous le logo) sur ordinateur", () => {
    expect(card).toContain("absolute left-2 right-2 top-full");
    expect(card).toContain("sm:left-6 sm:right-auto sm:w-96 lg:left-8");
    expect(header).toContain('data-testid="header-ad-mode"');
    const ad = header.slice(header.indexOf('data-testid="header-ad-mode"'), header.indexOf("<HeaderAdBanner"));
    expect(ad).toContain("{compactRow}");
  });

  it("trait du total sur toute la ligne (intitulé compris)", () => {
    const css = read("../../styles.css");
    expect(() => postcss.parse(css)).not.toThrow();
    expect(css).toContain("tr[data-money-total] > td { border-top: 2px solid #94a3b8; font-weight: 700; }");
  });

  it("fiche élève du Contrôle : accents remis (écran) ; le PDF les avait déjà", () => {
    const control = read("../../modules/control/ControlModule.tsx");
    for (const text of ["Paiements de l'élève", "Liste chronologique limitée à cet élève.", "Montant payé", "Aucun paiement enregistré pour cet élève."]) expect(control).toContain(text);
    for (const text of ["Paiements de l'eleve", "limitee a cet eleve", ">Montant paye<", "Aucun paiement enregistre pour cet eleve"]) expect(control).not.toContain(text);
    expect(control).toContain('{ header: "Montant payé", render: (row) => formatMoney(row.payment.amount), align: "right" }');
  });
});

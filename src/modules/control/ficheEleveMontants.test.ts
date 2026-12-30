import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatCurrencyMoney, formatSchoolMoney } from "../../utils/currency";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

// Lot « Fiches d'élève » (23/12/2026, demande de Pacifique) : seul l'affichage change ; AUCUN montant ne change.
// Les textes attendus ci-dessous ont été relevés avec la fonction de format de main (1.96.4), avant ce lot.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const control = read("./ControlModule.tsx");
const detail = read("../../components/students/StudentDetailPage.tsx");
const styles = read("../../styles.css");

describe("Fiche de l'élève dans Contrôle : mêmes montants au centime, avant et après", () => {
  const AVANT: [number, "CDF" | "USD", string][] = [
    [1336.25, "CDF", "1\u202f336,25\u00a0FC"], [685.75, "CDF", "685,75\u00a0FC"], [650.5, "CDF", "650,50\u00a0FC"],
    [1234567.89, "CDF", "1\u202f234\u202f567,89\u00a0FC"], [0, "CDF", "0,00\u00a0FC"],
    [1336.25, "USD", "1\u202f336,25\u00a0$"], [685.75, "USD", "685,75\u00a0$"], [650.5, "USD", "650,50\u00a0$"],
    [1234567.89, "USD", "1\u202f234\u202f567,89\u00a0$"], [0, "USD", "0,00\u00a0$"],
  ];

  it.each(AVANT)("%s %s s'affiche toujours « %s » (milliers séparés, deux décimales)", (value, currency, expected) => {
    expect(formatCurrencyMoney(value, currency)).toBe(expected);
    expect(formatSchoolMoney(value, { currency } as never)).toBe(expected);
  });

  it("la bande garde les trois mêmes totaux, dans le même ordre, passés à la même fonction de format", () => {
    const band = control.slice(control.indexOf("data-totaux-fiche>"), control.indexOf("selectedHistoryFeeTotals.overpaid > 0 && <Notice"));
    expect(band).toContain('["Total attendu", selectedHistoryFeeTotals.expected],\n            ["Total payé", selectedHistoryFeeTotals.paid],\n            ["Total restant", selectedHistoryFeeTotals.remaining],');
    expect(band).toContain("{formatMoney(amount)}</p>");
    expect(control).toContain("function formatMoney(value: number) {\n    return formatSchoolMoney(value, school);\n  }");
  });

  it("bande nette : fond plein, chiffres extra-gras, aucune transparence, en clair et en sombre", () => {
    expect(control).toContain('grid min-w-0 grid-cols-3 divide-x divide-slate-200 rounded border border-slate-200 bg-white shadow-sm" data-totaux-fiche');
    expect(control).toContain("font-extrabold leading-tight tabular-nums");
    const rules = styles.slice(styles.indexOf("[data-totaux-fiche]:not(.acadea-pdf *)"));
    expect(rules).toContain("html.dark [data-totaux-fiche] [data-totaux-montant]:not(.acadea-pdf *) { color: #ffffff; }");
    expect(rules.slice(0, rules.indexOf("\n\n") > 0 ? rules.indexOf("\n\n") : undefined)).not.toMatch(/rgba|opacity|transparent/);
  });

  it("PDF en icône seule, carré de la taille exacte de la croix, nom lu « PDF » (29/12/2026)", () => {
    const actions = control.slice(control.indexOf("data-fiche-actions>"), control.indexOf("<ErrorNotice error={historyPdfError} />"));
    expect(actions).toContain("inline-flex h-8 w-8 shrink-0 items-center justify-center");
    expect(actions).toContain('className="pdf-export-button h-8 w-8 shrink-0 gap-0 p-0"');
    expect(actions).toMatch(/<PdfButton [^\n]*iconOnly data-pdf-icone busy=\{historyPdfLoading\}/);
    expect(actions).not.toContain('{historyPdfLoading ? "…" : "PDF"}');
  });
});

describe("Fiche de l'élève dans Élèves : carte du haut", () => {
  const card = detail.slice(detail.indexOf("data-fiche-eleve-carte>"), detail.indexOf("</article>}"));
  it("carte compacte (30/12/2026) : photo à gauche, informations à droite, classe une seule fois", () => {
    expect(card).toContain("<FicheTete");
    expect(card).not.toContain("flex-col");
    expect(card.match(/formatStudentClassName\(/g)).toHaveLength(1);
    const order = ["<StudentPhoto", "student.nom, student.postnom, student.prenom", "data-fiche-eleve-classe", "<Matricule", 'year.status !== "active" && <p data-fiche-eleve-annee>{year.name}</p>', 'statut={archived ? "Archivé" : "Actif"}'].map((text) => card.indexOf(text));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Le numéro pour le terminal reste affiché, dans « Informations générales ».
    expect(detail.slice(detail.indexOf('title="Informations générales"'))).toContain("Numéro pour le terminal : ");
    // Photo à gauche des informations ; texte qui va à la ligne, jamais coupé (haut commun des fiches).
    const tete = readFileSync("src/components/ui/FicheTete.tsx", "utf8");
    expect(tete.indexOf("data-fiche-photo")).toBeLessThan(tete.indexOf("data-fiche-infos"));
    expect(tete).toContain("break-words");
  });
});

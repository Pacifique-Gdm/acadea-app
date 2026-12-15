// Passage d'année 1.74.0, étape 5 : résumé par classe (écran e6 de la maquette validée).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnnualClassSummary, classSummarySentence } from "./ArchivedStudentsImportDrawer";
import type { AnnualClassSummaryRow } from "../../services/provisioning";

const row = (change: Partial<AnnualClassSummaryRow>): AnnualClassSummaryRow => ({ label: "", className: "", promoted: 0, repeated: 0, left: 0, pending: 0, kept: 0, targets: [], opened: false, withoutOption: false, ...change });

describe("passage d'année : résumé par classe", () => {
  it("écrit une phrase par classe, comme la maquette", () => {
    expect(classSummarySentence(row({ label: "3ème Humanité Sciences - A", promoted: 42, repeated: 3, targets: ["4ème Humanité Sciences"] })))
      .toBe("3ème Humanité Sciences - A : 42 passent → 4ème Humanité Sciences (sous-classe à confirmer dans « Élèves à placer »), 3 redoublent");
    expect(classSummarySentence(row({ label: "2ème Humanité Commerciale - A", promoted: 31, targets: ["3ème Humanité Commerciale"], opened: true })))
      .toContain("(classe suivante ouverte), 0 redouble");
    expect(classSummarySentence(row({ label: "8ème CTEB - A", promoted: 33, targets: ["1ère Humanité"], withoutOption: true })))
      .toBe("8ème CTEB - A : 33 passent en 1ère Humanité, à placer dans une option, 0 redouble");
    expect(classSummarySentence(row({ label: "4ème Humanité", pending: 48 }))).toBe("4ème Humanité : 48 en attente de l'Examen d'État");
    expect(classSummarySentence(row({ label: "6ème Primaire", promoted: 1, left: 2, targets: ["7ème CTEB"] }))).toContain("1 passe → 7ème CTEB");
  });

  it("additionne les totaux de toutes les classes", () => {
    const html = renderToStaticMarkup(createElement(AnnualClassSummary, { rows: [row({ label: "A", promoted: 530, repeated: 18 }), row({ label: "B", left: 16, pending: 48 })] }));
    for (const text of ["<strong>530</strong><br/>passent", "<strong>18</strong><br/>redoublent", "<strong>16</strong><br/>quittent l&#x27;école", "<strong>48</strong><br/>en attente"]) expect(html).toContain(text);
  });
});

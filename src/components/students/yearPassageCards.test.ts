// Passage d'année 1.75.0 : cartes du haut. Chaque élève disponible est dans une seule carte,
// donc la somme des cartes est toujours égale à « Élèves disponibles ».
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { passageCards, summarize, AnnualSummary } from "./ArchivedStudentsImportDrawer";
import type { ArchivedStudentsImportStatus } from "../../services/provisioning";

const student = (id: string, className: string, terminal = false) => ({ id, name: id, matricule: id, className, nextClassName: terminal ? null : "Suivante", terminal });
const status = {
  sourceCount: 8, uniqueCount: 7, skippedCount: 1, importedCount: 0, existingCount: 0, remaining: 0, complete: false,
  promotedCount: 3, repeatedCount: 0,
  roster: [student("REDOUB", "3ème Humanité"), student("PASSE", "3ème Humanité"), student("CTEB8", "8ème CTEB"), student("FINALA", "4ème Humanité", true), student("FINALB", "4ème Humanité", true), student("SIX", "6ème Primaire")],
  groups: [{ key: "6P", kind: "missing-cycle", sourceClassName: "6ème Primaire", targetClassName: "7ème CTEB", section: "Secondaire", defaultDecision: "leave", canOpen: true, decisionRequired: false, students: [{ id: "SIX", name: "SIX", matricule: "SIX", className: "6ème Primaire" }] }],
} as unknown as ArchivedStudentsImportStatus;
const sum = (cards: ReturnType<typeof passageCards>) => cards.promoted + cards.repeated + cards.pending + cards.departures + cards.undecided + cards.skipped;

describe("passage d'année : cartes du haut", () => {
  it("la somme des cartes est égale aux élèves disponibles, redoublant compris", () => {
    const cards = passageCards(status, {}, new Set(["FINALA", "FINALB"]), new Set(["REDOUB"]));
    expect(cards).toEqual({ promoted: 2, repeated: 1, pending: 2, departures: 1, undecided: 0, skipped: 2 });
    expect(sum(cards)).toBe(status.sourceCount);
  });
  it("un 4ème Humanité coché redoublant quitte « en attente » pour « redoublants » ; la somme ne change pas", () => {
    const cards = passageCards(status, {}, new Set(["FINALB"]), new Set(["FINALA"]));
    expect(cards.repeated).toBe(1);
    expect(cards.pending).toBe(1);
    expect(sum(cards)).toBe(status.sourceCount);
  });
  it("classe à ouvrir : promus ; sans décision : « décision à prendre »", () => {
    const missing = { ...status, groups: [{ ...status.groups![0], kind: "missing-class", defaultDecision: undefined }] } as ArchivedStudentsImportStatus;
    expect(passageCards(missing, {}, new Set(), new Set()).undecided).toBe(1);
    expect(passageCards(missing, { "6P": "open" }, new Set(), new Set()).promoted).toBe(4);
    expect(sum(passageCards(missing, {}, new Set(), new Set()))).toBe(8);
  });
  it("le résumé avant confirmation dit « sa classe » pour un seul redoublant", () => {
    const html = renderToStaticMarkup(createElement(AnnualSummary, { review: summarize(status, {}, new Set(), new Set(["REDOUB"])) }));
    expect(html).toContain("redoublant reste dans sa classe, son option et sa sous-classe");
    const many = renderToStaticMarkup(createElement(AnnualSummary, { review: summarize(status, {}, new Set(), new Set(["REDOUB", "PASSE"])) }));
    expect(many).toContain("redoublants restent dans leur classe, leur option et leur sous-classe");
  });
});

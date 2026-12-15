// Passage d'année 1.75.0 : cartes du haut, liste des élèves et Résumé donnent le MÊME nombre.
// Classe suivante absente sans choix : le serveur ne fait passer personne (décision obligatoire),
// donc la liste ne dit jamais « Passe en » tant que la suite n'est pas choisie.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnnualRepeaters, AnnualSummary, passageCards, summarize } from "./ArchivedStudentsImportDrawer";
import type { ArchivedStudentsImportStatus } from "../../services/provisioning";

const pupil = (id: string, className: string, nextClassName: string | null, terminal = false) => ({ id, name: id, matricule: id, className, nextClassName, terminal });
const status = {
  sourceCount: 5, uniqueCount: 5, skippedCount: 0, importedCount: 0, existingCount: 0, remaining: 0, complete: false, promotedCount: 0, repeatedCount: 0,
  roster: [pupil("HUMA1", "1ère Humanité", "2ème Humanité"), pupil("HUMA2", "1ère Humanité", "2ème Humanité"), pupil("PASSE", "3ème Humanité", "4ème Humanité"),
    pupil("FINALD", "4ème Humanité", null, true), { ...pupil("FINALC", "4ème Humanité", null, true), terminalDecision: "completed" }],
  groups: [{ key: "H1", kind: "missing-class", sourceClassName: "1ère Humanité", targetClassName: "2ème Humanité", canOpen: true, decisionRequired: true,
    students: [{ id: "HUMA1", name: "HUMA1", matricule: "HUMA1", className: "1ère Humanité" }, { id: "HUMA2", name: "HUMA2", matricule: "HUMA2", className: "1ère Humanité" }] }],
} as unknown as ArchivedStudentsImportStatus;
const retained = new Set(["FINALD"]), repeaters = new Set<string>();
const list = (decisions: Record<string, "open" | "leave">) => renderToStaticMarkup(createElement(AnnualRepeaters, { status, repeaters, locked: false, onToggle: () => undefined, decisions, retained }));
const count = (html: string, text: string) => html.replace(/&#x27;/g, "'").split(text).length - 1;

describe("passage d'année : cartes, liste et Résumé disent la même chose", () => {
  it("sans choix : 2 à confirmer partout, jamais « Passe en » pour ces 2 élèves", () => {
    const cards = passageCards(status, {}, retained, repeaters), html = list({}), review = summarize(status, {}, retained, repeaters);
    expect(cards).toMatchObject({ promoted: 1, undecided: 2, pending: 1, departures: 1 });
    expect(count(html, "Passe en ")).toBe(cards.promoted);
    expect(count(html, "À confirmer : 2ème Humanité n'est pas organisée")).toBe(cards.undecided);
    expect(review.promoted).toBe(cards.promoted);
    expect(review.missing.flatMap((group) => group.students)).toHaveLength(cards.undecided);
  });
  it("« Ouvrir la classe suivante » : 3 promus partout", () => {
    const cards = passageCards(status, { H1: "open" }, retained, repeaters), html = list({ H1: "open" }), review = summarize(status, { H1: "open" }, retained, repeaters);
    expect(cards).toMatchObject({ promoted: 3, undecided: 0 });
    expect(count(html, "Passe en ")).toBe(3);
    expect(count(html, "(classe suivante ouverte)")).toBe(2);
    expect(review.promoted).toBe(3);
    expect(renderToStaticMarkup(createElement(AnnualSummary, { review }))).toContain("<strong>3</strong> élèves montent");
  });
  it("« Les élèves quittent l'école » : 2 départs de plus partout, jamais « Passe en » pour eux", () => {
    const cards = passageCards(status, { H1: "leave" }, retained, repeaters), html = list({ H1: "leave" }), review = summarize(status, { H1: "leave" }, retained, repeaters);
    expect(cards).toMatchObject({ promoted: 1, departures: 3, undecided: 0 });
    expect(count(html, "Passe en ")).toBe(1);
    expect(count(html, "Quitte l'école")).toBe(2);
    expect(review.departures).toHaveLength(cards.departures);
  });
});

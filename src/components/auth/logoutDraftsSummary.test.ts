import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LogoutDraftsDialog } from "./LogoutDraftsDialog";
import { DRAFT_MONEY_WARNING, draftLines, type UnsentDraft } from "./logoutDraftsSummary";

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const pay = (amount: unknown, currency: unknown = "CDF", status: UnsentDraft["status"] = "LOCAL_PENDING"): UnsentDraft => ({ kind: "payment_proposal", status, payload: { amount, currency } });
const enrol: UnsentDraft = { kind: "student_enrollment", status: "LOCAL_PENDING", payload: {} };
const html = (drafts: UnsentDraft[], onShowDrafts?: () => void) => plain(renderToStaticMarkup(createElement(LogoutDraftsDialog, { count: drafts.length, drafts, onStay() {}, onLogout() {}, onShowDrafts })));

describe("nature des brouillons avant la déconnexion", () => {
  it("une ligne par type, avec le total en argent au centime", () => {
    expect(draftLines([enrol, pay(45000), pay(25000)]).map(plain)).toEqual(["2 paiements (70 000,00 FC)", "1 inscription d'élève"]);
    expect(draftLines([pay(0.1), pay(0.2)]).map(plain)).toEqual(["2 paiements (0,30 FC)"]);
  });
  it("ne mélange jamais deux monnaies et signale un montant illisible", () => {
    expect(draftLines([pay(10), pay(5, "USD")]).map(plain)).toEqual(["2 paiements (10,00 FC + 5,00 $)"]);
    expect(draftLines([pay(10), { kind: "payment_proposal", status: "LOCAL_PENDING" }]).map(plain)).toEqual(["2 paiements (10,00 FC + 1 montant illisible)"]);
  });
  it("alerte rouge seulement s'il y a de l'argent", () => {
    const warning = DRAFT_MONEY_WARNING.replace(/'/g, "&#x27;");
    expect(html([pay(10)])).toContain(warning);
    expect(html([enrol])).not.toContain(warning);
  });
  it("un paiement refusé est dit, et son envoi n'est pas promis", () => {
    const text = html([pay(10), pay(20, "CDF", "REJECTED")]);
    expect(text).toContain("2 paiements (30,00 FC), dont 1 refusé");
    expect(text).not.toContain("seront envoyés à votre prochaine connexion");
  });
  it("texte sans justification propre (règle commune du 25/12/2026), boutons 50/50, « Voir les brouillons » seulement si la liste peut s'ouvrir", () => {
    expect(html([enrol], () => {})).toContain("Voir les brouillons");
    expect(html([enrol])).not.toContain("Voir les brouillons");
    expect(html([enrol])).not.toContain("text-justify");
    expect(html([enrol])).toContain("grid-cols-2");
  });
});

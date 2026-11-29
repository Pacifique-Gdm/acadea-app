// « Modèle : montant fixe et brouillon » (29/11/2026) — formulaire avec montants fixes, brouillon automatique et écran.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { amountToMinor, formToTemplateInput, templateCurrencyNotes, templateFormProblems, templateToForm, type AllocationTemplate, type TemplateForm } from "./coordinationAllocationTemplate";
import { createDraftSaver } from "./coordinationAllocationTemplateDraft";

const template: AllocationTemplate = {
  coordinationId: "c", name: "Modèle", version: 2, publishedAt: "2026-11-28T10:00:00.000Z",
  rubrics: [{ id: "personnel01", name: "Personnel", subRubrics: [{ id: "ouvrier00001", name: "Ouvrier", mode: "fixed", fixedUsdMinor: 200, fixedCdfMinor: 560000 }] }, { id: "fonction001", name: "Fonctionnement", subRubrics: [] }],
  feeTypes: [{ id: "minerval01", label: "Minerval", allocations: [{ rubricId: "personnel01", basisPoints: 5000 }, { rubricId: "fonction001", mode: "fixed", fixedUsdMinor: 1000 }] }],
  defaultAllocations: [{ rubricId: "personnel01", basisPoints: 4000 }],
};

describe("formulaire avec montants fixes", () => {
  it("lit les montants saisis (espaces et virgule), refuse zéro et le texte", () => {
    expect(amountToMinor("28 000")).toBe(2800000);
    expect(amountToMinor("2,50")).toBe(250);
    expect(amountToMinor(" ")).toBeUndefined();
    expect(amountToMinor("0")).toBeNaN();
    expect(amountToMinor("dix")).toBeNaN();
  });
  it("modèle publié → formulaire → envoi : mêmes valeurs", () => {
    const { name, rubrics, feeTypes, defaultAllocations } = template;
    expect(formToTemplateInput(templateToForm(template))).toEqual({ name, rubrics, feeTypes, defaultAllocations });
  });
  it("monnaie manquante : bloquante seulement si une école l'utilise, avec une ligne courte sinon", () => {
    const form = templateToForm(template);
    expect(templateFormProblems(form, ["USD"])).toEqual([]);
    expect(templateCurrencyNotes(form, ["USD"])).toEqual(["Montant en FC manquant : publication possible, aucune école de la coordination n'utilise cette monnaie."]);
    expect(templateFormProblems(form, ["USD", "CDF"])).toEqual(["Saisissez le montant en FC pour « Fonctionnement » dans « Minerval » : une école utilise cette monnaie."]);
    expect(templateCurrencyNotes(form, ["USD", "CDF"])).toEqual([]);
  });
  it("un montant fixe sans aucune saisie bloque la publication", () => {
    const form = templateToForm(template);
    form.feeTypes[0].fixed = { fonction001: { usd: "", cdf: "" } };
    expect(templateFormProblems(form)).toEqual(["Saisissez un montant pour « Fonctionnement » dans « Minerval »."]);
  });
});

describe("enregistrement automatique du brouillon", () => {
  const form = (name: string) => ({ name, rubrics: [], feeTypes: [], defaultPercents: {} }) as TemplateForm;
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("attend la fin de la saisie, envoie la dernière, et suit le numéro de révision", async () => {
    const save = vi.fn(async (_form: TemplateForm, revision: number) => ({ revision: revision + 1, updatedAt: "t" }));
    const saver = createDraftSaver(save, 2000);
    saver.reset(4);
    saver.schedule(form("a")); await vi.advanceTimersByTimeAsync(1000);
    saver.schedule(form("ab")); await vi.advanceTimersByTimeAsync(2000);
    expect(save.mock.calls).toEqual([[form("ab"), 4]]);
    saver.schedule(form("abc")); await saver.flush();
    expect(save.mock.calls[1]).toEqual([form("abc"), 5]);
    expect(saver.revision()).toBe(6);
  });
  it("abandon : la saisie en attente n'est plus envoyée ; échec : elle est gardée", async () => {
    const save = vi.fn(async (): Promise<{ revision: number; updatedAt: string }> => { throw new Error("hors ligne"); });
    const saver = createDraftSaver(save, 2000);
    const errors: unknown[] = [];
    saver.listen(() => {}, (cause) => errors.push(cause));
    saver.schedule(form("a")); await saver.flush(); await saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(errors).toHaveLength(2);
    await saver.cancel(); await vi.advanceTimersByTimeAsync(5000); await saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe("écran « Modèles de répartition »", () => {
  const editor = readFileSync("src/modules/coordination/AllocationTemplateEditor.tsx", "utf8");
  it("choix du mode, deux monnaies, « ↳ Reste » sous les sous-rubriques et « Non affecté » par type de frais", () => {
    for (const text of ["<option value=\"percent\">Pourcentage</option><option value=\"fixed\">Montant fixe par élève</option>", "Montant en USD", "Montant en FC", "↳ Reste (", "Non affecté : "]) expect(editor).toContain(text);
    expect(editor).not.toContain("Non affecté ({rubric.name");
  });
  it("brouillon : abandon à gauche de « Publier » sur la même ligne avec confirmation, deux boutons sur une ligne, aucun « Actualiser »", () => {
    expect(editor).toMatch(/\{\.\.\.\(draftAt \? twoButtons : [^\n]*data-template-actions>\s*\{draftAt && <button[^\n]*>Abandonner le brouillon<\/button>\}\s*<button[^\n]*Publier la version/);
    expect(editor).toContain('role="alertdialog"');
    expect(editor).toContain('gridTemplateColumns: "repeat(2, minmax(max-content, 1fr))"');
    expect(editor).not.toContain("Actualiser");
  });
});

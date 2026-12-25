// « Modèles de répartition » : 4 corrections (29/11/2026) — sauts d'écran, abandon du brouillon, phrase de publication, rubrique sans nom.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { templateFormProblems, type TemplateForm } from "./coordinationAllocationTemplate";

const editor = readFileSync("src/modules/coordination/AllocationTemplateEditor.tsx", "utf8").replace(/\r\n/g, "\n");
const menu = readFileSync("src/modules/coordination/CoordinationMenu.tsx", "utf8").replace(/\r\n/g, "\n");
const NAME_FIRST = "Donnez d'abord un nom à la rubrique.";

const unnamed = (): TemplateForm => ({
  name: "Modèle", rubrics: [{ id: "rubrique001", name: " ", subRubrics: [] }],
  feeTypes: [{ id: "minerval01", label: "Minerval", percents: {}, fixed: { rubrique001: { usd: "", cdf: "" } } }], defaultPercents: {},
});

describe("message jaune : rubrique sans nom", () => {
  it("une seule ligne « Donnez d'abord un nom à la rubrique. », jamais « rubrique » entre guillemets", () => {
    expect(templateFormProblems(unnamed())).toEqual([NAME_FIRST]);
  });
  it("aussi pour un montant invalide, une monnaie manquante et les sous-rubriques", () => {
    const form = unnamed();
    form.defaultFixed = { rubrique001: { usd: "x", cdf: "" } };
    form.feeTypes[0].fixed = { rubrique001: { usd: "5", cdf: "" } };
    form.rubrics[0].subRubrics = [{ id: "soussans0001", name: "", percent: "" }, { id: "soussans0002", name: "Ouvrier", percent: "", mode: "fixed", usd: "", cdf: "" }];
    const problems = templateFormProblems(form, ["USD", "CDF"]);
    expect(problems).toEqual([NAME_FIRST]);
    expect(problems.join(" ")).not.toContain("« rubrique »");
  });
  it("rubrique nommée : le message habituel reste", () => {
    const form = unnamed();
    form.rubrics[0].name = "Personnel";
    expect(templateFormProblems(form)).toEqual(["Saisissez un montant pour « Personnel » dans « Minerval »."]);
  });
  it("rubrique sans nom et sans autre problème : « Chaque rubrique doit avoir un nom. »", () => {
    expect(templateFormProblems({ ...unnamed(), feeTypes: [] })).toEqual(["Chaque rubrique doit avoir un nom."]);
  });
});

describe("boutons du bas", () => {
  it("phrase exacte à taper juste au-dessus ; « Publier » grisé tant qu'elle n'est pas exacte", () => {
    expect(editor).toContain('export const PUBLISH_CONFIRMATION = "PUBLIER CE MODÈLE DE RÉPARTITION";');
    expect(editor).toContain('const confirmed = confirmationMatches(phrase, PUBLISH_CONFIRMATION);');
    expect(editor).toContain("disabled={busy || problems.length > 0 || !confirmed}");
    expect(editor).toContain("if (busy || problems.length || !confirmed) return;");
    expect(editor.indexOf("Pour publier, tapez exactement")).toBeLessThan(editor.indexOf("data-template-actions"));
  });
  it("« Abandonner le brouillon » à gauche de « Publier », seulement si un brouillon existe, avec confirmation", () => {
    const row = editor.slice(editor.indexOf("data-template-actions"));
    expect(row.indexOf("Abandonner le brouillon")).toBeGreaterThan(0);
    expect(row.indexOf("Abandonner le brouillon")).toBeLessThan(row.indexOf("Publier la version"));
    expect(row).toContain("{draftAt && <button");
    expect(editor).toContain('<ButtonBar {...(draftAt ? twoButtons : { className: "grid min-w-0" })} data-template-actions>');
    expect(editor).toContain('role="alertdialog" aria-label="Abandonner le brouillon"');
  });
  it("en haut : une ligne courte « Brouillon enregistré le … », place réservée pour ne rien faire descendre", () => {
    expect(editor).toContain('<p role="status" className="min-h-4 text-xs font-semibold text-amber-800">{draftAt && <span data-template-draft>Brouillon enregistré le {formatActivityDateTime(draftAt)}.</span>}</p>');
  });
});

describe("le formulaire ne saute plus", () => {
  it("le Menu ne lit aucune donnée d'école pour « Modèles de répartition » et n'affiche pas « Chargement… » au-dessus", () => {
    expect(menu).toContain('if (drawer === "templates") return undefined;');
    expect(menu.indexOf('if (drawer === "templates") return undefined;')).toBeLessThan(menu.indexOf("loadCoordinationReadModel(coordination.id"));
    expect(menu).toContain('{drawer !== "templates" && <><ErrorNotice error={errorLoad}');
  });
});

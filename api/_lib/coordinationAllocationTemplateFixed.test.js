// « Modèle : montant fixe et brouillon » (29/11/2026) — montants fixes par monnaie et brouillon du Coordinateur, côté serveur.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coordinationCurrencies, publishAllocationTemplate, readAllocationEditorState, saveAllocationDraft, validateAllocationTemplate } from "./coordinationAllocationTemplate.js";

const caller = { uid: "coord-1", role: "coordination_admin", coordinationId: "coord-a", profile: { name: "Coordinateur fictif" } };
const fixed = (usd, cdf) => ({ mode: "fixed", ...(usd ? { fixedUsdMinor: usd } : {}), ...(cdf ? { fixedCdfMinor: cdf } : {}) });
const template = (amount = fixed(1000, 2800000)) => ({
  name: "Modèle",
  rubrics: [{ id: "personnel01", name: "Personnel", subRubrics: [{ id: "ouvrier00001", name: "Ouvrier", ...fixed(200, 560000) }, { id: "enseignant1", name: "Enseignant", basisPoints: 6000 }] },
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] }],
  feeTypes: [{ id: "minerval01", label: "Minerval", allocations: [{ rubricId: "personnel01", basisPoints: 5000 }, { rubricId: "fonction001", ...amount }] }],
  defaultAllocations: [],
});

function fakeDb(initial = {}) {
  const records = new Map(Object.entries(initial));
  const snapshot = (path) => ({ exists: records.has(path), data: () => structuredClone(records.get(path)) });
  const doc = (path) => ({ path, get: async () => snapshot(path) });
  let auto = 0;
  return {
    records,
    doc,
    collection: (name) => ({ doc: () => doc(`${name}/auto-${++auto}`), where: (field, _, value) => ({ get: async () => ({
      docs: [...records].filter(([path, data]) => path.startsWith(`${name}/`) && data[field] === value).map(([, data]) => ({ data: () => data })) }) }) }),
    runTransaction: async (run) => {
      const writes = [];
      const result = await run({ get: (ref) => ref.get(), set: (ref, data) => writes.push([ref.path, data]), create: (ref, data) => writes.push([ref.path, data]) });
      writes.forEach(([path, data]) => records.set(path, structuredClone(data)));
      return result;
    },
  };
}
/** Coordination avec une école en USD, et si demandé une école en FC (monnaie de son année en cours). */
const schools = (cdf = false) => ({
  "coordinationSchools/coord-a__s1": { coordinationId: "coord-a", schoolId: "s1", active: true },
  "schools/s1": { status: "active", currency: "USD" },
  ...(cdf ? { "coordinationSchools/coord-a__s2": { coordinationId: "coord-a", schoolId: "s2", active: true }, "schools/s2": { status: "active", currency: "USD", activeSchoolYearId: "y2" }, "schoolYears/y2": { currency: "CDF" } } : {}),
});
const publish = (db, input, expectedVersion = 0) => publishAllocationTemplate({ db, caller, input: { ...input, expectedVersion } });
const form = (name = "Modèle en cours") => ({ name, rubrics: [{ id: "personnel01", name: "", subRubrics: [{ id: "ouvrier00001", name: "Ouvrier", percent: "", mode: "fixed", usd: "2", cdf: "" }] }],
  feeTypes: [{ id: "minerval01", label: "", percents: {}, fixed: { personnel01: { usd: "10", cdf: "" } } }], defaultPercents: { personnel01: "x" } });

describe("montants fixes du modèle", () => {
  it("accepte des montants fixes par monnaie (rubrique et sous-rubrique) avec les pourcentages", () => {
    expect(validateAllocationTemplate(template())).toEqual(template());
    expect(validateAllocationTemplate(template(fixed(1000))).feeTypes[0].allocations[1]).toEqual({ rubricId: "fonction001", mode: "fixed", fixedUsdMinor: 1000 });
  });
  it("refuse un montant fixe sans aucune monnaie, nul, ou mêlé à un pourcentage", () => {
    expect(() => validateAllocationTemplate(template({ mode: "fixed" }))).toThrow("au moins un montant");
    expect(() => validateAllocationTemplate(template({ mode: "fixed", fixedUsdMinor: 0 }))).toThrow("montant fixe invalide");
    expect(() => validateAllocationTemplate(template({ mode: "fixed", fixedUsdMinor: 100, basisPoints: 100 }))).toThrow("au moins un montant");
  });
  it("ne lit que les monnaies des écoles (année en cours, sinon école)", async () => {
    expect(await coordinationCurrencies(fakeDb(schools()), "coord-a")).toEqual(["USD"]);
    expect(await coordinationCurrencies(fakeDb(schools(true)), "coord-a")).toEqual(["USD", "CDF"]);
    expect(await coordinationCurrencies(fakeDb(), "coord-a")).toEqual([]);
  });
  it("monnaie manquante : publication refusée si une école l'utilise, permise sinon", async () => {
    const usdOnly = { ...template(fixed(1000)), rubrics: [template().rubrics[1], { id: "personnel01", name: "Personnel", subRubrics: [] }] };
    const blocked = fakeDb(schools(true));
    await expect(publish(blocked, usdOnly)).rejects.toThrow("Montant en FC manquant : au moins une école");
    expect(blocked.records.has("coordinationAllocationTemplates/coord-a")).toBe(false);
    expect((await publish(fakeDb(schools()), usdOnly)).template.version).toBe(1);
  });
});

describe("brouillon du Coordinateur", () => {
  it("garde le travail incomplet, refuse un autre onglet en retard, et s'abandonne", async () => {
    const db = fakeDb(schools());
    expect(await saveAllocationDraft({ db, caller, input: { form: form(), revision: 0 }, now: "2026-11-29T14:32:00.000Z" })).toEqual({ revision: 1, updatedAt: "2026-11-29T14:32:00.000Z" });
    expect(await readAllocationEditorState({ db, caller })).toEqual({ draft: { form: form(), updatedAt: "2026-11-29T14:32:00.000Z" }, draftRevision: 1, currencies: ["USD"] });
    await expect(saveAllocationDraft({ db, caller, input: { form: form("autre"), revision: 0 } })).rejects.toMatchObject({ statusCode: 409 });
    await saveAllocationDraft({ db, caller, input: { revision: 1 }, discard: true });
    expect(await readAllocationEditorState({ db, caller })).toMatchObject({ draft: null, draftRevision: 2 });
    // Le brouillon ne touche jamais au modèle publié, lu par les écoles.
    expect(db.records.has("coordinationAllocationTemplates/coord-a")).toBe(false);
  });
  it("refuse un brouillon mal formé et écarte les champs inconnus", async () => {
    const db = fakeDb();
    await expect(saveAllocationDraft({ db, caller, input: { form: { name: 3 }, revision: 0 } })).rejects.toThrow("Brouillon invalide");
    await expect(saveAllocationDraft({ db, caller, input: { form: form("x".repeat(81)), revision: 0 } })).rejects.toThrow("Brouillon invalide");
    await saveAllocationDraft({ db, caller, input: { form: { ...form(), secret: "non" }, revision: 0 } });
    expect(db.records.get("coordinationAllocationTemplates/coord-a/drafts/current").form).not.toHaveProperty("secret");
  });
  it("la publication vide le brouillon", async () => {
    const db = fakeDb(schools());
    await saveAllocationDraft({ db, caller, input: { form: form(), revision: 0 } });
    expect(await publish(db, template())).toMatchObject({ draftRevision: 2, template: { version: 1 } });
    expect(await readAllocationEditorState({ db, caller })).toMatchObject({ draft: null, draftRevision: 2 });
  });
  it("Coordinateur seulement, avec une limite de fréquence, et aucune règle de sécurité nouvelle", () => {
    const source = readFileSync(new URL("../manage-coordination.js", import.meta.url), "utf8");
    const block = source.slice(source.indexOf('if (action === "allocation-template-read"'), source.indexOf('if (action === "update-settings")'));
    expect(block).toContain('action === "allocation-template-draft-save" || action === "allocation-template-draft-discard"');
    expect(block.indexOf("requireActiveCoordinator")).toBeLessThan(block.indexOf("saveAllocationDraft"));
    expect(block.indexOf('action: "coordination.allocation_template_draft"')).toBeLessThan(block.indexOf("saveAllocationDraft({"));
    expect(readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8")).not.toContain("coordinationAllocationTemplates");
  });
});

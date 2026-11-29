// Lot 8 — « Utiliser le modèle » (côté école) : décisions de l'utilisateur et maquette validée.
import { describe, expect, it } from "vitest";
import { fixture } from "./feeAllocationPhase2.test.js";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationModel } from "./feeAllocationModel.js";
import { manageFeeAllocationRubrics } from "./feeAllocationRubrics.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { SUB_RUBRICS_PHRASE } from "./feeAllocationSubRubrics.js";
import { buildModelPlan, modelDifferences, type ModelChoices } from "./feeAllocationModelPlan.js";
import type { SchoolAllocationModel } from "../../src/services/feeAllocationModel";
import type { FeeAllocationConfig, FeeAllocationRubric } from "../../src/types/feeAllocation";

type Db = ReturnType<typeof fixture>;
const admin = { uid: "a", role: "school_admin", schoolId: "s" };
const fonctionnement = "1".repeat(32), primes = "2".repeat(32), bibliotheque = "3".repeat(32);
const template = (version = 3, batiment = 1000, subs = [{ id: "craies000001", name: "Craies et papier", basisPoints: 3000 }]) => {
  const allocations = [{ rubricId: "modfonct0001", basisPoints: 5000 }, { rubricId: "modprimes001", basisPoints: 2500 }, { rubricId: "modbatiment1", basisPoints: batiment }];
  return { coordinationId: "co", name: "Modèle Est", version,
    rubrics: [{ id: "modfonct0001", name: "Fonctionnement", subRubrics: subs }, { id: "modprimes001", name: "Primes enseignants", subRubrics: [] }, { id: "modbatiment1", name: "Bâtiment", subRubrics: [] }],
    feeTypes: [{ id: "typeminerval", label: "Minerval", allocations }], defaultAllocations: allocations };
};
const draft = (library = 1000) => [{ id: fonctionnement, name: "Fonctionnement", mode: "percent", basisPoints: 5000 },
  { id: primes, name: "Primes enseignants", mode: "percent", basisPoints: 2000 }, { id: bibliotheque, name: "Bibliothèque", mode: "percent", basisPoints: library }];

/** École rattachée, avec des rubriques déjà existantes et un brouillon sur le Minerval de 1ère (l'autre classe n'a rien). */
async function school({ library = 1000, model = template() } = {}) {
  const db = fixture();
  db.records.set("coordinations/co", { status: "active", name: "Coordination de Kinshasa-Est" });
  db.records.set("coordinationAllocationTemplates/co", model);
  for (const [rubricId, name] of [[fonctionnement, "Fonctionnement"], [primes, "Primes enseignants"], [bibliotheque, "Bibliothèque"]])
    db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "s", schoolYearId: "y", name, hidden: false });
  db.records.set("feeAllocationRubricCatalogs/s__y", { schoolId: "s", schoolYearId: "y" });
  const { feeAllocationConfigId } = await import("./feeAllocationPhase1.js");
  const configId = feeAllocationConfigId("s", "y", "f1");
  db.records.set(`feeAllocationConfigs/${configId}`, { id: configId, schoolId: "s", schoolYearId: "y", feeTypeId: "f1", className: "1ère", classOptionKey: "1ère::option::A", currency: "USD", draftRevision: 1,
    draft: { rubrics: draft(library), feeAmountMinor: 10000 } });
  return { db, configId };
}
const call = (db: Db, body: Record<string, unknown>, caller: Record<string, string> = admin) => manageFeeAllocationModel({ db, caller, body });
const read = async (db: Db) => await call(db, { action: "get-model" }) as unknown as SchoolAllocationModel;
let sequence = 0;
async function apply(db: Db, choices: ModelChoices = {}, extra: Record<string, unknown> = {}) {
  const view = await read(db);
  return call(db, { action: "apply-model", requestId: `model-request-${++sequence}`, version: view.template.version, schoolYearId: view.schoolYearId, choices,
    revisions: Object.fromEntries(view.fees.map((fee) => [fee.id, fee.draftRevision])), ...extra }) as Promise<unknown>;
}
const planOf = (view: SchoolAllocationModel, choices: ModelChoices = {}) => buildModelPlan({ template: view.template, previous: view.copy?.snapshot ?? null, catalog: view.catalog, fees: view.fees, choices });
const config = (db: Db, feeId: string) => [...db.records.entries()].find(([path, value]) => path.startsWith("feeAllocationConfigs/") && (value as FeeAllocationConfig).feeTypeId === feeId)?.[1] as FeeAllocationConfig & { draft: NonNullable<FeeAllocationConfig["draft"]> };
const shares = (db: Db, feeId: string) => Object.fromEntries(config(db, feeId).draft.rubrics.map((r) => [r.name, r.basisPoints]));
const rubricNames = (db: Db) => [...db.records.entries()].filter(([path]) => path.startsWith("feeAllocationRubrics/")).map(([, value]) => (value as { name: string }).name).sort();

describe("Lot 8 : qui voit le modèle", () => {
  it("école rattachée avec un modèle publié : visible ; sans modèle, sans rattachement ou retirée : rien", async () => {
    const { db } = await school();
    expect(await read(db)).toMatchObject({ available: true, coordinationName: "Coordination de Kinshasa-Est", copy: null });
    db.records.delete("coordinationAllocationTemplates/co");
    expect(await read(db)).toEqual({ operational: false, available: false });
    db.records.set("coordinationAllocationTemplates/co", template());
    db.records.get("coordinationSchools/co__s").active = false;
    expect(await read(db)).toEqual({ operational: false, available: false });
    db.records.get("coordinationSchools/co__s").active = true;
    delete db.records.get("schools/s").activeCoordinationId;
    expect(await read(db)).toEqual({ operational: false, available: false });
  });
  it("tout autre rôle est refusé (lecture comme écriture)", async () => {
    const { db } = await school();
    const others = [{ uid: "c", role: "cashier", schoolId: "s" }, { uid: "co", role: "coordination_admin", coordinationId: "co" }, { uid: "sub", role: "sub_coordination_admin", coordinationId: "co" }, { uid: "t", role: "teacher", schoolId: "s" }];
    for (const caller of others) for (const action of ["get-model", "apply-model", "keep-model-version"])
      await expect(call(db, { action }, caller as Record<string, string>)).rejects.toMatchObject({ status: 403 });
  });
});

describe("Lot 8 : copie en brouillon", () => {
  it("rubriques existantes gardées sans doublon, « Garder le mien » par défaut, Reste à 10 % comme la maquette", async () => {
    const { db } = await school();
    db.records.delete("feeTypes/f2");
    const plan = planOf(await read(db));
    expect(plan.errors).toEqual([]);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0].rows.map((r) => [r.name, r.status, r.basisPoints])).toEqual([["Fonctionnement", "present", 5000], ["Primes enseignants", "choose", 2000], ["Bâtiment", "new", 1000], ["Bibliothèque", "kept", 1000]]);
    expect(plan.groups[0]).toMatchObject({ restModelBasisPoints: 1500, restSchoolBasisPoints: 1000, totalBasisPoints: 10000 });
    expect(plan.rubricDiffs).toMatchObject([{ label: "Primes enseignants", take: false }]);
    const result = await apply(db);
    expect(result).toMatchObject({ version: 3, draftCount: 1, createdRubrics: ["Bâtiment"], subRubricsUpdated: 0, pendingSubRubrics: true });
    expect(rubricNames(db)).toEqual(["Bibliothèque", "Bâtiment", "Fonctionnement", "Primes enseignants"]);
    expect(shares(db, "f1")).toEqual({ Fonctionnement: 5000, "Primes enseignants": 2000, "Bâtiment": 1000, "Bibliothèque": 1000 });
    expect(config(db, "f1").draftRevision).toBe(2);
    // Rien d'autre qu'un brouillon : ni version, ni mouvement, ni solde ; sous-rubriques pas avant l'activation.
    expect([...db.records.keys()].filter((p) => /^(payments|feeAllocationVersions|feeAllocationMovements|feeAllocationBalances)\//.test(p))).toEqual([]);
    expect((db.records.get(`feeAllocationRubrics/${fonctionnement}`) as { subRubrics?: unknown }).subRubrics).toBeUndefined();
    expect((await read(db)).copy).toMatchObject({ version: 3, pendingSubRubrics: true });
  });
  it("« Prendre celui du modèle » et la case d'une rubrique « gardée » sont appliqués ; un frais sans brouillon reçoit le modèle", async () => {
    const { db } = await school();
    const view = await read(db);
    const editKey = planOf(view).groups.flatMap((g) => g.rows).find((r) => r.editKey)!.editKey!;
    await apply(db, { takeModel: { "r:primes enseignants": true }, kept: { [editKey]: "5" } });
    expect(shares(db, "f1")).toEqual({ Fonctionnement: 5000, "Primes enseignants": 2500, "Bâtiment": 1000, "Bibliothèque": 500 });
    expect(shares(db, "f2")).toEqual({ Fonctionnement: 5000, "Primes enseignants": 2500, "Bâtiment": 1000 });
  });
  it("total au-dessus de 100 % : message précis, et le serveur refuse sans rien écrire", async () => {
    const { db } = await school({ library: 2000 });
    const choices = { takeModel: { "r:primes enseignants": true } };
    expect(planOf(await read(db), choices).errors).toEqual(["Total : 105 %, soit 5 % de trop. Mettez 15 % ou moins dans la case de Bibliothèque, ou choisissez « Garder le mien » pour Primes enseignants."]);
    const before = structuredClone([...db.records]);
    await expect(apply(db, choices)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("105 %") });
    expect([...db.records]).toEqual(before);
  });
  it("brouillon changé entre-temps ou autre version publiée : refus", async () => {
    const { db } = await school();
    const view = await read(db);
    const body = { action: "apply-model", requestId: "model-request-stale", version: 3, schoolYearId: "y", choices: {}, revisions: { f1: 0, f2: 0 } };
    await expect(call(db, body)).rejects.toMatchObject({ status: 409 });
    db.records.set("coordinationAllocationTemplates/co", template(4));
    await expect(call(db, { ...body, requestId: "model-request-other", revisions: Object.fromEntries(view.fees.map((f) => [f.id, f.draftRevision])) })).rejects.toMatchObject({ status: 409 });
  });
  it("les cas sociaux réglés dans le brouillon sont gardés", async () => {
    const { db, configId } = await school();
    (db.records.get(`feeAllocationConfigs/${configId}`) as { draft: { socialRubrics: unknown } }).draft.socialRubrics = [{ id: fonctionnement, mode: "percent", basisPoints: 4000 }, { id: primes, mode: "percent", basisPoints: 2000 }, { id: bibliotheque, mode: "percent", basisPoints: 1000 }];
    await apply(db);
    expect(config(db, "f1").draft.socialRubrics!.find((r: FeeAllocationRubric | { id: string; basisPoints?: number }) => r.id === fonctionnement)!.basisPoints).toBe(4000);
    expect(config(db, "f1").draft.socialRubrics).toHaveLength(4);
  });
});

describe("Lot 8 : nouvelle version", () => {
  it("différences lisibles, « Garder ma version » ne change rien d'autre", async () => {
    const { db } = await school();
    await apply(db);
    const next = template(4, 1200, [{ id: "craies000001", name: "Craies et papier", basisPoints: 3000 }, { id: "eau000000001", name: "Eau et électricité", basisPoints: 2000 }]);
    db.records.set("coordinationAllocationTemplates/co", next);
    const view = await read(db);
    expect(view.copy).toMatchObject({ version: 3, dismissedVersion: 0 });
    const lines = modelDifferences(view.copy!.snapshot!, view.template);
    expect(lines).toContain("Bâtiment : 10 % → 12 %");
    expect(lines).toContain("Non affecté : 15 % → 13 %");
    expect(lines).toContain("Nouvelle sous-rubrique : ↳ Eau et électricité (20 % de Fonctionnement)");
    const drafts = structuredClone(config(db, "f1"));
    await call(db, { action: "keep-model-version", requestId: "model-keep-version-1", version: 4, schoolYearId: "y" });
    expect(config(db, "f1")).toEqual(drafts);
    expect((await read(db)).copy).toMatchObject({ version: 3, dismissedVersion: 4, pendingSubRubrics: false });
  });
  it("« Appliquer à ma copie » : ce qui n'avait pas été changé suit le modèle, le choix de l'école reste", async () => {
    const { db } = await school();
    await apply(db);
    db.records.set("coordinationAllocationTemplates/co", template(4, 1200));
    const plan = planOf(await read(db));
    const rows = plan.groups.find((g) => g.fees.some((f) => f.id === "f1"))!.rows;
    expect(rows.find((r) => r.key === "bâtiment")).toMatchObject({ status: "taken", basisPoints: 1200 });
    expect(rows.find((r) => r.key === "primes enseignants")).toMatchObject({ status: "choose", basisPoints: 2000 });
    await apply(db);
    expect(shares(db, "f1")).toEqual({ Fonctionnement: 5000, "Primes enseignants": 2000, "Bâtiment": 1200, "Bibliothèque": 1000 });
    expect((await read(db)).copy).toMatchObject({ version: 4 });
  });
});

describe("Lot 8 : école dont la répartition est activée", () => {
  it("frais en service inchangés, aucun ancien mouvement réécrit ; sous-rubriques avec la phrase, pour les paiements suivants seulement", async () => {
    const db = completeAllocationFixture();
    const caller = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
    const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32);
    const lifecycle = (action: string, extra = {}) => manageFeeAllocationLifecycle({ db, caller, now: at, body: { action, requestId: `model-active-${++sequence}-request`, ...extra } });
    await lifecycle("publish-configuration", { versionId: "version" });
    await reconcileFixture(db, caller, at);
    const opening = await lifecycle("prepare-opening", { cashCountMinor: 0, lines: [{ rubricId, amountMinor: 0 }], confirmation: "RAPPROCHER LA CAISSE" });
    await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
    await lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
    const name = (db.records.get("feeAllocationVersions/version") as { rubrics: FeeAllocationRubric[] }).rubrics[0].name;
    db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
    db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name, hidden: false });
    db.records.get("schools/school").activeCoordinationId = "co";
    db.records.set("coordinations/co", { status: "active", name: "Est" });
    db.records.set("coordinationSchools/co__school", { schoolId: "school", active: true });
    db.records.set("coordinationAllocationTemplates/co", { coordinationId: "co", name: "M", version: 1, feeTypes: [], defaultAllocations: [{ rubricId: "modfonct0001", basisPoints: 9000 }],
      rubrics: [{ id: "modfonct0001", name, subRubrics: [{ id: "craies000001", name: "Craies", basisPoints: 3000 }] }] });
    const pay = (amount: number, key: string) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z",
      body: { action: "create-payment", schoolYearId: "year", studentId: "student", feeTypeId: "fee", amount, clientRequestId: key } });
    await pay(10, "model-before-000001");
    const kept = () => structuredClone([...db.records].filter(([path]) => /^(payments|feeAllocationMovements|feeAllocationVersions|feeAllocationConfigs)\//.test(path)));
    const before = kept();
    const view = await call(db as unknown as Db, { action: "get-model" }, caller);
    expect(view).toMatchObject({ active: true, lockedCount: 1, fees: [] });
    const body = { action: "apply-model", requestId: "model-active-apply-01", version: 1, schoolYearId: "year", choices: {}, revisions: {} };
    await expect(call(db as unknown as Db, body, caller)).rejects.toMatchObject({ status: 400, message: expect.stringContaining(SUB_RUBRICS_PHRASE) });
    expect(await call(db as unknown as Db, { ...body, confirmation: SUB_RUBRICS_PHRASE }, caller)).toMatchObject({ draftCount: 0, subRubricsUpdated: 1, pendingSubRubrics: false });
    expect(kept()).toEqual(before);
    const listed = await manageFeeAllocationRubrics({ db, caller, now: at, body: { action: "list-rubrics" } }) as unknown as { rubrics: Array<{ id: string; subRubrics: Array<{ id: string; name: string; mode: string; basisPoints: number }> }> };
    const [sub] = listed.rubrics.find((r) => r.id === rubricId)!.subRubrics;
    expect(sub).toMatchObject({ name: "Craies", mode: "percent", basisPoints: 3000 });
    const old = new Set(before.map(([path]) => path));
    await pay(10, "model-after-0000001");
    const added = [...db.records].filter(([path]) => path.startsWith("feeAllocationMovements/") && !old.has(path)).map(([, value]) => value as { subLines?: Array<{ subRubricId: string }> });
    expect(added.flatMap((movement) => movement.subLines ?? []).map((line) => line.subRubricId)).toEqual([sub.id]);
    for (const [path, value] of before) if (path.startsWith("feeAllocationMovements/")) expect(db.records.get(path)).toEqual(value);
  });
});

// Lot « Arbre complet dans les écoles de la coordination » (maquettes validées par Pacifique le 2/12/2026) — partie serveur.
// Données fictives inspirées de la 15ème C.B.CO (lues en lecture seule par la session mère) : jamais de vraie donnée.
import { afterEach, describe, expect, it, vi } from "vitest";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationModel } from "./feeAllocationModel.js";
import { manageFeeAllocationRubrics } from "./feeAllocationRubrics.js";
import { manageFeeAllocationSharing, filterWorkspaceForStaff, sharedLineKeys } from "./feeAllocationSharing.js";
import { buildAllocationWorkspace } from "./feeAllocationPhase2.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import { SUB_RUBRICS_PHRASE } from "./feeAllocationSubRubrics.js";
import { linkSchoolToModel, readCoordinationModelStatus } from "./feeAllocationModelLink.js";
import { buildAllocationTables, projectAllocations } from "../../src/utils/feeAllocationView";
import type { AllocationWorkspace } from "../../src/services/feeAllocation";

type Db = ReturnType<typeof completeAllocationFixture>;
type Sub = { id: string; name: string; mode: string; basisPoints?: number; modelId?: string; mergedFrom?: { name: string; basisPoints: number }[]; children?: Sub[] };
const admin = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32), fonctionnementId = "b".repeat(32);
let sequence = 0;
afterEach(() => { vi.useRealTimers(); });

/** Modèle fictif : « 20 000 FC » (3 sous-rubriques, dont 2 regroupées) et « Frais de fonctionnement » (aucune). */
const version1 = {
  rubrics: [
    { id: "modecc000001", name: "20 000 FC", subRubrics: [
      { id: "modurbaine01", name: "Coordination Urbaine", basisPoints: 6500, mergedFrom: [{ name: "Synode national / ECC", basisPoints: 500 }, { name: "Coordination nationale / ECP", basisPoints: 500 }, { name: "Frais administratifs", basisPoints: 5500 }] },
      { id: "modassis0001", name: "Coordination Communautaire", basisPoints: 3000, subRubrics: [
        { id: "modhierar001", name: "Hiérarchie", basisPoints: 5100, mergedFrom: [{ name: "Hiérarchie", basisPoints: 4000 }, { name: "Coordination provinciale", basisPoints: 1000 }, { name: "Association des parents", basisPoints: 100 }] },
        { id: "modproved001", name: "PROVED", basisPoints: 4900 }] },
      { id: "modteste0001", name: "Teste de niveau", basisPoints: 500 }] },
    { id: "modfonct0001", name: "Frais de fonctionnement", subRubrics: [] },
  ],
  feeTypes: [], defaultAllocations: [{ rubricId: "modecc000001", basisPoints: 8000 }],
};
/** Version 2 : seuls deux noms changent (aucun pourcentage). */
const version2 = structuredClone(version1);
version2.rubrics[0].name = "Frais de l'ECC";
version2.rubrics[0].subRubrics[2].name = "Test de niveau";
const template = (version: number, body = version === 2 ? version2 : version1) => ({ coordinationId: "co", name: "Modèle 15ème", version, ...structuredClone(body) });

/** Rattache l'école fictive à la coordination « co » ; la rubrique de la répartition s'appelle comme dans le modèle. */
function attach(db: Db, { name = "20 000 FC", extra = true } = {}) {
  (db.records.get("schools/school") as Record<string, unknown>).activeCoordinationId = "co";
  db.records.set("coordinations/co", { status: "active", name: "ÉCOLES FICTIVES - 15ème" });
  db.records.set("coordinationSchools/co__school", { coordinationId: "co", schoolId: "school", active: true });
  db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
  db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name, hidden: false });
  if (extra) db.records.set(`feeAllocationRubrics/${fonctionnementId}`, { id: fonctionnementId, schoolId: "school", schoolYearId: "year", name: "Frais de fonctionnement", hidden: false });
}
/** Copie du modèle faite AVANT l'activation (cas BUMBU) : snapshot sans numéro de version, sous-rubriques en attente. */
function pendingCopy(db: Db) {
  const snapshot: Record<string, unknown> = { ...template(1) };
  for (const key of ["coordinationId", "name", "version"]) delete snapshot[key];
  db.records.set("feeAllocationModelCopies/school__year", { schoolId: "school", schoolYearId: "year", coordinationId: "co", version: 1, snapshot, dismissedVersion: 0, feeTypeChoices: {}, pendingSubRubrics: true, copiedAt: at });
}
async function activate(db: Db, openingMinor = 2500) {
  const lifecycle = (action: string, extra = {}) => manageFeeAllocationLifecycle({ db, caller: admin, now: at, body: { action, requestId: `arbre-${++sequence}-request`, ...extra } });
  await lifecycle("publish-configuration", { versionId: "version" });
  if (openingMinor) db.records.set("payments/old", { schoolId: "school", schoolYearId: "year", currency: "USD", amount: openingMinor / 100, createdAt: "2026-11-01", provenance: "financial-api", clientRequestIdHash: "proof" });
  await reconcileFixture(db, admin, at);
  const opening = await lifecycle("prepare-opening", { cashCountMinor: openingMinor, lines: [{ rubricId, amountMinor: openingMinor }], confirmation: "RAPPROCHER LA CAISSE" });
  await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
  return lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
}
const pay = (db: Db, amount: number, key: string) => executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z",
  body: { action: "create-payment", schoolYearId: "year", studentId: "student", feeTypeId: "fee", amount, clientRequestId: key } });
const rubric = (db: Db, id = rubricId) => db.records.get(`feeAllocationRubrics/${id}`) as { name: string; modelRubricId?: string; subRubrics?: Sub[] };
const rubricCount = (db: Db) => [...db.records.keys()].filter((path) => path.startsWith("feeAllocationRubrics/")).length;
/** Tout ce qui porte de l'argent : paiements, mouvements, soldes, versions, brouillons. */
const money = (db: Db) => JSON.stringify([...db.records].filter(([path]) => /^(payments|feeAllocationMovements|feeAllocationBalances|feeAllocationVersions|feeAllocationConfigs)\//.test(path)).sort())
  // Seules les références de la demande (identifiant de requête) diffèrent d'une école d'essai à l'autre.
  .replace(/"source(Id|Revision)":"[^"]*"/g, "");
const model = (db: Db, body: Record<string, unknown>) => manageFeeAllocationModel({ db: db as never, caller: admin, body });
async function applyModel(db: Db, extra: Record<string, unknown> = {}) {
  const view = await model(db, { action: "get-model" }) as { template: { version: number }; schoolYearId: string; fees: { id: string; draftRevision: number }[] };
  return model(db, { action: "apply-model", requestId: `arbre-model-${++sequence}`, version: view.template.version, schoolYearId: view.schoolYearId, choices: {},
    revisions: Object.fromEntries(view.fees.map((fee) => [fee.id, fee.draftRevision])), ...extra }) as Promise<Record<string, unknown>>;
}
const names = (subs: Sub[] = []) => subs.map((sub) => [sub.name, sub.basisPoints, ...(sub.children ? [sub.children.map((child) => [child.name, child.basisPoints])] : [])]);

describe("Arbre complet : sous-rubriques en attente ajoutées à l'activation (cas BUMBU)", () => {
  it("activation : sous-rubriques et sous-sous-rubriques du modèle copié, mêmes noms, même ordre, mêmes %, lien caché ; montants identiques", async () => {
    const plain = completeAllocationFixture(); attach(plain); await activate(plain);
    const db = completeAllocationFixture(); attach(db); pendingCopy(db);
    const result = await activate(db);
    expect(result).toMatchObject({ modelSubRubricsAdded: 1 });
    const subs = rubric(db).subRubrics!;
    expect(names(subs)).toEqual([["Coordination Urbaine", 6500], ["Coordination Communautaire", 3000, [["Hiérarchie", 5100], ["PROVED", 4900]]], ["Teste de niveau", 500]]);
    expect(subs.map((sub) => sub.modelId)).toEqual(["modurbaine01", "modassis0001", "modteste0001"]);
    expect(subs[1].children!.map((child) => child.modelId)).toEqual(["modhierar001", "modproved001"]);
    expect(subs[0].mergedFrom!.map((part) => part.basisPoints)).toEqual([500, 500, 5500]);
    expect(subs[1].children![0].mergedFrom!.map((part) => part.name)).toEqual(["Hiérarchie", "Coordination provinciale", "Association des parents"]);
    expect(rubric(db).modelRubricId).toBe("modecc000001");
    // « Frais de fonctionnement » n'a pas de sous-rubrique dans le modèle : rien n'est ajouté.
    expect(rubric(db, fonctionnementId).subRubrics).toBeUndefined();
    expect(db.records.get("feeAllocationModelCopies/school__year")).toMatchObject({ pendingSubRubrics: false, version: 1 });
    // Même ouverture, mêmes soldes, mêmes mouvements qu'une activation sans modèle : aucun montant ne change.
    expect(money(db)).toBe(money(plain));
    // L'encaissement suivant descend dans les sous-rubriques ; l'ouverture reste dans « Reste ».
    await pay(db, 10, "arbre-apres-activation-01");
    const movement = [...db.records.values()].find((value) => (value as { sourceType?: string; subLines?: unknown[] }).sourceType === "payment") as { subLines: { subRubricId: string; amountMinor: number }[] };
    expect(movement.subLines.map((line) => line.subRubricId).sort()).toEqual(subs.map((sub) => sub.id).sort());
  });

  it("activation sans copie, copie d'une autre coordination ou copie déjà complète : l'activation ne change pas", async () => {
    const plain = completeAllocationFixture(); attach(plain); await activate(plain);
    for (const change of [(db: Db) => db.records.delete("feeAllocationModelCopies/school__year"), (db: Db) => { (db.records.get("feeAllocationModelCopies/school__year") as Record<string, unknown>).coordinationId = "autre"; },
      (db: Db) => { (db.records.get("feeAllocationModelCopies/school__year") as Record<string, unknown>).pendingSubRubrics = false; }]) {
      const db = completeAllocationFixture(); attach(db); pendingCopy(db); change(db);
      expect(await activate(db)).not.toHaveProperty("modelSubRubricsAdded");
      expect(rubric(db).subRubrics).toBeUndefined();
      expect(money(db)).toBe(money(plain));
    }
  });
});

describe("Arbre complet : école déjà activée avec des sous-rubriques en attente (BUMBU aujourd'hui)", () => {
  async function bumbu() {
    const db = completeAllocationFixture(); attach(db);
    await activate(db);
    // Ancien comportement : modèle appliqué avant l'activation, sous-rubriques jamais écrites.
    pendingCopy(db);
    db.records.set("coordinationAllocationTemplates/co", template(1));
    await pay(db, 10, "arbre-bumbu-paiement-01");
    return db;
  }
  it("« Utiliser le modèle » ajoute les sous-rubriques SANS phrase ; encaissements gardés dans leur rubrique, montants identiques", async () => {
    const db = await bumbu();
    const view = await model(db, { action: "get-model" }) as Record<string, unknown>;
    expect(view).toMatchObject({ active: true, subRubricsWithoutPhrase: true });
    const before = money(db);
    expect(await applyModel(db)).toMatchObject({ subRubricsUpdated: 1, pendingSubRubrics: false, createdRubrics: [] });
    expect(names(rubric(db).subRubrics)).toEqual([["Coordination Urbaine", 6500], ["Coordination Communautaire", 3000, [["Hiérarchie", 5100], ["PROVED", 4900]]], ["Teste de niveau", 500]]);
    expect(money(db)).toBe(before);
    expect(rubricCount(db)).toBe(2);
    expect(db.records.get("feeAllocationModelCopies/school__year")).toMatchObject({ pendingSubRubrics: false });
  });
  it("la phrase reste demandée si la rubrique a déjà des sous-rubriques différentes", async () => {
    const db = await bumbu();
    await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "save-sub-rubrics", rubricId, confirmation: SUB_RUBRICS_PHRASE, requestId: `arbre-${++sequence}-request`,
      subRubrics: [{ name: "Coordination Urbaine", mode: "percent", basisPoints: 6000, functions: [] }] } });
    expect(await model(db, { action: "get-model" })).not.toHaveProperty("subRubricsWithoutPhrase");
    await expect(applyModel(db)).rejects.toMatchObject({ status: 400, message: expect.stringContaining(SUB_RUBRICS_PHRASE) });
    expect(await applyModel(db, { confirmation: SUB_RUBRICS_PHRASE })).toMatchObject({ subRubricsUpdated: 1 });
    expect(rubric(db).subRubrics!.map((sub) => sub.name)).toEqual(["Coordination Urbaine", "Coordination Communautaire", "Teste de niveau"]);
    // La valeur de l'école (60 %) est gardée : « Garder le mien » par défaut.
    expect(rubric(db).subRubrics![0].basisPoints).toBe(6000);
  });
});

describe("Arbre complet : lien caché et renommage du modèle (version 2)", () => {
  it("BUMBU (rubriques de la v1, aucune sous-rubrique) : la v2 renomme « 20 000 FC » en « Frais de l'ECC », sans nouvelle rubrique ni montant changé", async () => {
    const db = completeAllocationFixture(); attach(db); await activate(db); pendingCopy(db);
    db.records.set("coordinationAllocationTemplates/co", template(2));
    await pay(db, 10, "arbre-v2-paiement-0001");
    const before = money(db), count = rubricCount(db);
    const view = await model(db, { action: "get-model" }) as { renames?: unknown[] };
    expect(view.renames).toEqual([{ from: "20 000 FC", to: "Frais de l'ECC" }]);
    expect(await applyModel(db)).toMatchObject({ createdRubrics: [], renamedRubrics: 1, subRubricsUpdated: 1 });
    expect(rubricCount(db)).toBe(count);
    expect(rubric(db)).toMatchObject({ name: "Frais de l'ECC", modelRubricId: "modecc000001" });
    expect(rubric(db, fonctionnementId)).toMatchObject({ name: "Frais de fonctionnement", modelRubricId: "modfonct0001" });
    expect(names(rubric(db).subRubrics)).toEqual([["Coordination Urbaine", 6500], ["Coordination Communautaire", 3000, [["Hiérarchie", 5100], ["PROVED", 4900]]], ["Test de niveau", 500]]);
    expect(money(db)).toBe(before);
    expect(db.records.get("feeAllocationModelCopies/school__year")).toMatchObject({ version: 2, pendingSubRubrics: false });
  });

  it("école qui a déjà les sous-rubriques de la v1 : la v2 renomme la rubrique et « Teste de niveau » sur place (mêmes identifiants), sans phrase", async () => {
    const db = completeAllocationFixture(); attach(db); pendingCopy(db); await activate(db);
    const ids = rubric(db).subRubrics!.map((sub) => sub.id);
    db.records.set("coordinationAllocationTemplates/co", template(2));
    await pay(db, 10, "arbre-v2-avec-sous-01");
    const before = money(db);
    expect(await applyModel(db)).toMatchObject({ createdRubrics: [], renamedRubrics: 1 });
    expect(rubric(db).name).toBe("Frais de l'ECC");
    expect(rubric(db).subRubrics!.map((sub) => [sub.id, sub.name])).toEqual([[ids[0], "Coordination Urbaine"], [ids[1], "Coordination Communautaire"], [ids[2], "Test de niveau"]]);
    expect(money(db)).toBe(before);
    expect(rubricCount(db)).toBe(2);
  });

  it("une ligne renommée par l'école garde son nom ; aucune nouvelle rubrique ; la Coordination voit « (modèle : …) »", async () => {
    const db = completeAllocationFixture(); attach(db); pendingCopy(db); await activate(db);
    const subs = rubric(db).subRubrics!;
    await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "rename-rubric", rubricId, name: "Frais ECC de l'école", requestId: `arbre-${++sequence}-request` } });
    await manageFeeAllocationRubrics({ db, caller: admin, now: at, body: { action: "save-sub-rubrics", rubricId, requestId: `arbre-${++sequence}-request`,
      subRubrics: subs.map((sub) => ({ id: sub.id, name: sub.id === subs[2].id ? "Test (école)" : sub.name, mode: sub.mode, basisPoints: sub.basisPoints, functions: [] })) } });
    // Le lien caché et les lignes regroupées restent après un enregistrement depuis l'écran.
    expect(rubric(db).subRubrics!.map((sub) => sub.modelId)).toEqual(["modurbaine01", "modassis0001", "modteste0001"]);
    expect(rubric(db).subRubrics![0].mergedFrom).toHaveLength(3);
    db.records.set("coordinationAllocationTemplates/co", template(2));
    const status = await readCoordinationModelStatus({ db: db as never, coordinationId: "co", schoolIds: ["school"] });
    expect(status).toMatchObject({ version: 2, total: 1, applied: 1, notApplied: [] });
    expect(status.schools.school.rubrics[rubricId]).toEqual({ modelName: "Frais de l'ECC", subModelNames: { [subs[2].id]: "Test de niveau" } });
    await applyModel(db);
    expect(rubric(db).name).toBe("Frais ECC de l'école");
    expect(rubric(db).subRubrics!.map((sub) => sub.name)).toEqual(["Coordination Urbaine", "Coordination Communautaire", "Test (école)"]);
    expect(rubricCount(db)).toBe(2);
  });

  it("le calcul trouve d'abord par le lien, puis par le nom de la version copiée, puis par le nom", () => {
    const catalog = [{ id: "x", name: "Ancien nom", modelRubricId: "modecc000001", subRubrics: [] }, { id: "y", name: "Frais de fonctionnement", subRubrics: [] }];
    const link = linkSchoolToModel({ catalog, template: template(2), previous: null });
    // Lien enregistré, version copiée inconnue : la ligne est considérée comme renommée par l'école (nom gardé).
    expect(link.entries.map((entry) => [entry.id, entry.name, (entry as { modelRubricId?: string }).modelRubricId])).toEqual([["x", "Ancien nom", "modecc000001"], ["y", "Frais de fonctionnement", "modfonct0001"]]);
    expect(link.template!.rubrics.map((r: { name: string }) => r.name)).toEqual(["Ancien nom", "Frais de fonctionnement"]);
  });
});

describe("Arbre complet : écran de la Coordination", () => {
  it("modèle appliqué par 1 école sur 2 ; sous-rubriques du modèle en attente chez l'école", async () => {
    const db = completeAllocationFixture(); attach(db); await activate(db); pendingCopy(db);
    db.records.set("coordinationAllocationTemplates/co", template(1));
    db.records.set("schools/autre", { id: "autre", name: "Institut fictif", status: "active", activeSchoolYearId: "year2" });
    db.records.set("coordinationSchools/co__autre", { coordinationId: "co", schoolId: "autre", active: true });
    const status = await readCoordinationModelStatus({ db: db as never, coordinationId: "co", schoolIds: ["school", "inconnue"] });
    expect(status).toMatchObject({ version: 1, total: 2, applied: 1, notApplied: ["Institut fictif"] });
    expect(status.schools).toEqual({ school: { rubrics: { [rubricId]: { pendingSubs: true } } } });
    expect(JSON.stringify(status)).not.toMatch(/Minor|amount/);
  });
});

describe("Arbre complet : partage d'une seule ligne (sous-rubrique ou sous-sous-rubrique)", () => {
  async function workspace() {
    const db = completeAllocationFixture(); attach(db); pendingCopy(db); await activate(db);
    db.records.set("users/teacher", { schoolId: "school", role: "teacher", active: true, name: "Enseignant fictif" });
    await pay(db, 40, "arbre-partage-paiement-1");
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-13T12:30:00.000Z"));
    const built = await buildAllocationWorkspace({ db, caller: admin, school: db.records.get("schools/school"), schoolId: "school", body: {}, retryPending: false }) as unknown as AllocationWorkspace;
    vi.useRealTimers();
    return { db, built, subs: rubric(db).subRubrics! };
  }
  const lineOf = (rows: ReturnType<typeof projectAllocations>, name: string) => buildAllocationTables(rows).three.flatMap((row) => row.subLines ?? []).find((line) => line.name.startsWith(name))!;

  it("une sous-sous-rubrique seule : la personne reçoit SES montants, rien de la rubrique ni des lignes sœurs", async () => {
    const { built, subs } = await workspace();
    const key = `${rubricId}:${subs[1].id}:${subs[1].children![0].id}`;
    const staff = filterWorkspaceForStaff(structuredClone(built), [], [key]) as unknown as AllocationWorkspace;
    const text = JSON.stringify(staff);
    for (const hidden of ["Coordination Urbaine", "Teste de niveau", "PROVED", "Frais de fonctionnement", rubricId + "\"", subs[0].id, subs[2].id, subs[1].children![1].id]) expect(text).not.toContain(hidden);
    expect(staff.ledger!.rubrics).toEqual([{ id: key, name: "20 000 FC ↳ Coordination Communautaire ↳↳ Hiérarchie" }]);
    expect(staff.ledger!.balances.map((b) => b.rubricId)).toEqual([key]);
    expect(staff.ledger!.movements.every((m) => m.lines.every((l) => l.rubricId === key))).toBe(true);
    // Mêmes montants que la ligne « ↳↳ Hiérarchie » de l'Administrateur (tableau 3).
    const adminLine = lineOf(projectAllocations([built], { kind: "fee", value: "", from: "", to: "" }), "Hiérarchie");
    const [row] = buildAllocationTables(projectAllocations([staff], { kind: "fee", value: "", from: "", to: "" })).three;
    expect(row.financial).toMatchObject({ openingMinor: adminLine.openingMinor, cumulativeReceivedMinor: adminLine.cumulativeReceivedMinor, cumulativeSpentMinor: adminLine.cumulativeSpentMinor, availableMinor: adminLine.availableMinor });
    expect(row.amountMinor).toBe(adminLine.plannedMinor);
    expect(row.financial!.cumulativeReceivedMinor).toBeGreaterThan(0);
  });

  it("une sous-rubrique seule : ses sous-sous-rubriques suivent, pas les sous-rubriques sœurs ; partage entier inchangé", async () => {
    const { built, subs } = await workspace();
    const key = `${rubricId}:${subs[1].id}`;
    const staff = filterWorkspaceForStaff(structuredClone(built), [], [key]) as unknown as AllocationWorkspace;
    expect(JSON.stringify(staff)).not.toMatch(/Coordination Urbaine|Teste de niveau/);
    const [row] = buildAllocationTables(projectAllocations([staff], { kind: "fee", value: "", from: "", to: "" })).three;
    expect(row.rubricName).toBe("20 000 FC ↳ Coordination Communautaire");
    expect((row.subLines ?? []).map((line) => line.name)).toEqual(["Hiérarchie (51 %)", "PROVED (49 %)", "Reste"]);
    // Ancien partage de la rubrique entière : toujours valable, ligne en double ignorée.
    const whole = filterWorkspaceForStaff(structuredClone(built), [rubricId], [key]) as unknown as AllocationWorkspace;
    expect(whole.ledger!.rubrics.map((r) => r.id)).toEqual([rubricId]);
  });

  it("partage et retrait d'une ligne par le serveur ; la ligne doit exister ; le personnel ne voit que sa ligne", async () => {
    const { db, subs } = await workspace();
    const key = `${rubricId}:${subs[0].id}`;
    // Le faux Firestore de l'activation ne connaît pas « in » (liste du personnel) : filtré ici, comme le ferait Firestore.
    type Query = { where: (k: string, op: string, v: unknown) => Query; get: () => Promise<{ docs: { data: () => Record<string, unknown> }[] }> };
    const wrap = (query: Query, extra: [string, unknown[]][] = []): Query => ({ ...query,
      where: (k, op, v) => op === "in" ? wrap(query, [...extra, [k, v as unknown[]]]) : wrap(query.where(k, op, v), extra),
      get: async () => { const result = await query.get(); return { ...result, docs: result.docs.filter((doc) => extra.every(([k, v]) => v.includes(doc.data()[k]))) }; } });
    const sharingDb = { ...db, collection: (name: string) => wrap((db.collection as unknown as (name: string) => Query)(name)) };
    const call = (body: Record<string, unknown>, caller: Record<string, string> = admin) => manageFeeAllocationSharing({ db: sharingDb as never, caller,
      body: ["set-rubric-share", "revoke-share"].includes(body.action as string) ? { requestId: `arbre-partage-${++sequence}`, ...body } : body });
    const list = await call({ action: "get-shares" }) as { revision: string | null };
    await expect(call({ action: "set-rubric-share", expectedRevision: list.revision, rubricId, line: `${rubricId}:${"0".repeat(16)}`, all: false, userIds: ["teacher"] })).rejects.toMatchObject({ status: 400 });
    const shared = await call({ action: "set-rubric-share", expectedRevision: list.revision, rubricId, line: key, all: false, userIds: ["teacher"] }) as { revision: string; rubrics: object; lines: object };
    expect(shared.rubrics).toEqual({});
    expect(sharedLineKeys(shared, "teacher")).toEqual([key]);
    const teacher = { uid: "teacher", role: "teacher", schoolId: "school" };
    expect(await call({ action: "get-my-shares" }, teacher)).toMatchObject({ rubricIds: [], lineKeys: [key] });
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-13T12:30:00.000Z"));
    const view = await call({ action: "get-shared-workspace" }, teacher) as unknown as AllocationWorkspace;
    vi.useRealTimers();
    expect(view.ledger!.rubrics.map((r) => r.name)).toEqual(["20 000 FC ↳ Coordination Urbaine"]);
    expect(JSON.stringify(view)).not.toMatch(/Coordination Communautaire|Teste de niveau|Hiérarchie|Frais de fonctionnement/);
    const revoked = await call({ action: "revoke-share", expectedRevision: shared.revision, target: "teacher", rubricIds: [], lineKeys: [key] }) as { lines: object };
    expect(revoked.lines).toEqual({});
    await expect(call({ action: "get-shared-workspace" }, teacher)).rejects.toMatchObject({ status: 403 });
  });
});

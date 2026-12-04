// Petit lot 1.53.4 : partage de plusieurs rubriques, sous-rubriques et sous-sous-rubriques à la fois (cases à cocher).
// Le serveur vérifie chaque ligne ; chaque personne ne voit QUE les lignes qui lui sont partagées.
import { afterEach, describe, expect, it, vi } from "vitest";
import { completeAllocationFixture } from "./feeAllocationLifecycle.test.js";
import { manageFeeAllocationLifecycle } from "./feeAllocationLifecycle.js";
import { manageFeeAllocationSharing, sharedLineKeys } from "./feeAllocationSharing.js";
import { executeFinancialOperation } from "./financialTransactions.js";
import { reconcileFixture } from "./feeAllocationTestHelpers.js";
import type { AllocationWorkspace } from "../../src/services/feeAllocation";

type Sub = { id: string; name: string; children?: Sub[] };
const admin = { uid: "admin", role: "school_admin", schoolId: "school" }, cashier = { uid: "cashier", role: "cashier", schoolId: "school" };
const at = "2026-11-13T10:00:00.000Z", rubricId = "a".repeat(32), fonctionnementId = "b".repeat(32);
let sequence = 0;
afterEach(() => { vi.useRealTimers(); });

/** Modèle fictif (même forme que le lot « Arbre complet ») : « 20 000 FC » avec 3 sous-rubriques, dont une avec 2 sous-sous-rubriques. */
const snapshot = {
  rubrics: [
    { id: "modecc000001", name: "20 000 FC", subRubrics: [
      { id: "modurbaine01", name: "Coordination Urbaine", basisPoints: 6500 },
      { id: "modassis0001", name: "Coordination Communautaire", basisPoints: 3000, subRubrics: [
        { id: "modhierar001", name: "Hiérarchie", basisPoints: 5100 }, { id: "modproved001", name: "PROVED", basisPoints: 4900 }] },
      { id: "modteste0001", name: "Teste de niveau", basisPoints: 500 }] },
    { id: "modfonct0001", name: "Frais de fonctionnement", subRubrics: [] },
  ],
  feeTypes: [], defaultAllocations: [{ rubricId: "modecc000001", basisPoints: 8000 }],
};

async function school() {
  const db = completeAllocationFixture();
  (db.records.get("schools/school") as Record<string, unknown>).activeCoordinationId = "co";
  db.records.set("coordinations/co", { status: "active", name: "ÉCOLES FICTIVES" });
  db.records.set("coordinationSchools/co__school", { coordinationId: "co", schoolId: "school", active: true });
  db.records.set("feeAllocationRubricCatalogs/school__year", { schoolId: "school", schoolYearId: "year" });
  db.records.set(`feeAllocationRubrics/${rubricId}`, { id: rubricId, schoolId: "school", schoolYearId: "year", name: "20 000 FC", hidden: false });
  db.records.set(`feeAllocationRubrics/${fonctionnementId}`, { id: fonctionnementId, schoolId: "school", schoolYearId: "year", name: "Frais de fonctionnement", hidden: false });
  db.records.set("feeAllocationModelCopies/school__year", { schoolId: "school", schoolYearId: "year", coordinationId: "co", version: 1, snapshot: structuredClone(snapshot), dismissedVersion: 0, feeTypeChoices: {}, pendingSubRubrics: true, copiedAt: at });
  const lifecycle = (action: string, extra = {}) => manageFeeAllocationLifecycle({ db, caller: admin, now: at, body: { action, requestId: `partage-${++sequence}-request`, ...extra } });
  await lifecycle("publish-configuration", { versionId: "version" });
  db.records.set("payments/old", { schoolId: "school", schoolYearId: "year", currency: "USD", amount: 25, createdAt: "2026-11-01", provenance: "financial-api", clientRequestIdHash: "proof" });
  await reconcileFixture(db, admin, at);
  const opening = await lifecycle("prepare-opening", { cashCountMinor: 2500, lines: [{ rubricId, amountMinor: 2500 }], confirmation: "RAPPROCHER LA CAISSE" });
  await lifecycle("approve-opening", { openingId: opening.openingId, confirmation: "APPROUVER LE RAPPROCHEMENT" });
  await lifecycle("activate", { openingId: opening.openingId, confirmation: "ACTIVER LA REPARTITION FICTIVE" });
  await executeFinancialOperation({ db, caller: cashier, now: "2026-11-13T11:00:00.000Z", body: { action: "create-payment", schoolYearId: "year", studentId: "student", feeTypeId: "fee", amount: 40, clientRequestId: `partage-paiement-${++sequence}` } });
  for (const [uid, name] of [["mbuyi", "MBUYI fictif"], ["nsimba", "NSIMBA fictif"]]) db.records.set(`users/${uid}`, { schoolId: "school", role: "teacher", active: true, name });
  // Le faux Firestore ne connaît pas « in » (liste du personnel) : filtré ici, comme le ferait Firestore.
  type Query = { where: (k: string, op: string, v: unknown) => Query; get: () => Promise<{ docs: { data: () => Record<string, unknown> }[] }> };
  const wrap = (query: Query, extra: [string, unknown[]][] = []): Query => ({ ...query,
    where: (k, op, v) => op === "in" ? wrap(query, [...extra, [k, v as unknown[]]]) : wrap(query.where(k, op, v), extra),
    get: async () => { const result = await query.get(); return { ...result, docs: result.docs.filter((doc) => extra.every(([k, v]) => v.includes(doc.data()[k]))) }; } });
  const sharingDb = { ...db, collection: (name: string) => wrap((db.collection as unknown as (name: string) => Query)(name)) };
  const call = (body: Record<string, unknown>, caller: Record<string, string> = admin) => manageFeeAllocationSharing({ db: sharingDb as never, caller,
    body: ["set-rubric-share", "revoke-share"].includes(body.action as string) ? { requestId: `partage-multiple-${++sequence}`, ...body } : body });
  const subs = (db.records.get(`feeAllocationRubrics/${rubricId}`) as { subRubrics: Sub[] }).subRubrics;
  return { db, call, subs };
}
const teacher = (uid: string) => ({ uid, role: "teacher", schoolId: "school" });
async function sharedView(call: Awaited<ReturnType<typeof school>>["call"], uid: string) {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-13T12:30:00.000Z"));
  try { return await call({ action: "get-shared-workspace" }, teacher(uid)) as unknown as AllocationWorkspace; } finally { vi.useRealTimers(); }
}

describe("Partage 1.53.4 : plusieurs lignes cochées à la fois", () => {
  it("une seule demande partage une rubrique entière, une sous-rubrique et une sous-sous-rubrique, avec les mêmes personnes", async () => {
    const { call, subs } = await school();
    const urbaine = `${rubricId}:${subs[0].id}`, hierarchie = `${rubricId}:${subs[1].id}:${subs[1].children![0].id}`;
    const list = await call({ action: "get-shares" }) as { revision: string | null };
    const shared = await call({ action: "set-rubric-share", expectedRevision: list.revision, rubricId, all: false, userIds: ["mbuyi"],
      targets: [{ rubricId: fonctionnementId }, { rubricId, line: urbaine }, { rubricId, line: hierarchie }] }) as { rubrics: Record<string, unknown>; lines: Record<string, unknown> };
    expect(shared.rubrics).toEqual({ [fonctionnementId]: { all: false, userIds: ["mbuyi"], exceptUserIds: [] } });
    expect(Object.keys(shared.lines).sort()).toEqual([hierarchie, urbaine].sort());
    expect(sharedLineKeys(shared, "mbuyi")).toEqual([hierarchie, urbaine].sort());
    expect(sharedLineKeys(shared, "nsimba")).toEqual([]);
  });

  it("deux personnes, des lignes différentes : chacune ne voit QUE ses lignes, rien d'autre", async () => {
    const { call, subs } = await school();
    const urbaine = `${rubricId}:${subs[0].id}`, hierarchie = `${rubricId}:${subs[1].id}:${subs[1].children![0].id}`, proved = `${rubricId}:${subs[1].id}:${subs[1].children![1].id}`;
    const list = await call({ action: "get-shares" }) as { revision: string | null };
    const first = await call({ action: "set-rubric-share", expectedRevision: list.revision, rubricId, all: false, userIds: ["mbuyi"], targets: [{ rubricId, line: urbaine }, { rubricId, line: hierarchie }] }) as { revision: string };
    await call({ action: "set-rubric-share", expectedRevision: first.revision, rubricId, all: false, userIds: ["nsimba"], targets: [{ rubricId, line: proved }, { rubricId: fonctionnementId }] });
    expect(await call({ action: "get-my-shares" }, teacher("mbuyi"))).toMatchObject({ rubricIds: [], lineKeys: [hierarchie, urbaine].sort() });
    expect(await call({ action: "get-my-shares" }, teacher("nsimba"))).toMatchObject({ rubricIds: [fonctionnementId], lineKeys: [proved] });
    const mbuyi = await sharedView(call, "mbuyi");
    expect(mbuyi.ledger!.rubrics.map((r) => r.name).sort()).toEqual(["20 000 FC ↳ Coordination Communautaire ↳↳ Hiérarchie", "20 000 FC ↳ Coordination Urbaine"]);
    expect(JSON.stringify(mbuyi)).not.toMatch(/PROVED|Teste de niveau|Frais de fonctionnement/);
    const nsimba = await sharedView(call, "nsimba");
    // « Frais de fonctionnement » n'a aucun montant dans cette école fictive : rien dans le registre, mais bien à elle (get-my-shares).
    expect(nsimba.ledger!.rubrics.map((r) => r.name)).toEqual(["20 000 FC ↳ Coordination Communautaire ↳↳ PROVED"]);
    expect(JSON.stringify(nsimba)).not.toMatch(/Hiérarchie|Coordination Urbaine|Teste de niveau/);
  });

  it("le serveur refuse tout le lot si une seule ligne n'existe pas, n'appartient pas à sa rubrique, ou si la liste est vide ou trop longue", async () => {
    const { call, subs } = await school();
    const list = await call({ action: "get-shares" }) as { revision: string | null };
    const good = { rubricId, line: `${rubricId}:${subs[0].id}` };
    const base = { action: "set-rubric-share", expectedRevision: list.revision, rubricId, all: false, userIds: ["mbuyi"] };
    await expect(call({ ...base, targets: [good, { rubricId, line: `${rubricId}:${"0".repeat(16)}` }] })).rejects.toMatchObject({ status: 400 });
    await expect(call({ ...base, targets: [good, { rubricId: fonctionnementId, line: good.line }] })).rejects.toMatchObject({ status: 400 });
    await expect(call({ ...base, targets: [good, { rubricId: "c".repeat(32) }] })).rejects.toMatchObject({ status: 400 });
    await expect(call({ ...base, targets: [] })).rejects.toMatchObject({ status: 400 });
    await expect(call({ ...base, targets: Array.from({ length: 301 }, () => good) })).rejects.toMatchObject({ status: 400 });
    // Rien n'a été écrit : aucune ligne partagée.
    expect(sharedLineKeys(await call({ action: "get-shares" }) as never, "mbuyi")).toEqual([]);
  });
});

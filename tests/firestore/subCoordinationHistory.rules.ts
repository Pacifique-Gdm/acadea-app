import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, limit, query, setDoc, startAfter, updateDoc, where, writeBatch, type Firestore, type QueryDocumentSnapshot } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { coordinationSchoolBatches } from "../../src/services/coordinationSchoolBatches";

// Historique des écoles d'une Sous-coordination (oui de Pacifique du 7/12/2026) : la lecture était refusée
// par la limite de 1 000 calculs, ce qui bloquait cinq tiroirs du Menu.
let environment: RulesTestEnvironment;
const coordinationId = "coord-a", subCoordinationId = "sub-a";
const own = Array.from({ length: 7 }, (_, index) => `ecole-${index + 1}`);
// Une école par cas interdit à la Sous-coordination « sub-a ».
const otherSub = "ecole-autre-sous-coordination", unassigned = "ecole-sans-sous-coordination", otherCoordination = "ecole-autre-coordination";
const removedFromSub = "ecole-retiree-sous-coordination", removedFromCoordination = "ecole-retiree-coordination";
const forbidden = [otherSub, unassigned, otherCoordination, removedFromSub, removedFromCoordination];
const client = (uid: string, claims: Record<string, string>) => environment.authenticatedContext(uid, claims).firestore() as unknown as Firestore;
const delegate = () => client("sub", { role: "sub_coordination_admin", coordinationId, subCoordinationId });
const principal = () => client("coordinator", { role: "coordination_admin", coordinationId });
const asServer = (write: (database: Firestore) => Promise<unknown>) =>
  environment.withSecurityRulesDisabled(async (context) => { await write(context.firestore() as unknown as Firestore); });

/** Même requête que l'application (coordinationReadModel.ts) : « schoolId in », limite 500, page suivante. */
const page = (database: Firestore, ids: readonly string[], cursor?: QueryDocumentSnapshot) =>
  getDocs(query(collection(database, "auditLogs"), where("schoolId", "in", ids), ...(cursor ? [startAfter(cursor)] : []), limit(500)));
async function readAll(database: Firestore, schoolIds: readonly string[], isDelegate: boolean) {
  const rows: string[] = [];
  for (const ids of coordinationSchoolBatches(schoolIds, isDelegate)) {
    let cursor: QueryDocumentSnapshot | undefined;
    do {
      const snapshot = await assertSucceeds(page(database, ids, cursor));
      rows.push(...snapshot.docs.map((item) => item.id));
      cursor = snapshot.docs.length < 500 ? undefined : snapshot.docs.at(-1);
    } while (cursor);
  }
  return rows.sort();
}

beforeAll(async () => {
  environment = await initializeTestEnvironment({ projectId: "demo-sub-coordination-history", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
}, 60_000);
beforeEach(async () => {
  await environment.clearFirestore();
  await asServer(async (database) => {
    const batch = writeBatch(database);
    const seed = (path: string, data: Record<string, unknown>) => batch.set(doc(database, path), data);
    const coordinationSchool = (id: string, schoolId: string, active = true) => seed(`coordinationSchools/${id}__${schoolId}`, { coordinationId: id, schoolId, active });
    const subSchool = (id: string, schoolId: string, active = true, parent = coordinationId) => seed(`subCoordinationSchools/${id}__${schoolId}`, { subCoordinationId: id, coordinationId: parent, schoolId, active });
    seed("users/coordinator", { id: "coordinator", role: "coordination_admin", coordinationId, status: "active" });
    seed("users/sub", { id: "sub", role: "sub_coordination_admin", coordinationId, subCoordinationId, status: "active" });
    for (const id of [coordinationId, "coord-b"]) seed(`coordinations/${id}`, { id, status: "active" });
    seed(`subCoordinations/${subCoordinationId}`, { id: subCoordinationId, coordinationId, coordinatorUserId: "sub", active: true, status: "active" });
    seed("subCoordinations/sub-b", { id: "sub-b", coordinationId, coordinatorUserId: "sub-b", active: true, status: "active" });
    for (const id of own) { coordinationSchool(coordinationId, id); subSchool(subCoordinationId, id); }
    coordinationSchool(coordinationId, otherSub); subSchool("sub-b", otherSub);
    coordinationSchool(coordinationId, unassigned);
    coordinationSchool("coord-b", otherCoordination); subSchool("sub-c", otherCoordination, true, "coord-b");
    coordinationSchool(coordinationId, removedFromSub); subSchool(subCoordinationId, removedFromSub, false);
    coordinationSchool(coordinationId, removedFromCoordination, false); subSchool(subCoordinationId, removedFromCoordination);
    for (const schoolId of [...own, ...forbidden]) seed(`auditLogs/${schoolId}`, { schoolId, actorId: "admin", action: "Création paiement", details: "12345" });
    await batch.commit();
  });
}, 60_000);
afterAll(async () => environment?.cleanup(), 60_000);

describe("historique lu par la Sous-coordination", () => {
  it("lit l'historique de toutes ses écoles, par lots de l'application, et rien d'autre", async () => {
    expect(coordinationSchoolBatches(own, true).map((ids) => ids.length)).toEqual([3, 3, 1]);
    expect(await readAll(delegate(), own, true)).toEqual([...own].sort());
    for (const id of own) await assertSucceeds(getDoc(doc(delegate(), "auditLogs", id)));
  }, 60_000);

  it("lit toutes les pages quand le plus grand lot d'écoles dépasse 500 lignes", async () => {
    const ids = coordinationSchoolBatches(own, true)[0];
    for (const part of [0, 1]) await asServer(async (database) => {
      const batch = writeBatch(database);
      for (let index = 0; index < 300; index += 1) batch.set(doc(database, `auditLogs/ligne-${part}-${index}`), { schoolId: ids[index % ids.length], actorId: "admin" });
      await batch.commit();
    });
    const rows = await readAll(delegate(), ids, true);
    expect(rows).toHaveLength(603);
    expect(new Set(rows).size).toBe(603);
  }, 60_000);

  it("garde une marge sous la limite de 1 000 calculs : une école de plus que le plus grand lot passe encore", async () => {
    const largest = coordinationSchoolBatches(own, true)[0].length;
    const snapshot = await assertSucceeds(page(delegate(), own.slice(0, largest + 1)));
    expect(snapshot.docs).toHaveLength(largest + 1);
  }, 60_000);

  for (const schoolId of forbidden) {
    it(`${schoolId} : refus, seule ou mêlée à ses écoles`, async () => {
      await assertFails(getDoc(doc(delegate(), "auditLogs", schoolId)));
      await assertFails(page(delegate(), [schoolId]));
      await assertFails(page(delegate(), [own[0], own[1], schoolId]));
    }, 60_000);
  }

  it("refuse la liste entière et la liste d'une autre Sous-coordination", async () => {
    await assertFails(getDocs(collection(delegate(), "auditLogs")));
    await asServer((database) => setDoc(doc(database, "auditLogs/autre"), { coordinationId, subCoordinationId: "sub-b", actorId: "sub-b" }));
    await assertFails(getDocs(query(collection(delegate(), "auditLogs"), where("subCoordinationId", "==", "sub-b"))));
  }, 60_000);

  it("refuse dès que le compte, la Sous-coordination ou la Coordination n'est plus actif", async () => {
    for (const path of ["users/sub", `subCoordinations/${subCoordinationId}`, `coordinations/${coordinationId}`]) {
      await assertSucceeds(page(delegate(), own.slice(0, 3)));
      await asServer((database) => updateDoc(doc(database, path), { status: "inactive" }));
      await assertFails(page(delegate(), own.slice(0, 3)));
      await asServer((database) => updateDoc(doc(database, path), { status: "active" }));
    }
  }, 60_000);

  it("garde ses propres lignes, même quand l'école citée lui a été retirée", async () => {
    await asServer((database) => setDoc(doc(database, "auditLogs/mienne"), { coordinationId, subCoordinationId, actorId: "sub" }));
    await asServer((database) => setDoc(doc(database, "auditLogs/mienne-retiree"), { coordinationId, subCoordinationId, schoolId: removedFromSub, actorId: "sub" }));
    const snapshot = await assertSucceeds(getDocs(query(collection(delegate(), "auditLogs"), where("subCoordinationId", "==", subCoordinationId))));
    expect(snapshot.docs.map((item) => item.id).sort()).toEqual(["mienne", "mienne-retiree"]);
  }, 60_000);

  it("ne peut toujours rien écrire dans l'historique", async () => {
    await assertFails(setDoc(doc(delegate(), "auditLogs/nouvelle"), { schoolId: own[0], coordinationId, subCoordinationId, actorId: "sub" }));
    await assertFails(updateDoc(doc(delegate(), "auditLogs", own[0]), { details: "changé" }));
    await assertFails(deleteDoc(doc(delegate(), "auditLogs", own[0])));
  }, 60_000);
});

describe("historique lu par la Coordination : inchangé", () => {
  it("lit toutes ses écoles par lots de 6, jamais une école retirée ou d'une autre Coordination", async () => {
    const schools = [...own, otherSub, unassigned, removedFromSub];
    expect(coordinationSchoolBatches(schools, false)[0]).toHaveLength(6);
    expect(await readAll(principal(), schools, false)).toEqual([...schools].sort());
    for (const schoolId of [removedFromCoordination, otherCoordination]) await assertFails(page(principal(), [own[0], schoolId]));
  }, 60_000);
});

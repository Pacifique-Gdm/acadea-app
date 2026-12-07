import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, limit, query, setDoc, updateDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Super admin sans finances (oui de Pacifique du 7/12/2026) : « le Super admin ne voit JAMAIS les données financières des écoles ».
let environment: RulesTestEnvironment;
const schoolId = "school-a", schoolYearId = "year-a", coordinationId = "coord-a", subCoordinationId = "sub-a";
const client = (uid: string, claims: Record<string, string>) => environment.authenticatedContext(uid, claims).firestore();
const superAdmin = () => client("super", { role: "super_admin" });
// Même avec une école ou une coordination dans son jeton, un Super admin ne retrouve pas l'accès par une autre branche.
const superAdminWithScopes = () => client("super", { role: "super_admin", schoolId, coordinationId, subCoordinationId, parentId: "parent-a" });
const school = (uid: string, role: string) => client(uid, { role, schoolId, ...(role === "parent" ? { parentId: "parent-a" } : {}) });
const coordinator = () => client("coordinator", { role: "coordination_admin", coordinationId });
const subCoordinator = () => client("sub", { role: "sub_coordination_admin", coordinationId, subCoordinationId });
const closed = ["payments", "expenses", "cashInflows", "feeTypes", "auditLogs", "students"];
const schoolScope = () => where("schoolId", "==", schoolId);

beforeAll(async () => {
  environment = await initializeTestEnvironment({ projectId: "demo-super-admin-finance", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
}, 60_000);
beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const seed = (path: string, data: Record<string, unknown>) => setDoc(doc(context.firestore(), path), data);
    await Promise.all([
      seed("users/super", { id: "super", role: "super_admin", status: "active", schoolId, coordinationId, subCoordinationId, parentId: "parent-a" }),
      ...[["admin", "school_admin"], ["cashier", "cashier"], ["secretary", "secretary"]].map(([uid, role]) => seed(`users/${uid}`, { id: uid, role, schoolId, status: "active", active: true })),
      seed("users/parent", { id: "parent", role: "parent", schoolId, parentId: "parent-a", status: "active" }),
      seed("users/coordinator", { id: "coordinator", role: "coordination_admin", coordinationId, status: "active" }),
      seed("users/sub", { id: "sub", role: "sub_coordination_admin", coordinationId, subCoordinationId, status: "active" }),
      seed(`coordinations/${coordinationId}`, { id: coordinationId, status: "active", principalCoordinatorUserId: "coordinator" }),
      seed(`coordinationSchools/${coordinationId}__${schoolId}`, { coordinationId, schoolId, active: true }),
      seed(`subCoordinations/${subCoordinationId}`, { id: subCoordinationId, coordinationId, coordinatorUserId: "sub", active: true, status: "active" }),
      seed(`subCoordinationSchools/${subCoordinationId}__${schoolId}`, { subCoordinationId, coordinationId, schoolId, active: true }),
      seed(`schools/${schoolId}`, { id: schoolId, name: "École fictive", status: "active", activeSchoolYearId: schoolYearId }),
      seed(`schoolYears/${schoolYearId}`, { id: schoolYearId, schoolId, status: "active", active: true }),
      ...closed.map((name) => seed(`${name}/item`, { id: "item", schoolId, schoolYearId, amount: 12345, parentId: "parent-a", actorId: "admin" })),
      ...["cashier", "secretary"].map((uid) => seed(`auditLogs/${uid}`, { id: uid, schoolId, schoolYearId, actorId: uid })),
      seed("auditLogs/delegate", { id: "delegate", coordinationId, subCoordinationId, actorId: "sub" }),
      // Notifications : celles du Super admin (récente, et ancienne sans « platformMessage ») et celles des autres.
      seed("notifications/mine", { id: "mine", platformMessage: true, recipientUserId: "super", type: "message", schoolId, read: false }),
      seed("notifications/mine-old", { id: "mine-old", recipientUserId: "super", type: "message", read: false }),
      seed("notifications/staff", { id: "staff", recipientUserId: "admin", type: "payment", schoolId, schoolYearId, read: false, body: "Montant payé : 12345" }),
      seed("notifications/family", { id: "family", recipientRole: "parent", parentId: "parent-a", type: "payment", schoolId, schoolYearId, read: false, body: "Montant payé : 12345" }),
      ...["messages", "conversations"].flatMap((name) => [
        seed(`${name}/mine`, { id: "mine", platformMessage: true, participantIds: ["super", "admin"], schoolId, schoolYearId }),
        seed(`${name}/mine-old`, { id: "mine-old", participantIds: ["super", "admin"], schoolId, schoolYearId }),
        // Échange école-parent, et ancien échange sans liste de participants : ils peuvent citer un montant.
        seed(`${name}/family`, { id: "family", participantIds: ["admin", "parent", "coordinator", "sub", "cashier", "secretary"], schoolId, schoolYearId, schoolRecipient: "both", parentId: "parent-a", threadParentId: "parent-a", body: "Il reste 12345" }),
        seed(`${name}/legacy`, { id: "legacy", schoolId, schoolYearId, schoolRecipient: "admin", parentId: "parent-a", threadParentId: "parent-a", body: "Il reste 12345" }),
      ]),
      seed("notifications/platform-other", { id: "platform-other", platformMessage: true, recipientUserId: "coordinator", type: "message", schoolId, read: false }),
    ]);
  });
}, 60_000);
afterAll(async () => environment?.cleanup(), 60_000);

describe("le Super admin ne lit aucune donnée financière", () => {
  for (const name of closed) {
    it(`${name} : fiche et listes refusées, même avec une école ou une coordination dans le jeton`, async () => {
      for (const database of [superAdmin(), superAdminWithScopes()]) {
        await assertFails(getDoc(doc(database, name, "item")));
        await assertFails(getDocs(collection(database, name)));
        await assertFails(getDocs(query(collection(database, name), schoolScope())));
        await assertFails(getDocs(query(collection(database, name), schoolScope(), where("schoolYearId", "==", schoolYearId), limit(1))));
      }
    });
  }

  it("notifications : celles des autres sont refusées (fiche et listes)", async () => {
    for (const database of [superAdmin(), superAdminWithScopes()]) {
      for (const id of ["staff", "family", "platform-other"]) await assertFails(getDoc(doc(database, "notifications", id)));
      await assertFails(getDocs(collection(database, "notifications")));
      await assertFails(getDocs(query(collection(database, "notifications"), schoolScope())));
      await assertFails(getDocs(query(collection(database, "notifications"), where("recipientUserId", "==", "admin"))));
    }
  });

  it("notifications : il lit les siennes (même requête que la cloche, anciennes comprises) et les marque lues", async () => {
    const bell = query(collection(superAdmin(), "notifications"), where("recipientUserId", "==", "super"), where("read", "==", false), limit(100));
    expect((await assertSucceeds(getDocs(bell))).docs.map((item) => item.id).sort()).toEqual(["mine", "mine-old"]);
    await assertSucceeds(getDoc(doc(superAdmin(), "notifications", "mine-old")));
    await assertSucceeds(updateDoc(doc(superAdmin(), "notifications", "mine"), { read: true }));
    expect((await assertSucceeds(getDocs(bell))).docs.map((item) => item.id)).toEqual(["mine-old"]);
    await assertFails(updateDoc(doc(superAdmin(), "notifications", "staff"), { read: true }));
  });

  for (const name of ["messages", "conversations"]) {
    it(`${name} : seulement ceux auxquels il participe, anciens compris`, async () => {
      for (const database of [superAdmin(), superAdminWithScopes()]) {
        for (const id of ["family", "legacy"]) await assertFails(getDoc(doc(database, name, id)));
        await assertFails(getDocs(collection(database, name)));
        await assertFails(getDocs(query(collection(database, name), schoolScope())));
        await assertFails(getDocs(query(collection(database, name), where("participantIds", "array-contains", "admin"))));
        for (const id of ["mine", "mine-old"]) await assertSucceeds(getDoc(doc(database, name, id)));
      }
      const own = where("participantIds", "array-contains", "super");
      expect((await assertSucceeds(getDocs(query(collection(superAdmin(), name), own)))).docs.map((item) => item.id).sort()).toEqual(["mine", "mine-old"]);
      // Même requête que la cloche (PlatformMessages.tsx).
      expect((await assertSucceeds(getDocs(query(collection(superAdmin(), name), own, where("platformMessage", "==", true), limit(100))))).docs.map((item) => item.id)).toEqual(["mine"]);
    });
  }

  it("il lit toujours les écoles, années, comptes, coordinations et leurs liens", async () => {
    for (const [name, id] of [["schools", schoolId], ["schoolYears", schoolYearId], ["users", "admin"], ["coordinations", coordinationId], ["coordinationSchools", `${coordinationId}__${schoolId}`],
      ["subCoordinations", subCoordinationId], ["subCoordinationSchools", `${subCoordinationId}__${schoolId}`]]) {
      await assertSucceeds(getDoc(doc(superAdmin(), name, id)));
      await assertSucceeds(getDocs(collection(superAdmin(), name)));
    }
  });
});

describe("rien ne change pour les écoles et les Coordinations", () => {
  it("l'administrateur lit les six collections de son école", async () => {
    for (const name of closed) {
      await assertSucceeds(getDoc(doc(school("admin", "school_admin"), name, "item")));
      await assertSucceeds(getDocs(query(collection(school("admin", "school_admin"), name), schoolScope())));
    }
  });
  // Mêmes requêtes que l'application (coordinationReadModel.ts) : par écoles, puis l'historique de la Coordination ou de la Sous-coordination.
  const appQuery = (database: ReturnType<typeof coordinator>, name: string) => getDocs(query(collection(database, name), where("schoolId", "in", [schoolId]), limit(500)));
  it("la Coordination lit les six collections de ses écoles et son historique", async () => {
    for (const name of closed) {
      await assertSucceeds(getDoc(doc(coordinator(), name, "item")));
      expect((await assertSucceeds(appQuery(coordinator(), name))).size).toBeGreaterThan(0);
    }
    expect((await assertSucceeds(getDocs(query(collection(coordinator(), "auditLogs"), where("coordinationId", "==", coordinationId))))).size).toBe(1);
  });
  // DÉFAUT ANCIEN, déjà présent avant ce lot (mesuré avec les deux versions des règles, 7/12/2026) : la lecture de l'historique
  // des ÉCOLES (auditLogs par schoolId) par la Sous-coordination dépasse la limite de 1000 calculs de Firestore et est refusée.
  // Elle n'est donc pas vérifiée ici ; sa correction attend la décision de Pacifique.
  it("la Sous-coordination lit l'argent et les élèves de ses écoles, et son propre historique", async () => {
    for (const name of closed.filter((item) => item !== "auditLogs")) {
      await assertSucceeds(getDoc(doc(subCoordinator(), name, "item")));
      expect((await assertSucceeds(appQuery(subCoordinator(), name))).size).toBeGreaterThan(0);
    }
    expect((await assertSucceeds(getDocs(query(collection(subCoordinator(), "auditLogs"), where("subCoordinationId", "==", subCoordinationId))))).size).toBe(1);
  });
  it("le caissier garde ses lectures", async () => {
    const cashier = school("cashier", "cashier");
    for (const name of ["payments", "expenses", "cashInflows", "feeTypes", "students"]) await assertSucceeds(getDocs(query(collection(cashier, name), schoolScope())));
    await assertSucceeds(getDoc(doc(cashier, "auditLogs", "cashier")));
    await assertFails(getDoc(doc(cashier, "auditLogs", "item")));
  });
  it("le secrétaire garde ses lectures et ses refus", async () => {
    const secretary = school("secretary", "secretary");
    for (const name of ["payments", "feeTypes", "students"]) await assertSucceeds(getDocs(query(collection(secretary, name), schoolScope())));
    for (const name of ["expenses", "cashInflows"]) await assertFails(getDoc(doc(secretary, name, "item")));
    await assertSucceeds(getDoc(doc(secretary, "auditLogs", "secretary")));
  });
  it("le parent garde ses paiements, les types de frais et ses notifications", async () => {
    const parent = school("parent", "parent");
    for (const name of ["payments", "students"]) await assertSucceeds(getDocs(query(collection(parent, name), schoolScope(), where("parentId", "==", "parent-a"))));
    await assertSucceeds(getDocs(query(collection(parent, "feeTypes"), schoolScope())));
    await assertSucceeds(getDoc(doc(parent, "notifications", "family")));
    for (const name of ["expenses", "cashInflows", "auditLogs"]) await assertFails(getDoc(doc(parent, name, "item")));
  });
  it("les messages et conversations restent lisibles par leurs participants", async () => {
    for (const name of ["messages", "conversations"]) for (const database of [school("admin", "school_admin"), school("cashier", "cashier"), school("secretary", "secretary"), school("parent", "parent"), coordinator(), subCoordinator()]) {
      await assertSucceeds(getDoc(doc(database, name, "family")));
    }
  });
  it("les notifications de l'école et de la Coordination restent lisibles par leurs destinataires", async () => {
    await assertSucceeds(getDoc(doc(school("admin", "school_admin"), "notifications", "staff")));
    await assertSucceeds(getDoc(doc(coordinator(), "notifications", "platform-other")));
  });
});

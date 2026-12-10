import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "horodatage-serveur" } }));

import { ACCOUNT_FIELDS, joinPersonnelName, listSchoolAccounts, readUserAccount, recordOwnPasswordChange, updateUserAccount } from "./userAccountAdmin.js";

type Row = Record<string, unknown>;
const SECRET = "Nouveau-Secret-42";

function fakeDb(initial: Record<string, Row>, options: { failTransaction?: boolean } = {}) {
  const store = new Map(Object.entries(initial).map(([path, value]) => [path, { ...value }]));
  const writes: { kind: string; path: string; data: Row }[] = [];
  let counter = 0;
  const snapshot = (path: string) => ({ exists: store.has(path), id: path.split("/").pop(), ref: ref(path), data: () => store.get(path) });
  function ref(path: string) {
    return {
      path, id: path.split("/").pop(),
      get: async () => snapshot(path),
      create: async (data: Row) => { writes.push({ kind: "create", path, data }); store.set(path, data); },
    };
  }
  const query = (name: string, filters: [string, unknown][] = []) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...store.keys()].filter((path) => path.startsWith(`${name}/`) && path.split("/").length === 2 && filters.every(([field, value]) => store.get(path)?.[field] === value)).map(snapshot) }),
  });
  const db = {
    doc: (path: string) => ref(path),
    collection: (name: string) => ({ ...query(name), doc: () => ref(`${name}/auto-${++counter}`) }),
    runTransaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      if (options.failTransaction) throw new Error("base indisponible");
      return callback({
        get: async (target: { path: string }) => snapshot(target.path),
        update: (target: { path: string }, data: Row) => { writes.push({ kind: "update", path: target.path, data }); store.set(target.path, { ...store.get(target.path), ...data }); },
        create: (target: { path: string }, data: Row) => { writes.push({ kind: "create", path: target.path, data }); store.set(target.path, data); },
      });
    },
  };
  return { db, store, writes };
}

function fakeAuth(users: Record<string, Row>) {
  return {
    getUser: vi.fn(async (uid: string) => ({ uid, ...users[uid] })),
    updateUser: vi.fn(async (uid: string, patch: Row) => { if (patch.email === "pris@ecole.app") throw Object.assign(new Error("pris"), { code: "auth/email-already-exists" }); users[uid] = { ...users[uid], ...patch }; }),
  };
}

const caller = { uid: "super", role: "super_admin", name: "Super admin" };
const base = () => ({
  "users/cashier": { schoolId: "school-a", role: "cashier", name: "Mbuyi Kabongo", email: "mbuyi@ecole.app", status: "active", phone: "+243", salary: 500 },
  "personnelProfiles/cashier": { schoolId: "school-a", lastName: "Mbuyi", middleName: "", firstName: "Kabongo", baseSalary: 500 },
  "users/parent": { schoolId: "school-a", role: "parent", parentId: "parent-a", name: "Parent A", email: "parent@ecole.app" },
  "parents/parent-a": { schoolId: "school-a", fullName: "Parent A", email: "parent@ecole.app", studentIds: ["s1"] },
  "users/super": { role: "super_admin", name: "Super", email: "super@acadea.app" },
  "schools/school-a": { activeSchoolYearId: "year-a" },
  "users/other-school": { schoolId: "school-b", role: "teacher", name: "Autre", email: "autre@ecole.app" },
  "users/coord": { role: "coordination_admin", coordinationId: "coord-a", name: "Coordinateur", email: "coord@acadea.app" },
});

describe("comptes vus par le Super admin", () => {
  it("liste les comptes de l'école avec six champs seulement, sans Super admin ni autre école", async () => {
    const { db } = fakeDb(base());
    const accounts = await listSchoolAccounts(db, "school-a");
    expect(accounts.map((account) => account.id)).toEqual(["cashier", "parent"]);
    for (const account of accounts) expect(Object.keys(account).sort()).toEqual([...ACCOUNT_FIELDS].sort());
    expect(JSON.stringify(accounts)).not.toMatch(/salary|Salary|500/);
  });

  it("ouvre un compte du personnel avec Nom, Postnom, Prénom seulement de la fiche", async () => {
    const { db } = fakeDb(base());
    const detail = await readUserAccount(db, "cashier");
    expect(detail.nameParts).toEqual({ lastName: "Mbuyi", middleName: "", firstName: "Kabongo" });
    expect(JSON.stringify(detail)).not.toMatch(/salary|Salary|500/);
  });

  it("refuse un compte Super admin", async () => {
    const { db } = fakeDb(base());
    await expect(readUserAccount(db, "super")).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("modification par le Super admin", () => {
  let auth: ReturnType<typeof fakeAuth>;
  beforeEach(() => { auth = fakeAuth({ cashier: { email: "mbuyi@ecole.app", displayName: "Mbuyi Kabongo" }, parent: { email: "parent@ecole.app", displayName: "Parent A" }, coord: { email: "coord@acadea.app", displayName: "Coordinateur" } }); });

  it("garde un seul nom : Firebase, compte et fiche du personnel écrits ensemble", async () => {
    const { db, store } = fakeDb(base());
    const result = await updateUserAccount({ auth, db, caller, body: { action: "update-user-account", userId: "cashier", nameParts: { lastName: "Mbuyi", middleName: "Wa", firstName: "Kabongo" }, email: "Mbuyi.Caisse@ecole.app" } });
    expect(joinPersonnelName({ lastName: "Mbuyi", middleName: "Wa", firstName: "Kabongo" })).toBe("Mbuyi Wa Kabongo");
    expect(auth.updateUser).toHaveBeenCalledWith("cashier", { displayName: "Mbuyi Wa Kabongo", email: "mbuyi.caisse@ecole.app" });
    expect(store.get("users/cashier")).toMatchObject({ name: "Mbuyi Wa Kabongo", email: "mbuyi.caisse@ecole.app" });
    expect(store.get("personnelProfiles/cashier")).toMatchObject({ lastName: "Mbuyi", middleName: "Wa", firstName: "Kabongo", baseSalary: 500 });
    expect(result.account.name).toBe("Mbuyi Wa Kabongo");
  });

  it("met aussi à jour la fiche parent", async () => {
    const { db, store } = fakeDb(base());
    await updateUserAccount({ auth, db, caller, body: { action: "update-user-account", userId: "parent", name: "Parent B", email: "parent@ecole.app" } });
    expect(store.get("parents/parent-a")).toMatchObject({ fullName: "Parent B", email: "parent@ecole.app", studentIds: ["s1"] });
  });

  it("change le mot de passe sans jamais l'écrire dans le journal ni le renvoyer", async () => {
    const { db, writes } = fakeDb(base());
    const result = await updateUserAccount({ auth, db, caller, body: { action: "update-user-account", userId: "parent", name: "Parent A", email: "parent@ecole.app", password: SECRET } });
    expect(auth.updateUser).toHaveBeenCalledWith("parent", { password: SECRET });
    const audit = writes.find((write) => write.path.startsWith("auditLogs/"));
    expect(audit?.data).toMatchObject({ eventType: "user.updated", actorId: "super", schoolId: "school-a", resourceId: "parent", schoolYearId: "year-a", metadata: { changes: "mot de passe", byOwner: false } });
    expect(JSON.stringify(writes)).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it("refuse une adresse déjà prise, un mot de passe trop court et l'absence de changement", async () => {
    const { db, writes } = fakeDb(base());
    await expect(updateUserAccount({ auth, db, caller, body: { userId: "parent", name: "Parent A", email: "pris@ecole.app" } })).rejects.toMatchObject({ statusCode: 409 });
    await expect(updateUserAccount({ auth, db, caller, body: { userId: "parent", name: "Parent A", email: "parent@ecole.app", password: "court" } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateUserAccount({ auth, db, caller, body: { userId: "parent", name: "Parent A", email: "parent@ecole.app" } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateUserAccount({ auth, db, caller, body: { userId: "parent", name: "Parent A", email: "parent@ecole.app", role: "super_admin" } })).rejects.toMatchObject({ statusCode: 400 });
    expect(writes).toEqual([]);
  });

  it("remet le nom et l'adresse dans Firebase si la base échoue", async () => {
    const { db } = fakeDb(base(), { failTransaction: true });
    await expect(updateUserAccount({ auth, db, caller, body: { userId: "parent", name: "Parent B", email: "parentb@ecole.app" } })).rejects.toThrow("base indisponible");
    expect(auth.updateUser).toHaveBeenLastCalledWith("parent", { displayName: "Parent A", email: "parent@ecole.app" });
  });

  it("modifie un compte de coordination avec une trace de sa Coordination", async () => {
    const { db, writes } = fakeDb(base());
    await updateUserAccount({ auth, db, caller, body: { userId: "coord", name: "Coordinateur", email: "coord@acadea.app", password: SECRET } });
    const audit = writes.find((write) => write.path.startsWith("auditLogs/"));
    expect(audit?.data).toMatchObject({ coordinationId: "coord-a", resourceId: "coord" });
    expect(audit?.data).not.toHaveProperty("schoolId");
  });
});

describe("changement de son propre mot de passe", () => {
  it("écrit la trace seulement si Firebase confirme un changement récent", async () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    const { db, writes } = fakeDb(base());
    const recent = { getUser: async () => ({ tokensValidAfterTime: new Date(now - 60_000).toUTCString() }) };
    await recordOwnPasswordChange({ auth: recent, db, caller: { uid: "cashier", role: "cashier", schoolId: "school-a" }, nowMs: now });
    expect(writes[0].data).toMatchObject({ actorId: "cashier", resourceId: "cashier", metadata: { byOwner: true, changes: "mot de passe" } });
    const old = { getUser: async () => ({ tokensValidAfterTime: new Date(now - 3_600_000).toUTCString() }) };
    await expect(recordOwnPasswordChange({ auth: old, db, caller: { uid: "cashier", role: "cashier" }, nowMs: now })).rejects.toMatchObject({ statusCode: 409 });
  });
});

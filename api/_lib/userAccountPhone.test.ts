// Petit lot 2 (10/12/2026) : le téléphone revient dans « Modifier l'utilisateur » (Super admin).
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "horodatage-serveur" } }));

import { ACCOUNT_FIELDS, isValidAccountPhone, readUserAccount, updateUserAccount } from "./userAccountAdmin.js";

type Row = Record<string, unknown>;

function fakeDb(initial: Record<string, Row>) {
  const store = new Map(Object.entries(initial).map(([path, value]) => [path, { ...value }]));
  const writes: { path: string; data: Row }[] = [];
  let counter = 0;
  const snapshot = (path: string) => ({ exists: store.has(path), id: path.split("/").pop(), data: () => store.get(path) });
  const ref = (path: string) => ({ path, id: path.split("/").pop(), get: async () => snapshot(path), create: async (data: Row) => { writes.push({ path, data }); store.set(path, data); } });
  const query = (name: string) => ({ where: () => query(name), limit: () => query(name), get: async () => ({ docs: [] }) });
  const db = {
    doc: (path: string) => ref(path),
    collection: (name: string) => ({ ...query(name), doc: () => ref(`${name}/auto-${++counter}`) }),
    runTransaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({
      get: async (target: { path: string }) => snapshot(target.path),
      update: (target: { path: string }, data: Row) => { writes.push({ path: target.path, data }); store.set(target.path, { ...store.get(target.path), ...data }); },
      create: (target: { path: string }, data: Row) => { writes.push({ path: target.path, data }); store.set(target.path, data); },
    }),
  };
  return { db, store, writes };
}

const auth = () => ({ getUser: vi.fn(async (uid: string) => ({ uid, email: `${uid}@ecole.app`, displayName: uid === "cashier" ? "Mbuyi Kabongo" : "Parent A" })), updateUser: vi.fn(async () => undefined) });
const caller = { uid: "super", role: "super_admin", name: "Super admin" };
const base = () => ({
  "users/cashier": { schoolId: "school-a", role: "cashier", name: "Mbuyi Kabongo", email: "cashier@ecole.app", phone: "+243 811 000 001" },
  "personnelProfiles/cashier": { schoolId: "school-a", lastName: "Mbuyi", middleName: "", firstName: "Kabongo", phone: "+243 811 000 001", baseSalary: 500 },
  "users/parent": { schoolId: "school-a", role: "parent", parentId: "parent-a", name: "Parent A", email: "parent@ecole.app" },
  "parents/parent-a": { schoolId: "school-a", fullName: "Parent A", email: "parent@ecole.app" },
  "schools/school-a": { activeSchoolYearId: "year-a" },
});
const parts = { lastName: "Mbuyi", middleName: "", firstName: "Kabongo" };

describe("téléphone dans « Modifier l'utilisateur »", () => {
  it("suit la même règle qu'à la création du compte", () => {
    for (const ok of ["+243 811 000 001", "0811000001", "243 (81) 100-200"]) expect(isValidAccountPhone(ok)).toBe(true);
    for (const bad of ["", "12345", "abc123456", "+243 81a 000", "(243) 811 000", "1".repeat(51)]) expect(isValidAccountPhone(bad)).toBe(false);
  });

  it("ouvre le compte avec son téléphone, sans l'ajouter aux six champs de la liste", async () => {
    const { db } = fakeDb(base());
    const detail = await readUserAccount(db, "cashier");
    expect(detail.phone).toBe("+243 811 000 001");
    expect(Object.keys(detail.account).sort()).toEqual([...ACCOUNT_FIELDS].sort());
    expect(JSON.stringify(detail)).not.toMatch(/salary|baseSalary|500/);
  });

  it("enregistre le téléphone comme le nom : compte, fiche du personnel et journal", async () => {
    const { db, store, writes } = fakeDb(base());
    const result = await updateUserAccount({ auth: auth(), db, caller, body: { action: "update-user-account", userId: "cashier", nameParts: parts, email: "cashier@ecole.app", phone: " +243 899 111 222 " } });
    expect(result.phone).toBe("+243 899 111 222");
    expect(result.changes).toBe("téléphone");
    expect(store.get("users/cashier")).toMatchObject({ phone: "+243 899 111 222" });
    expect(store.get("personnelProfiles/cashier")).toMatchObject({ phone: "+243 899 111 222", baseSalary: 500 });
    const audit = writes.find((write) => write.path.startsWith("auditLogs/"));
    expect(audit?.data).toMatchObject({ metadata: { changes: "téléphone", previousPhone: "+243 811 000 001", newPhone: "+243 899 111 222" } });
  });

  it("met aussi le téléphone dans la fiche parent", async () => {
    const { db, store } = fakeDb(base());
    await updateUserAccount({ auth: auth(), db, caller, body: { action: "update-user-account", userId: "parent", name: "Parent A", email: "parent@ecole.app", phone: "0899111222" } });
    expect(store.get("parents/parent-a")).toMatchObject({ phone: "0899111222", fullName: "Parent A" });
  });

  it("refuse un téléphone invalide sans rien écrire, et laisse le téléphone tel quel s'il n'est pas envoyé", async () => {
    const { db, writes, store } = fakeDb(base());
    await expect(updateUserAccount({ auth: auth(), db, caller, body: { userId: "cashier", nameParts: parts, email: "cashier@ecole.app", phone: "12-34" } })).rejects.toMatchObject({ statusCode: 400, message: "Téléphone invalide." });
    expect(writes).toEqual([]);
    await updateUserAccount({ auth: auth(), db, caller, body: { userId: "cashier", nameParts: { ...parts, middleName: "Wa" }, email: "cashier@ecole.app" } });
    expect(store.get("users/cashier")).toMatchObject({ phone: "+243 811 000 001" });
  });
});

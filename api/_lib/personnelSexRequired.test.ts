// 23/12/2026 (Pacifique, « Sexe obligatoire ») : « Modifier l'utilisateur » (Super admin) et le personnel sans sexe.
// - sexe envoyé = Masculin ou Féminin, sinon refus sans rien écrire ;
// - sexe pas encore choisi (138 anciens comptes) : mot de passe, adresse… s'enregistrent sans sexe inventé ;
// - sexe choisi sur une fiche « sexe à vérifier » : la marque disparaît ; parents non concernés.
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "horodatage-serveur", delete: () => "EFFACÉ" } }));

import { readUserAccount, updateUserAccount } from "./userAccountAdmin.js";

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
const base = (cashier: Row = {}, profile: Row = {}) => ({
  "users/cashier": { schoolId: "school-a", role: "cashier", name: "Mbuyi Kabongo", email: "mbuyi@ecole.app", status: "active", ...cashier },
  "personnelProfiles/cashier": { schoolId: "school-a", lastName: "Mbuyi", middleName: "", firstName: "Kabongo", ...profile },
  "users/parent": { schoolId: "school-a", role: "parent", parentId: "parent-a", name: "Parent A", email: "parent@ecole.app" },
  "parents/parent-a": { schoolId: "school-a", fullName: "Parent A", email: "parent@ecole.app", studentIds: ["s1"] },
  "schools/school-a": { activeSchoolYearId: "year-a" },
});
const parts = { lastName: "Mbuyi", middleName: "", firstName: "Kabongo" };
const auth = () => fakeAuth({ cashier: { email: "mbuyi@ecole.app", displayName: "Mbuyi Kabongo" }, parent: { email: "parent@ecole.app", displayName: "Parent A" } });

describe("Modifier l'utilisateur : sexe du personnel", () => {
  it("sexe envoyé vide : refusé avec « Le Sexe est obligatoire », rien n'est écrit", async () => {
    const { db, writes } = fakeDb(base());
    await expect(updateUserAccount({ auth: auth(), db, caller, body: { action: "update-user-account", userId: "cashier", nameParts: parts, gender: "", email: "mbuyi@ecole.app", password: SECRET } }))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("Le Sexe est obligatoire") });
    expect(writes).toHaveLength(0);
  });

  it("compte encore sans sexe : le mot de passe change sans sexe envoyé, aucun sexe n'est inventé", async () => {
    const { db, store } = fakeDb(base());
    const a = auth();
    await updateUserAccount({ auth: a, db, caller, body: { action: "update-user-account", userId: "cashier", nameParts: parts, email: "mbuyi@ecole.app", password: SECRET } });
    expect(a.updateUser).toHaveBeenCalledWith("cashier", expect.objectContaining({ password: SECRET }));
    expect(store.get("users/cashier")?.gender).toBeUndefined();
    expect(store.get("personnelProfiles/cashier")?.gender).toBeUndefined();
  });

  it("fiche « sexe à vérifier » : l'ouverture le signale ; choisir le sexe (même Masculin, sans autre changement) retire la marque", async () => {
    const marked = base({ gender: "M", sexToVerify: true }, { gender: "M", sexToVerify: true });
    expect(await readUserAccount(fakeDb(marked).db, "cashier")).toMatchObject({ gender: "M", sexToVerify: true });
    for (const gender of ["M", "F"]) {
      const { db, store } = fakeDb(base({ gender: "M", sexToVerify: true }, { gender: "M", sexToVerify: true }));
      await updateUserAccount({ auth: auth(), db, caller, body: { action: "update-user-account", userId: "cashier", nameParts: parts, gender, email: "mbuyi@ecole.app" } });
      expect(store.get("users/cashier")).toMatchObject({ gender, sexToVerify: "EFFACÉ" });
      expect(store.get("personnelProfiles/cashier")).toMatchObject({ gender, sexToVerify: "EFFACÉ" });
    }
  });

  it("parents non concernés : un parent sans sexe se modifie comme avant", async () => {
    const { db, store } = fakeDb(base());
    await updateUserAccount({ auth: auth(), db, caller, body: { action: "update-user-account", userId: "parent", nameParts: { lastName: "Parent", middleName: "", firstName: "B" }, email: "parent@ecole.app" } });
    expect(store.get("users/parent")).toMatchObject({ name: "Parent B" });
    expect(store.get("users/parent")?.gender).toBeUndefined();
  });
});

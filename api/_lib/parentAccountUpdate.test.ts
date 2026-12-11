import { describe, expect, it } from "vitest";
import { updateParentAccount } from "./parentAccountUpdate.js";

// 10/12/2026 : avant, la fiche parent changeait mais pas le compte de connexion. Ici, les deux changent ensemble.
function setup({ takenEmails = [] as string[], failTransaction = false } = {}) {
  const store = new Map<string, Record<string, unknown>>([
    ["parents/p1", { schoolId: "s1", schoolYearId: "y1", userId: "u1", fullName: "Bembo Lyly", email: "parent0001@cslg.com", phone: "0991111111", address: "", studentIds: ["e1"] }],
    ["users/u1", { role: "parent", schoolId: "s1", name: "Bembo Lyly", email: "parent0001@cslg.com" }],
  ]);
  const authUsers = new Map<string, { email: string; displayName: string }>([["u1", { email: "parent0001@cslg.com", displayName: "Bembo Lyly" }]]);
  const doc = (path: string) => ({ path, id: path.split("/").pop(), get: async () => ({ exists: store.has(path), data: () => store.get(path) }) });
  const db = {
    doc,
    collection: (name: string) => ({ doc: (id: string) => doc(`${name}/${id}`) }),
    runTransaction: async (work: (transaction: unknown) => Promise<void>) => {
      const writes: [string, Record<string, unknown>][] = [];
      await work({
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        update: (ref: { path: string }, value: Record<string, unknown>) => writes.push([ref.path, { ...store.get(ref.path), ...value }]),
        create: (ref: { path: string }, value: Record<string, unknown>) => writes.push([ref.path, value]),
      });
      if (failTransaction) throw new Error("base indisponible");
      writes.forEach(([path, value]) => store.set(path, value));
    },
  };
  const auth = {
    getUser: async (uid: string) => ({ uid, ...authUsers.get(uid) }),
    updateUser: async (uid: string, patch: { email?: string; displayName?: string }) => {
      if (patch.email && takenEmails.includes(patch.email)) throw Object.assign(new Error("pris"), { code: "auth/email-already-exists" });
      authUsers.set(uid, { ...authUsers.get(uid)!, ...patch });
    },
  };
  return { store, authUsers, db, auth };
}

const secretary = { uid: "sec1", role: "secretary", schoolId: "s1", name: "Secrétariat" };
const body = { action: "update-parent", schoolId: "s1", parentId: "p1", nameParts: { lastName: "Bembo", middleName: "", firstName: "Lyly" }, gender: "F", email: "lylybembo@cslg.com", phone: "0991111111", address: "Gombe" };

describe("modification d'une fiche parent par le serveur", () => {
  it("change le compte de connexion, la fiche et le compte en même temps", async () => {
    const { store, authUsers, db, auth } = setup();
    const result = await updateParentAccount({ auth, db, caller: secretary, body });
    expect(authUsers.get("u1")?.email).toBe("lylybembo@cslg.com");
    expect(store.get("parents/p1")).toMatchObject({ email: "lylybembo@cslg.com", lastName: "Bembo", firstName: "Lyly", gender: "F", address: "Gombe", studentIds: ["e1"] });
    expect(store.get("users/u1")).toMatchObject({ email: "lylybembo@cslg.com", name: "Bembo Lyly", gender: "F" });
    expect(result.parent.id).toBe("p1");
    expect(result.user.id).toBe("u1");
    expect([...store.keys()].some((key) => key.startsWith("auditLogs/"))).toBe(true);
  });

  it("refuse une autre école, un autre rôle et un champ inconnu", async () => {
    const { db, auth } = setup();
    await expect(updateParentAccount({ auth, db, caller: { ...secretary, schoolId: "s2" }, body })).rejects.toMatchObject({ statusCode: 403 });
    await expect(updateParentAccount({ auth, db, caller: { ...secretary, role: "cashier" }, body })).rejects.toMatchObject({ statusCode: 403 });
    await expect(updateParentAccount({ auth, db, caller: secretary, body: { ...body, studentIds: [] } })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("adresse déjà prise : refusée et rien ne change", async () => {
    const { store, authUsers, db, auth } = setup({ takenEmails: ["lylybembo@cslg.com"] });
    await expect(updateParentAccount({ auth, db, caller: secretary, body })).rejects.toMatchObject({ statusCode: 409 });
    expect(authUsers.get("u1")?.email).toBe("parent0001@cslg.com");
    expect(store.get("parents/p1")?.email).toBe("parent0001@cslg.com");
  });

  it("base en panne : l'ancienne adresse de connexion est remise", async () => {
    const { authUsers, db, auth } = setup({ failTransaction: true });
    await expect(updateParentAccount({ auth, db, caller: secretary, body })).rejects.toThrow("base indisponible");
    expect(authUsers.get("u1")?.email).toBe("parent0001@cslg.com");
  });

  it("nom incomplet ou sans sexe : refusé", async () => {
    const { db, auth } = setup();
    await expect(updateParentAccount({ auth, db, caller: secretary, body: { ...body, gender: "" } })).rejects.toMatchObject({ statusCode: 400 });
  });
});

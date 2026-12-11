import { describe, expect, it } from "vitest";
// @ts-expect-error module JavaScript du serveur
import { createAuthUserOnce } from "./accountEmailLock.js";

// 10/12/2026 : adresse proposée par le nom ; si elle existe déjà, un chiffre est ajouté (lylybembo2@…).
function fakeDb() {
  const store = new Map<string, Record<string, unknown>>();
  return { db: { doc: (path: string) => ({
    create: async (value: Record<string, unknown>) => { if (store.has(path)) throw Object.assign(new Error("already exists"), { code: 6 }); store.set(path, value); },
    get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
    delete: async () => { store.delete(path); },
  }) } };
}

function fakeAuth(existing: string[]) {
  const users = existing.map((email, index) => ({ email, uid: `old${index}` }));
  return {
    users,
    getUserByEmail: async (email: string) => {
      const user = users.find((entry) => entry.email === email);
      if (!user) throw Object.assign(new Error("absent"), { code: "auth/user-not-found" });
      return user;
    },
    createUser: async ({ email }: { email: string }) => { const user = { email, uid: `u${users.length + 1}` }; users.push(user); return user; },
  };
}

describe("numérotation de l'adresse proposée", () => {
  it("adresse proposée déjà prise : le chiffre suivant est utilisé", async () => {
    const auth = fakeAuth(["lylybembo@cslg.com", "lylybembo2@cslg.com"]);
    const created = await createAuthUserOnce(auth, fakeDb().db, { email: "lylybembo@cslg.com" }, { autoNumber: true });
    expect(created.email).toBe("lylybembo3@cslg.com");
  });

  it("adresse tapée à la main déjà prise : refusée, jamais changée", async () => {
    const auth = fakeAuth(["lylybembo@cslg.com"]);
    await expect(createAuthUserOnce(auth, fakeDb().db, { email: "lylybembo@cslg.com" })).rejects.toMatchObject({ code: "auth/email-already-exists" });
    expect(auth.users).toHaveLength(1);
  });

  it("adresse libre : gardée telle quelle", async () => {
    const created = await createAuthUserOnce(fakeAuth([]), fakeDb().db, { email: "lylybembo@cslg.com" }, { autoNumber: true });
    expect(created.email).toBe("lylybembo@cslg.com");
  });
});

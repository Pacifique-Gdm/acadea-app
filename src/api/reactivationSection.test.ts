import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { managePersonnel } from "../../api/provision-school-account.js";
import { SECTIONS_REQUIRED_MESSAGE } from "../utils/sectionRoles";

// 14/12/2026 (oui de Pacifique, « Oui, code (a) ») : réactiver un compte d'un rôle à sections qui n'a aucune section
// exige au moins une section, choisie par l'administrateur de l'école.
function fakeFirebase(docs: Record<string, Record<string, unknown>>) {
  const writes: Array<{ kind: string; path: string; data?: Record<string, unknown> }> = [];
  const authCalls: string[] = [];
  const ref = (path: string) => ({ id: path.split("/").pop(), path, get: async () => ({ exists: path in docs, data: () => docs[path] }) });
  const db = {
    doc: ref,
    collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id ?? "audit"}`), where: () => ({ get: async () => ({ docs: [] }) }) }),
    batch: () => ({
      update: (target: { path: string }, data: Record<string, unknown>) => writes.push({ kind: "update", path: target.path, data }),
      set: (target: { path: string }, data: Record<string, unknown>) => writes.push({ kind: "set", path: target.path, data }),
      create: (target: { path: string }, data: Record<string, unknown>) => writes.push({ kind: "create", path: target.path, data }),
      delete: (target: { path: string }) => writes.push({ kind: "delete", path: target.path }),
      commit: async () => undefined,
    }),
  };
  const auth = {
    getUser: async () => { authCalls.push("getUser"); return { disabled: true, customClaims: {} }; },
    updateUser: async () => { authCalls.push("updateUser"); },
    revokeRefreshTokens: async () => { authCalls.push("revokeRefreshTokens"); },
    setCustomUserClaims: async () => { authCalls.push("setCustomUserClaims"); },
  };
  return { db, auth, writes, authCalls };
}

const docs = (target: Record<string, unknown>) => ({
  "schools/s1": { schoolType: "Mixte", activeSchoolYearId: "y1" },
  "users/admin": { role: "school_admin", schoolId: "s1", status: "active" },
  "users/dir": { role: "study_director", schoolId: "s1", status: "active", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
  "users/p1": { schoolId: "s1", status: "inactive", active: false, name: "Compte archivé", ...target },
});
const reactivate = (setup: ReturnType<typeof fakeFirebase>, caller: "admin" | "dir", extra: Record<string, unknown> = {}) =>
  managePersonnel({ auth: setup.auth, db: setup.db, caller: { uid: caller, role: caller === "admin" ? "school_admin" : "study_director", schoolId: "s1" }, body: { schoolId: "s1", personnelId: "p1", ...extra }, action: "reactivate-personnel" });

describe("réactiver un compte d'un rôle à sections sans section", () => {
  for (const role of ["cashier", "secretary", "teacher", "discipline_director", "study_director", "pedagogical_advisor", "orientation_advisor"]) {
    it(`${role} sans section : refusé sans section choisie, rien n'est écrit`, async () => {
      const setup = fakeFirebase(docs({ role }));
      await expect(reactivate(setup, "admin")).rejects.toMatchObject({ statusCode: 400, message: SECTIONS_REQUIRED_MESSAGE });
      await expect(reactivate(setup, "admin", { sectionIds: [] })).rejects.toMatchObject({ statusCode: 400 });
      expect(setup.writes).toHaveLength(0);
      expect(setup.authCalls).toHaveLength(0);
    });
  }

  it("Caissier sans section : réactivé avec la section choisie, enregistrée sur le compte", async () => {
    const setup = fakeFirebase(docs({ role: "cashier" }));
    const result = await reactivate(setup, "admin", { sectionIds: ["Primaire", "Secondaire"] });
    expect(result.user).toMatchObject({ status: "active", active: true, section: "Primaire", sectionIds: ["Primaire", "Secondaire"] });
    expect(setup.writes.find((write) => write.path === "users/p1")?.data).toMatchObject({ status: "active", section: "Primaire", sectionIds: ["Primaire", "Secondaire"] });
  });

  it("section inconnue ou hors de l'école : refusée", async () => {
    await expect(reactivate(fakeFirebase(docs({ role: "cashier" })), "admin", { sectionIds: ["Lycée"] })).rejects.toMatchObject({ statusCode: 400 });
    const primaireOnly = { ...docs({ role: "cashier" }), "schools/s1": { schoolType: "Primaire uniquement", activeSchoolYearId: "y1" } };
    await expect(reactivate(fakeFirebase(primaireOnly), "admin", { sectionIds: ["Secondaire"] })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un Directeur (même de toute l'école) ne donne pas de section : refusé", async () => {
    const setup = fakeFirebase(docs({ role: "teacher" }));
    await expect(reactivate(setup, "dir", { sectionIds: ["Primaire"] })).rejects.toMatchObject({ statusCode: 403 });
    expect(setup.writes).toHaveLength(0);
  });

  it("compte qui a déjà une section (ancien champ « section » compris) : réactivation inchangée, sections gardées", async () => {
    for (const target of [{ role: "cashier", sectionIds: ["CTEB"] }, { role: "secretary", section: "Maternelle" }]) {
      const setup = fakeFirebase(docs(target));
      const result = await reactivate(setup, "admin");
      expect(result.user).toMatchObject({ status: "active" });
      expect(setup.writes.find((write) => write.path === "users/p1")?.data).not.toHaveProperty("sectionIds");
    }
  });

  it("l'écran demande la section au moment de réactiver et l'envoie", () => {
    const source = readFileSync("src/modules/menu/PersonnelDrawerContent.tsx", "utf8");
    expect(source).toContain("Ce compte n'a aucune section. Choisissez sa section avant de le réactiver.");
    expect(source).toContain("...(reactivationNeedsSections ? { sectionIds: reactivationSections } : {})");
  });
});

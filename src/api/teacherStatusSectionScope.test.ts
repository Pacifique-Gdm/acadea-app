import { describe, expect, it } from "vitest";
import { assertStudyDirectorSections, assertStudyDirectorTeacherStatusScope, managePersonnel } from "../../api/provision-school-account.js";
import { NO_SECTION_ASSIGNED_MESSAGE } from "../utils/sectionRoles";

// 14/12/2026 (oui de Pacifique) : Directeurs et Préfet n'archivent et ne réactivent que les enseignants de leurs sections.
const refused = (run: () => void) => { try { run(); return 0; } catch (error) { return (error as { statusCode?: number }).statusCode ?? -1; } };
const mixte = { schoolType: "Mixte" };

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
    getUser: async () => { authCalls.push("getUser"); return { disabled: false, customClaims: { role: "teacher", schoolId: "s1" } }; },
    updateUser: async () => { authCalls.push("updateUser"); },
    revokeRefreshTokens: async () => { authCalls.push("revokeRefreshTokens"); },
    setCustomUserClaims: async () => { authCalls.push("setCustomUserClaims"); },
  };
  return { db, auth, writes, authCalls };
}

const docs = (director: Record<string, unknown>, teacher: Record<string, unknown>) => ({
  "schools/s1": { schoolType: "Mixte", activeSchoolYearId: "y1" },
  "users/dir1": { role: "study_director", schoolId: "s1", status: "active", ...director },
  "users/t1": { role: "teacher", schoolId: "s1", status: "active", active: true, name: "Enseignant", ...teacher },
});
const run = (setup: ReturnType<typeof fakeFirebase>, action: "archive-personnel" | "reactivate-personnel") =>
  managePersonnel({ auth: setup.auth, db: setup.db, caller: { uid: "dir1", role: "study_director", schoolId: "s1" }, body: { schoolId: "s1", personnelId: "t1" }, action });

describe("Enseignants limités aux sections des Directeurs et du Préfet — archiver et réactiver", () => {
  it("accepte un enseignant de ses sections, refuse un enseignant hors de ses sections", () => {
    expect(refused(() => assertStudyDirectorTeacherStatusScope({ sectionIds: ["Primaire"] }, mixte, ["Primaire"]))).toBe(0);
    expect(refused(() => assertStudyDirectorTeacherStatusScope({ sectionIds: ["Primaire"] }, mixte, ["Secondaire"]))).toBe(403);
    expect(refused(() => assertStudyDirectorTeacherStatusScope({ section: "Maternelle" }, mixte, ["Maternelle"]))).toBe(0);
  });

  it("Directeur à 2 sections : accepte ses 2 sections, refuse un enseignant qui a aussi une autre section", () => {
    const director = { sectionIds: ["Maternelle", "Primaire"] };
    expect(refused(() => assertStudyDirectorTeacherStatusScope(director, mixte, ["Primaire"]))).toBe(0);
    expect(refused(() => assertStudyDirectorTeacherStatusScope(director, mixte, ["Maternelle", "Primaire"]))).toBe(0);
    expect(refused(() => assertStudyDirectorTeacherStatusScope(director, mixte, ["Primaire", "Secondaire"]))).toBe(403);
  });

  it("un enseignant sans section est réservé à un compte qui couvre toute l'école", () => {
    expect(refused(() => assertStudyDirectorTeacherStatusScope({ sectionIds: ["Primaire"] }, mixte, []))).toBe(403);
    expect(refused(() => assertStudyDirectorTeacherStatusScope({ sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] }, mixte, []))).toBe(0);
  });

  it("Préfet qui couvre toutes les sections de l'école : toute l'école", () => {
    const prefect = { sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] };
    expect(refused(() => assertStudyDirectorTeacherStatusScope(prefect, mixte, ["Secondaire"]))).toBe(0);
    // École « Primaire uniquement » : la seule section de l'école suffit pour couvrir toute l'école.
    expect(refused(() => assertStudyDirectorTeacherStatusScope({ sectionIds: ["Primaire"] }, { schoolType: "Primaire uniquement" }, []))).toBe(0);
  });

  it("refuse d'archiver hors section avant toute écriture et sans toucher au compte de connexion", async () => {
    const setup = fakeFirebase(docs({ sectionIds: ["Primaire"] }, { sectionIds: ["Secondaire"], section: "Secondaire" }));
    await expect(run(setup, "archive-personnel")).rejects.toMatchObject({ statusCode: 403, message: "Vous pouvez archiver ou réactiver un enseignant uniquement dans vos sections." });
    expect(setup.writes).toHaveLength(0);
    expect(setup.authCalls).toHaveLength(0);
  });

  it("refuse de réactiver hors section avant toute écriture", async () => {
    const setup = fakeFirebase(docs({ sectionIds: ["Primaire"] }, { sectionIds: ["Secondaire"], status: "inactive", active: false }));
    await expect(run(setup, "reactivate-personnel")).rejects.toMatchObject({ statusCode: 403 });
    expect(setup.writes).toHaveLength(0);
    expect(setup.authCalls).toHaveLength(0);
  });

  it("archive un enseignant de sa section", async () => {
    const setup = fakeFirebase(docs({ sectionIds: ["Primaire"] }, { sectionIds: ["Primaire"], section: "Primaire" }));
    const result = await run(setup, "archive-personnel");
    expect(result.user).toMatchObject({ status: "inactive", active: false });
    expect(setup.writes.find((write) => write.path === "users/t1")?.data).toMatchObject({ status: "inactive", active: false, archivedBy: "dir1" });
  });

  it("le Préfet de toutes les sections archive un enseignant de n'importe quelle section", async () => {
    const setup = fakeFirebase(docs({ sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] }, { sectionIds: ["Secondaire"] }));
    const result = await run(setup, "archive-personnel");
    expect(result.user).toMatchObject({ status: "inactive" });
  });
  // 14/12/2026 (oui de Pacifique, « Oui, ferme-le ») : un compte de Direction sans section n'agit sur aucun enseignant.
  it("compte de Direction sans section : créer, modifier, archiver et réactiver refusés", () => {
    for (const director of [{ role: "study_director" }, { role: "study_director", sectionIds: [] }, { role: "study_director", section: "" }]) {
      expect(refused(() => assertStudyDirectorSections(director, ["Primaire"]))).toBe(403);
      expect(refused(() => assertStudyDirectorSections(director, ["Primaire"], ["Primaire"]))).toBe(403);
      expect(refused(() => assertStudyDirectorTeacherStatusScope(director, mixte, ["Primaire"]))).toBe(403);
      expect(refused(() => assertStudyDirectorTeacherStatusScope(director, mixte, []))).toBe(403);
    }
  });

  it("compte de Direction sans section : archiver et réactiver refusés avant toute écriture, avec le message clair", async () => {
    for (const action of ["archive-personnel", "reactivate-personnel"] as const) {
      const setup = fakeFirebase(docs({ sectionIds: [] }, { sectionIds: ["Primaire"], ...(action === "reactivate-personnel" ? { status: "inactive", active: false } : {}) }));
      await expect(run(setup, action)).rejects.toMatchObject({ statusCode: 403, message: NO_SECTION_ASSIGNED_MESSAGE });
      expect(setup.writes).toHaveLength(0);
      expect(setup.authCalls).toHaveLength(0);
    }
  });
});

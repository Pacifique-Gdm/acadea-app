import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 23/12/2026 (Pacifique, « Sexe obligatoire ») : serveur d'inscription du personnel.
// - création d'une fiche sans compte sans sexe : refusée, rien n'est écrit (comptes : personnelSexAtCreation.test.ts) ;
// - modification avec un sexe nouveau qui n'est ni Masculin ni Féminin : refusée, rien n'est écrit ;
// - modification sans sexe envoyé (138 anciens comptes) : sections, téléphone… s'enregistrent sans sexe inventé ;
// - sexe choisi : la marque « sexe à vérifier » disparaît ; parents compris à la création (26/12/2026).

const harness = vi.hoisted(() => ({
  createUser: vi.fn(async () => ({ uid: "nouveau" })),
  writes: [] as Array<{ path: string; data: Record<string, unknown> }>,
}));

vi.mock("../../api/_lib/firebaseAdmin.js", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  initAdmin: () => ({
    auth: { createUser: harness.createUser, getUser: async () => ({}), updateUser: async () => undefined, setCustomUserClaims: async () => undefined },
    db: {
      doc: (path: string) => ({ path, id: path.split("/").pop(), get: async () => ({ exists: false, data: () => undefined }), set: async (data: Record<string, unknown>) => { harness.writes.push({ path, data }); } }),
      collection: (name: string) => ({ doc: (id = "auto") => ({ path: `${name}/${id}`, id }), where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }), get: async () => ({ empty: true, docs: [] }) }) }),
      runTransaction: async () => { throw new Error("aucune écriture attendue"); },
    },
  }),
}));
vi.mock("../../api/_lib/activeUser.js", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  verifyActorIdToken: async () => ({ uid: "admin1", role: "school_admin", schoolId: "s1" }),
  requireActiveApiUser: async () => undefined,
}));
vi.mock("../../api/_lib/rateLimit.js", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  enforceApiRateLimit: async () => undefined,
}));

const { managePersonnel, createServicePersonnel } = await import("../../api/provision-school-account.js");
const MESSAGE = "Le Sexe est obligatoire : choisissez Masculin ou Féminin.";

function personnelDb(target: Record<string, unknown>, profile?: Record<string, unknown>) {
  const docs: Record<string, Record<string, unknown>> = {
    "schools/s1": { schoolType: "Mixte", educationLevels: ["Primaire", "Secondaire"], status: "active" },
    "users/admin1": { role: "school_admin", schoolId: "s1", status: "active" },
    "users/c1": target,
    ...(profile ? { "personnelProfiles/c1": profile } : {}),
  };
  const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
  const ref = (path: string) => ({ id: path.split("/").pop(), path, get: async () => ({ exists: path in docs, data: () => docs[path] }) });
  const db = {
    doc: ref,
    collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id ?? "auto"}`), where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }), get: async () => ({ empty: true, docs: [] }) }) }),
    runTransaction: async (run: (transaction: unknown) => Promise<unknown>) => run({
      get: (target: { get: () => Promise<unknown> }) => target.get(),
      set: (target: { path: string }, data: Record<string, unknown>) => writes.push({ path: target.path, data }),
      update: (target: { path: string }, data: Record<string, unknown>) => writes.push({ path: target.path, data }),
      create: (target: { path: string }, data: Record<string, unknown>) => writes.push({ path: target.path, data }),
    }),
  };
  const auth = { getUser: async () => ({ displayName: "Kabeya Jean", email: "kabeya@ecole.cd" }), updateUser: async () => undefined };
  return { db, auth, writes };
}
const teacher = { role: "teacher", schoolId: "s1", status: "active", sectionIds: ["Primaire"], section: "Primaire", name: "Kabeya Jean", email: "kabeya@ecole.cd" };
const updateBody = (profile: Record<string, unknown>, sectionIds = ["Primaire"]) => ({ schoolId: "s1", personnelId: "c1", name: "Kabeya Jean", phone: "0990000000", email: "kabeya@ecole.cd", section: sectionIds[0], sectionIds, profile });
const admin = { uid: "admin1", role: "school_admin", schoolId: "s1" };

describe("personnel : sexe obligatoire au serveur", () => {
  beforeEach(() => { harness.createUser.mockClear(); harness.writes.length = 0; });

  it("création d'une fiche sans compte sans sexe : refusée, rien n'est écrit", async () => {
    const { db, writes } = personnelDb(teacher);
    await expect(createServicePersonnel({ db, caller: admin, body: { action: "create-service-personnel", schoolId: "s1", name: "Vigile Fictif", phone: "+243812345678", jobTitle: "Vigile" } }))
      .rejects.toMatchObject({ statusCode: 400, message: MESSAGE });
    expect(writes).toHaveLength(0);
  });

  it("modification avec un nouveau sexe « Autre » : refusée, rien n'est écrit", async () => {
    const { db, auth, writes } = personnelDb(teacher);
    await expect(managePersonnel({ auth, db, caller: admin, body: updateBody({ gender: "Autre" }), action: "update-personnel" }))
      .rejects.toMatchObject({ statusCode: 400, message: MESSAGE });
    expect(writes).toHaveLength(0);
  });

  it("compte encore sans sexe : les sections changent sans sexe envoyé, aucun sexe inventé", async () => {
    const { db, auth, writes } = personnelDb(teacher);
    const result = await managePersonnel({ auth, db, caller: admin, body: updateBody({}, ["Secondaire"]), action: "update-personnel" });
    expect(result.user.sectionIds).toEqual(["Secondaire"]);
    const user = writes.find((write) => write.path === "users/c1")!.data;
    expect(user.gender).toBeUndefined();
    expect("sexToVerify" in user).toBe(false);
  });

  it("fiche « sexe à vérifier » : sans choix, la marque reste ; avec un choix, elle disparaît", async () => {
    const marked = { ...teacher, gender: "M", sexToVerify: true };
    const markedProfile = { gender: "M", sexToVerify: true, matricule: "PER-000001" };
    const kept = personnelDb(marked, markedProfile);
    await managePersonnel({ auth: kept.auth, db: kept.db, caller: admin, body: updateBody({}), action: "update-personnel" });
    expect(kept.writes.find((write) => write.path === "personnelProfiles/c1")!.data).toMatchObject({ gender: "M", sexToVerify: true });
    const chosen = personnelDb(marked, markedProfile);
    await managePersonnel({ auth: chosen.auth, db: chosen.db, caller: admin, body: updateBody({ gender: "F", lastName: "Kabeya", firstName: "Jean" }), action: "update-personnel" });
    const user = chosen.writes.find((write) => write.path === "users/c1")!.data;
    expect(user.gender).toBe("F");
    expect(user.sexToVerify).toBeDefined(); // FieldValue.delete() : la marque est effacée
    expect(chosen.writes.find((write) => write.path === "personnelProfiles/c1")!.data.sexToVerify).toBeUndefined();
  });

  it("création : parents compris ; archivage, réactivation, photo et paie ne regardent jamais le sexe", () => {
    const server = readFileSync("api/provision-school-account.js", "utf8");
    expect(server).toContain('const newAccountGenderProblem = personnelGenderProblem(nameFields.gender);');
    const serviceArchive = server.slice(server.indexOf('  if (action !== "update-personnel") {'), server.indexOf("authStatus: \"not-applicable\" };"));
    const accountArchive = server.slice(server.lastIndexOf('  const archive = action === "archive-personnel";'));
    expect(serviceArchive.length).toBeGreaterThan(100);
    expect(serviceArchive).not.toContain("personnelGenderProblem");
    expect(accountArchive.slice(0, accountArchive.indexOf("\nexport "))).not.toContain("personnelGenderProblem");
    for (const path of ["api/_lib/personnelPayroll.js", "api/_lib/personnelPhoto.js"]) {
      try { expect(readFileSync(path, "utf8"), path).not.toContain("personnelGenderProblem"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
  });
});

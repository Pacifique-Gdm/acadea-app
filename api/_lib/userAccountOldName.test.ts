import { describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "horodatage-serveur", delete: () => "EFFACER" } }));

import { readFileSync } from "node:fs";
import { personNameEditProblem } from "./personName.js";
import { readUserAccount, updateUserAccount } from "./userAccountAdmin.js";

// 24/12/2026 (Pacifique) : ancien compte dont le nom complet est dans la seule case « Nom » : le sexe ou le téléphone
// s'enregistrent toujours ; un nom modifié suit la règle complète. Noms fictifs.
type Row = Record<string, unknown>;
function setup(user: Row, profile?: Row) {
  const store = new Map<string, Row>([["users/ancien", { schoolId: "ecole", role: "teacher", name: "Mbuyi Wa Aline", email: "ancien@ecole.app", phone: "+243990000001", ...user }], ["schools/ecole", {}]]);
  if (profile) store.set("personnelProfiles/ancien", profile);
  const writes: { path: string; data: Row }[] = [];
  const snapshot = (path: string) => ({ exists: store.has(path), data: () => store.get(path) });
  const ref = (path: string) => ({ path, id: path.split("/").pop(), get: async () => snapshot(path) });
  const query = { where: () => query, limit: () => query, get: async () => ({ docs: [] }), doc: () => ref("auditLogs/auto") };
  const db = { doc: ref, collection: () => query, runTransaction: async (run: (tx: unknown) => Promise<unknown>) => run({
    get: async (target: { path: string }) => snapshot(target.path),
    update: (target: { path: string }, data: Row) => writes.push({ path: target.path, data }),
    create: (target: { path: string }, data: Row) => writes.push({ path: target.path, data }),
  }) };
  const auth = { getUser: async () => ({ displayName: "Mbuyi Wa Aline", email: "ancien@ecole.app" }), updateUser: vi.fn() };
  const save = async (change: Row) => {
    const opened = await readUserAccount(db as never, "ancien");
    return updateUserAccount({ auth, db, caller: { uid: "super", role: "super_admin", name: "Super admin" }, body: { action: "update-user-account", userId: "ancien", email: "ancien@ecole.app", nameParts: opened.nameParts, ...change } } as never);
  };
  return { save, auth, written: (path: string) => writes.find((write) => write.path === path)?.data };
}

describe("ancien compte avec le nom dans une seule case", () => {
  it("le sexe seul s'enregistre ; aucune case du nom n'est inventée ni réécrite", async () => {
    const { save, auth, written } = setup({ sexToVerify: true });
    expect(await save({ gender: "F" })).toMatchObject({ changes: "sexe" });
    expect(written("users/ancien")).toMatchObject({ name: "Mbuyi Wa Aline", gender: "F", sexToVerify: "EFFACER" });
    for (const key of ["lastName", "middleName", "firstName"]) expect(written("users/ancien")).not.toHaveProperty(key);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("le téléphone seul s'enregistre, sans sexe inventé", async () => {
    const { save, written } = setup({});
    expect(await save({ phone: "+243990000002" })).toMatchObject({ changes: "téléphone" });
    expect(written("users/ancien")).toMatchObject({ phone: "+243990000002" });
    expect(written("users/ancien")).not.toHaveProperty("gender");
  });

  it("fiche du personnel avec « Nom » seul rempli : le sexe s'enregistre aussi", async () => {
    const { save, written } = setup({}, { lastName: "Mbuyi Wa Aline", middleName: "", firstName: "" });
    await save({ gender: "M" });
    expect(written("personnelProfiles/ancien")).toMatchObject({ gender: "M", lastName: "Mbuyi Wa Aline" });
  });

  it("nom modifié : la règle complète reste exigée ; nom vide et sexe inconnu toujours refusés", async () => {
    const { save, written } = setup({});
    await expect(save({ nameParts: { lastName: "Mbuyi", middleName: "", firstName: "" }, gender: "F" })).rejects.toMatchObject({ statusCode: 400, message: "Le Post-nom ou le Prénom est obligatoire." });
    await expect(save({ nameParts: { lastName: "", middleName: "", firstName: "" }, gender: "F" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(save({ gender: "X" })).rejects.toMatchObject({ statusCode: 400 });
    expect(written("users/ancien")).toBeUndefined();
    await save({ nameParts: { lastName: "Mbuyi", middleName: "Wa", firstName: "Aline" }, gender: "F" });
    expect(written("users/ancien")).toMatchObject({ lastName: "Mbuyi", middleName: "Wa", firstName: "Aline", gender: "F" });
    expect(personNameEditProblem({ lastName: "", middleName: "", firstName: "" }, { lastName: "", middleName: "", firstName: "" }, "M")).toBe("Le Nom est obligatoire.");
  });

  it("écrans : la raison d'un bouton gris est écrite, et l'ancien nom est expliqué", () => {
    const drawer = readFileSync("src/components/account/UserAccountDrawer.tsx", "utf8");
    expect(drawer).toContain("data-user-account-blocked");
    for (const file of ["src/components/account/UserAccountDrawer.tsx", "src/modules/menu/PersonnelDrawerContent.tsx"]) expect(readFileSync(file, "utf8")).toContain("{OLD_NAME_MESSAGE}</Notice>");
  });
});

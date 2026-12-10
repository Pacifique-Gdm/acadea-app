// 9/12/2026 (oui de Pacifique) : chacun ne peut plus modifier lui-même son nom ni son adresse de connexion dans sa
// fiche `users`. Seul le serveur (Super admin) et l'Administrateur (fiche du personnel, par le serveur) les changent.
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let env: RulesTestEnvironment;
const seed = (path: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

beforeAll(async () => { env = await initializeTestEnvironment({ projectId: "demo-own-account-identity", firestore: { rules: readFileSync("firestore.rules", "utf8") } }); }, 30_000);
beforeEach(async () => {
  await env.clearFirestore();
  await seed("schools/school-a", { id: "school-a", status: "active" });
  await seed("users/cashier", { id: "cashier", schoolId: "school-a", role: "cashier", status: "active", active: true, name: "Caissier A", email: "caisse@ecole-a.acadea.app", phone: "+243000000001" });
  await seed("users/parent", { id: "parent", schoolId: "school-a", role: "parent", parentId: "parent-a", status: "active", active: true, name: "Parent A", email: "parent@ecole-a.acadea.app" });
  await seed("users/super", { id: "super", role: "super_admin", status: "active", name: "Super", email: "super@acadea.app" });
});
afterAll(() => env.cleanup(), 30_000);

describe("nom et adresse de connexion de sa propre fiche", () => {
  const cases = [
    ["caissier", "cashier", { role: "cashier", schoolId: "school-a" }],
    ["parent", "parent", { role: "parent", schoolId: "school-a", parentId: "parent-a" }],
    ["Super admin", "super", { role: "super_admin" }],
  ] as const;
  for (const [label, uid, token] of cases) {
    it(`${label} : refuse de changer son nom ou son adresse`, async () => {
      const db = env.authenticatedContext(uid, token).firestore();
      await assertFails(updateDoc(doc(db, "users", uid), { name: "Autre nom" }));
      await assertFails(updateDoc(doc(db, "users", uid), { email: "autre@acadea.app" }));
    });
  }

  it("garde les autres champs personnels modifiables (téléphone)", async () => {
    const db = env.authenticatedContext("cashier", { role: "cashier", schoolId: "school-a" }).firestore();
    await assertSucceeds(updateDoc(doc(db, "users", "cashier"), { phone: "+243000000002" }));
  });

  it("refuse toujours de modifier la fiche d'un autre compte", async () => {
    const db = env.authenticatedContext("cashier", { role: "cashier", schoolId: "school-a" }).firestore();
    await assertFails(updateDoc(doc(db, "users", "parent"), { phone: "+243000000003" }));
  });
});

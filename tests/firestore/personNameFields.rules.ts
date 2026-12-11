// 10/12/2026 (tableau validé par Pacifique) : Nom, Post-nom, Prénom et Sexe sont enregistrés par le serveur sur les
// comptes `users`. Comme le nom et l'adresse (9/12), personne ne peut les changer lui-même dans sa propre fiche.
// ACADEA_RULES_FILE permet de lancer le même essai sur le fichier proposé pour la production.
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let env: RulesTestEnvironment;
const seed = (path: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
const auth = (uid: string, role: string, schoolId = "school-a") => env.authenticatedContext(uid, { role, ...(role === "super_admin" ? {} : { schoolId }) }).firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-person-name-fields", firestore: { rules: readFileSync(process.env.ACADEA_RULES_FILE || "firestore.rules", "utf8") } });
}, 30_000);
beforeEach(async () => {
  await env.clearFirestore();
  for (const school of ["a", "b"]) {
    await seed(`schools/school-${school}`, { id: `school-${school}`, name: `École ${school}`, status: "active" });
    await seed(`schoolYears/year-${school}`, { id: `year-${school}`, schoolId: `school-${school}`, status: "active" });
    await seed(`students/student-${school}`, { id: `student-${school}`, schoolId: `school-${school}`, schoolYearId: `year-${school}`, status: "active", section: "secondaire" });
    await seed(`parents/parent-${school}`, { id: `parent-${school}`, schoolId: `school-${school}`, schoolYearId: `year-${school}`, status: "active", userId: `parent-user-${school}`, fullName: "Bembo Lyly", lastName: "Bembo", middleName: "", firstName: "Lyly", gender: "F", phone: "0991111111", email: `lylybembo@ecole-${school}.com`, address: "", studentIds: [] });
    await seed(`users/secretary-${school}`, { id: `secretary-${school}`, role: "secretary", schoolId: `school-${school}`, status: "active", name: "Secrétariat" });
  }
  await seed("users/cashier", { id: "cashier", schoolId: "school-a", role: "cashier", status: "active", active: true, name: "Kabeya Jean", lastName: "Kabeya", middleName: "", firstName: "Jean", gender: "M", phone: "+243000000001" });
  await seed("users/parent-user-a", { id: "parent-user-a", schoolId: "school-a", role: "parent", parentId: "parent-a", status: "active", active: true, name: "Bembo Lyly", lastName: "Bembo", firstName: "Lyly", gender: "F" });
  await seed("users/super", { id: "super", role: "super_admin", status: "active", name: "Super" });
  await seed("payments/payment-a", { id: "payment-a", schoolId: "school-a", schoolYearId: "year-a", amount: 10 });
}, 60_000);
afterAll(() => env.cleanup(), 30_000);

describe("Nom, Post-nom, Prénom et Sexe de sa propre fiche", () => {
  const cases = [["caissier", "cashier", "cashier"], ["parent", "parent-user-a", "parent"], ["Super admin", "super", "super_admin"]] as const;
  for (const [label, uid, role] of cases) {
    it(`${label} : refuse de changer lui-même lastName, middleName, firstName ou gender`, async () => {
      const db = auth(uid, role);
      for (const field of ["lastName", "middleName", "firstName", "gender"]) await assertFails(updateDoc(doc(db, "users", uid), { [field]: "X" }));
    }, 60_000);
  }

  it("garde le téléphone modifiable par la personne elle-même", async () => {
    await assertSucceeds(updateDoc(doc(auth("cashier", "cashier"), "users", "cashier"), { phone: "+243000000002" }));
  }, 60_000);
});

describe("fiche parent avec les nouvelles cases (le nom passe par le serveur)", () => {
  it("le Secrétariat lie toujours un élève à un parent qui a les nouvelles cases", async () => {
    await assertSucceeds(updateDoc(doc(auth("secretary-a", "secretary"), "parents", "parent-a"), { studentIds: ["student-a"] }));
  }, 60_000);

  it("le Secrétariat ne réécrit pas lui-même le nom ou le sexe depuis l'appareil (seul le serveur le fait)", async () => {
    await assertFails(updateDoc(doc(auth("secretary-a", "secretary"), "parents", "parent-a"), { lastName: "Autre" }));
    await assertFails(updateDoc(doc(auth("secretary-a", "secretary"), "parents", "parent-a"), { gender: "M" }));
  }, 60_000);

  it("une autre école est refusée", async () => {
    await assertFails(getDoc(doc(auth("secretary-b", "secretary", "school-b"), "parents", "parent-a")));
    await assertFails(updateDoc(doc(auth("secretary-b", "secretary", "school-b"), "parents", "parent-a"), { studentIds: ["student-a"] }));
  }, 60_000);

  it("le Super admin ne lit toujours aucune donnée financière", async () => {
    await assertFails(getDoc(doc(auth("super", "super_admin"), "payments", "payment-a")));
  }, 60_000);
});

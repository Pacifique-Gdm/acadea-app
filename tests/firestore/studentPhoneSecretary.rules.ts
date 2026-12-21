import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

// 21/12/2026 (oui de Pacifique) : plus de téléphone d'élève. Le Secrétaire ne peut plus
// modifier le téléphone d'une fiche élève ; il garde le sexe, la date de naissance, l'adresse,
// la photo et le parent. Le téléphone des parents ne bouge pas.
const projectId = "demo-acadea-student-phone-secretary";
const school = "school-a";
const year = "year-a";
let environment: RulesTestEnvironment;

const secretary = () => environment.authenticatedContext("secretary-a", { role: "secretary", schoolId: school }).firestore();
async function seed(path: string, data: Record<string, unknown>) {
  await environment.withSecurityRulesDisabled(async (context) => setDoc(doc(context.firestore(), path), data));
}

beforeAll(async () => {
  environment = await initializeTestEnvironment({ projectId, firestore: { rules: readFileSync("firestore.rules", "utf8") } });
}, 30000);

beforeEach(async () => {
  await environment.clearFirestore();
  await seed(`schools/${school}`, { id: school, name: "École A", status: "active", activeSchoolYearId: year });
  await seed(`schoolYears/${year}`, { id: year, schoolId: school, status: "active" });
  await seed("users/secretary-a", { id: "secretary-a", role: "secretary", schoolId: school, status: "active", activeSchoolYearId: year });
  await seed("students/eleve", { id: "eleve", schoolId: school, schoolYearId: year, status: "ACTIVE", nom: "A", postnom: "B", prenom: "C",
    className: "1ère Primaire", section: "Primaire", sexe: "M", birthDate: "2015-01-01", address: "Ancienne adresse", photoUrl: "", parentId: "parent-a" });
  await seed("students/ancien-numero", { id: "ancien-numero", schoolId: school, schoolYearId: year, status: "ACTIVE", nom: "D", postnom: "E", prenom: "F",
    className: "1ère Primaire", section: "Primaire", address: "", phone: "0990000000" });
  await seed("parents/parent-a", { id: "parent-a", schoolId: school, schoolYearId: year, status: "active", fullName: "Parent A",
    phone: "0991111111", email: "parent@ecole-a.com", address: "", studentIds: ["eleve"] });
});

afterAll(async () => { await environment?.cleanup(); });

describe("téléphone de l'élève : le Secrétaire ne peut plus le modifier", () => {
  it("ajouter un téléphone à un élève est refusé", async () => {
    await assertFails(updateDoc(doc(secretary(), "students/eleve"), { phone: "0990000000" }));
  });
  it("changer ou vider un ancien numéro est refusé", async () => {
    await assertFails(updateDoc(doc(secretary(), "students/ancien-numero"), { phone: "0992222222" }));
    await assertFails(updateDoc(doc(secretary(), "students/ancien-numero"), { phone: "" }));
  });
  it("le téléphone glissé avec un champ permis est refusé aussi", async () => {
    await assertFails(updateDoc(doc(secretary(), "students/eleve"), { address: "Nouvelle adresse", phone: "0990000000" }));
  });
  it("sexe, date de naissance, adresse, photo et parent restent modifiables", async () => {
    await assertSucceeds(updateDoc(doc(secretary(), "students/eleve"), { sexe: "F" }));
    await assertSucceeds(updateDoc(doc(secretary(), "students/eleve"), { birthDate: "2014-05-05" }));
    await assertSucceeds(updateDoc(doc(secretary(), "students/eleve"), { address: "Nouvelle adresse" }));
    await assertSucceeds(updateDoc(doc(secretary(), "students/eleve"), { photoUrl: "https://exemple.invalid/photo.jpg" }));
    await assertSucceeds(updateDoc(doc(secretary(), "students/eleve"), { parentId: "parent-b", updatedAt: "2026-12-21" }));
  });
  it("un élève qui a un ancien numéro reste modifiable pour le reste (le numéro n'est pas effacé)", async () => {
    await assertSucceeds(updateDoc(doc(secretary(), "students/ancien-numero"), { address: "Kinshasa" }));
  });
  it("le téléphone du parent reste modifiable par le Secrétaire (règle des parents inchangée)", async () => {
    await assertSucceeds(updateDoc(doc(secretary(), "parents/parent-a"), { phone: "0993333333", updatedAt: "2026-12-21" }));
  });
});

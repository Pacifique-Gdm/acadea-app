import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// 14/12/2026 (oui de Pacifique) : Directeurs et Préfet ne lisent que les comptes et fiches des enseignants de leurs sections.
let env: RulesTestEnvironment;
const seed = (path: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
const as = (uid: string, role = "study_director") => env.authenticatedContext(uid, { role, schoolId: "school-a" }).firestore();
const teachers = ["t-primaire", "t-secondaire", "t-maternelle-ancien", "t-deux", "t-sans-section"];

beforeAll(async () => { env = await initializeTestEnvironment({ projectId: "demo-teacher-accounts-sections", firestore: { rules: readFileSync("firestore.rules", "utf8") } }); }, 30_000);
beforeEach(async () => {
  await env.clearFirestore();
  await seed("schools/school-a", { schoolType: "Mixte", status: "active" });
  await seed("users/dir-1", { schoolId: "school-a", role: "study_director", status: "active", sectionIds: ["Primaire"] });
  await seed("users/dir-2", { schoolId: "school-a", role: "study_director", status: "active", sectionIds: ["Maternelle", "Primaire"] });
  await seed("users/prefet", { schoolId: "school-a", role: "study_director", status: "active", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  await seed("users/dir-sans", { schoolId: "school-a", role: "study_director", status: "active", sectionIds: [] });
  await seed("users/admin", { schoolId: "school-a", role: "school_admin", status: "active" });
  await seed("users/t-primaire", { schoolId: "school-a", role: "teacher", sectionIds: ["Primaire"], section: "Primaire", phone: "+243000000001" });
  await seed("users/t-secondaire", { schoolId: "school-a", role: "teacher", sectionIds: ["Secondaire"], section: "Secondaire", phone: "+243000000002" });
  await seed("users/t-maternelle-ancien", { schoolId: "school-a", role: "teacher", section: "Maternelle" });
  await seed("users/t-deux", { schoolId: "school-a", role: "teacher", sectionIds: ["Primaire", "Secondaire"], section: "Primaire" });
  await seed("users/t-sans-section", { schoolId: "school-a", role: "teacher" });
  await seed("users/t-autre-ecole", { schoolId: "school-b", role: "teacher", sectionIds: ["Primaire"] });
  for (const id of teachers) await seed(`personnelProfiles/${id}`, { schoolId: "school-a", personnelId: id, matricule: `PER-${id}` });
});
afterAll(() => env.cleanup(), 30_000);

async function readable(uid: string, role = "study_director") {
  const visible: string[] = [];
  for (const id of teachers) {
    try { await getDoc(doc(as(uid, role), "users", id)); visible.push(id); } catch { /* refusé */ }
  }
  return visible;
}

describe("comptes enseignants (users) — sections des Directeurs et du Préfet", () => {
  it("Directeur à 1 section : seulement les enseignants de sa section", async () => {
    expect(await readable("dir-1")).toEqual(["t-primaire", "t-deux", "t-sans-section"]);
  });

  it("Directrice à 2 sections : ses 2 sections, ancien champ « section » compris", async () => {
    expect(await readable("dir-2")).toEqual(["t-primaire", "t-maternelle-ancien", "t-deux", "t-sans-section"]);
  });

  it("Préfet de toutes les sections : toute l'école, même un enseignant sans section", async () => {
    expect(await readable("prefet")).toEqual(teachers);
  });

  it("compte de Direction sans section : aucun enseignant", async () => {
    expect(await readable("dir-sans")).toEqual([]);
  });

  it("jamais un enseignant d'une autre école", async () => {
    await assertFails(getDoc(doc(as("prefet"), "users", "t-autre-ecole")));
  });

  it("Administrateur de l'école : inchangé", async () => {
    expect(await readable("admin", "school_admin")).toEqual(teachers);
  });

  it("liste de toute l'école : acceptée pour le Préfet et l'Administrateur, refusée pour un Directeur limité ou sans section", async () => {
    const all = (uid: string, role?: string) => getDocs(query(collection(as(uid, role), "users"), where("schoolId", "==", "school-a"), where("role", "==", "teacher")));
    expect((await assertSucceeds(all("prefet"))).size).toBe(5);
    expect((await assertSucceeds(all("admin", "school_admin"))).size).toBe(5);
    await assertFails(all("dir-1"));
    await assertFails(all("dir-sans"));
  });

  // Les deux lectures exactes des écrans (src/services/teacherAccounts.ts).
  const bySection = (uid: string, sections: string[]) => getDocs(query(collection(as(uid), "users"), where("schoolId", "==", "school-a"), where("role", "==", "teacher"), where("section", "in", sections)));
  const byList = (uid: string, sections: string[]) => getDocs(query(collection(as(uid), "users"), where("schoolId", "==", "school-a"), where("role", "==", "teacher"), where("sectionIds", "array-contains-any", sections)));
  const ids = (snapshot: { docs: Array<{ id: string }> }) => snapshot.docs.map((item) => item.id).sort();

  it("lectures des écrans : 1 section, les deux acceptées", async () => {
    expect(ids(await assertSucceeds(bySection("dir-1", ["Primaire"])))).toEqual(["t-deux", "t-primaire"]);
    expect(ids(await assertSucceeds(byList("dir-1", ["Primaire"])))).toEqual(["t-deux", "t-primaire"]);
  });

  it("lectures des écrans : 2 sections, l'enseignant ancien (seulement « section ») compris", async () => {
    expect(ids(await assertSucceeds(bySection("dir-2", ["Maternelle", "Primaire"])))).toEqual(["t-deux", "t-maternelle-ancien", "t-primaire"]);
    expect(ids(await assertSucceeds(byList("dir-2", ["Maternelle", "Primaire"])))).toEqual(["t-deux", "t-primaire"]);
  });

  it("enseignant de 2 sections vu par le Directeur de la seconde section (que la liste « sectionIds » connaît seule)", async () => {
    await seed("users/dir-sec", { schoolId: "school-a", role: "study_director", status: "active", sectionIds: ["Secondaire"] });
    expect(await readable("dir-sec")).toEqual(["t-secondaire", "t-deux", "t-sans-section"]);
    expect(ids(await assertSucceeds(byList("dir-sec", ["Secondaire"])))).toEqual(["t-deux", "t-secondaire"]);
  });

  it("Directeur ancien (seulement le champ « section ») : mêmes droits", async () => {
    await seed("users/dir-ancien", { schoolId: "school-a", role: "study_director", status: "active", section: "Primaire" });
    expect(await readable("dir-ancien")).toEqual(["t-primaire", "t-deux", "t-sans-section"]);
    await assertSucceeds(bySection("dir-ancien", ["Primaire"]));
    await assertSucceeds(byList("dir-ancien", ["Primaire"]));
  });

  it("jamais les sections d'un autre, ni une autre école, ni un autre rôle", async () => {
    await assertFails(bySection("dir-1", ["Secondaire"]));
    await assertFails(byList("dir-1", ["Primaire", "Secondaire"]));
    await assertFails(getDocs(query(collection(as("dir-1"), "users"), where("schoolId", "==", "school-b"), where("role", "==", "teacher"), where("section", "in", ["Primaire"]))));
    await assertFails(getDocs(query(collection(as("dir-1"), "users"), where("schoolId", "==", "school-a"), where("role", "==", "cashier"), where("section", "in", ["Primaire"]))));
    await assertFails(bySection("dir-sans", ["Primaire"]));
  });

  it("champs vides (« section » ou « sectionIds » à null) : l'autre champ suffit, jamais une erreur", async () => {
    await seed("users/t-liste-null", { schoolId: "school-a", role: "teacher", section: "Primaire", sectionIds: null });
    await seed("users/t-section-null", { schoolId: "school-a", role: "teacher", section: null, sectionIds: ["Primaire"] });
    await seed("users/t-liste-vide", { schoolId: "school-a", role: "teacher", section: "Primaire", sectionIds: [] });
    for (const id of ["t-liste-null", "t-section-null", "t-liste-vide"]) await assertSucceeds(getDoc(doc(as("dir-1"), "users", id)));
  });
});

describe("fiches administratives (personnelProfiles) — même règle", () => {
  it("Directeur à 1 section : fiche lue dans sa section, refusée hors section", async () => {
    await assertSucceeds(getDoc(doc(as("dir-1"), "personnelProfiles", "t-primaire")));
    await assertFails(getDoc(doc(as("dir-1"), "personnelProfiles", "t-secondaire")));
    await assertFails(getDoc(doc(as("dir-1"), "personnelProfiles", "t-sans-section")));
  });

  it("Préfet de toutes les sections : toutes les fiches ; sans section : aucune", async () => {
    await assertSucceeds(getDoc(doc(as("prefet"), "personnelProfiles", "t-secondaire")));
    await assertSucceeds(getDoc(doc(as("prefet"), "personnelProfiles", "t-sans-section")));
    await assertFails(getDoc(doc(as("dir-sans"), "personnelProfiles", "t-primaire")));
  });

  it("fiche pas encore créée : même règle sur le compte", async () => {
    await env.withSecurityRulesDisabled((context) => deleteDoc(doc(context.firestore(), "personnelProfiles", "t-secondaire")));
    await assertFails(getDoc(doc(as("dir-1"), "personnelProfiles", "t-secondaire")));
    await assertSucceeds(getDoc(doc(as("prefet"), "personnelProfiles", "t-secondaire")));
  });
});

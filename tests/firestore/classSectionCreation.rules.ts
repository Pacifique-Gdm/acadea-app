import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

// Section de la classe à la création (oui de Pacifique, 14/12/2026) :
// Maternelle, Primaire, CTEB ou Secondaire, valeur exacte. Les classes déjà enregistrées ne changent pas.
let env: RulesTestEnvironment;
const school = "school-a", year = "year-a", now = "2026-12-14T10:00:00.000Z";
const SECTIONS = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
const WRONG = ["primaire", "CETB", "Toutes", "", null, ["Primaire"], 1];
const context = (role: string, tenant = school) => env.authenticatedContext(`${role}-a`, { role, schoolId: tenant }).firestore();
const seed = (path: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), path), data));
const scope = { schoolId: school, schoolYearId: year };
const base = (id: string, role: string, extra: Record<string, unknown> = {}) => ({ id, ...scope, name: "2ème Primaire", active: true, createdBy: `${role}-a`, createdAt: now, updatedAt: now, ...extra });
const classId = (slug: string) => `${school}__${year}__${slug}`;
const create = (role: string, slug: string, extra: Record<string, unknown>) => setDoc(doc(context(role), "classes", classId(slug)), base(classId(slug), role, extra));

/** Classe d'option créée avec son affectation, son verrou et son titulaire (Directeur des études). */
function createOperational(extra: Record<string, unknown>) {
  const database = context("study_director");
  const optionId = "class-a::scientifique", group = "option--class-a%3A%3Ascientifique";
  const assignmentId = `${school}__${year}__teacher-a__subject-a__class-a__${group}`;
  const lockId = `${school}__${year}__subject-a__class-a__${group}`;
  const titularId = `${school}__${year}__${optionId}`;
  const scoped = { studentGroupKey: group, courseScope: "option", targetOptionIds: [optionId] };
  const batch = writeBatch(database);
  batch.set(doc(database, "classes", optionId), base(optionId, "study_director", { name: "4ème Scientifique", parentClassId: "class-a", classOptionKey: optionId, option: "Scientifique", ...extra }));
  batch.set(doc(database, "pedagogicalAssignments", assignmentId), { id: assignmentId, ...scope, teacherId: "teacher-a", subjectId: "subject-a", classId: "class-a", weeklyPeriods: 4, active: true, createdAt: now, updatedAt: now, createdBy: "study_director-a", updatedBy: "study_director-a", ...scoped, titularClassId: optionId });
  batch.set(doc(database, "pedagogicalAssignmentLocks", lockId), { id: lockId, ...scope, subjectId: "subject-a", classId: "class-a", teacherId: "teacher-a", assignmentId, updatedAt: now, updatedBy: "study_director-a", ...scoped });
  batch.set(doc(database, "classTitulars", titularId), { id: titularId, ...scope, classId: optionId, teacherId: "teacher-a", assignmentId, active: true, updatedAt: now, updatedBy: "study_director-a" });
  return batch.commit();
}

describe("Section à la création d'une classe — règles", () => {
  beforeAll(async () => {
    env = await initializeTestEnvironment({ projectId: "demo-class-section-creation", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
  }, 30000);
  beforeEach(async () => {
    await env.clearFirestore();
    await seed(`schools/${school}`, { id: school, status: "active" });
    await seed("schools/school-b", { id: "school-b", status: "active" });
    await seed(`schoolYears/${year}`, { id: year, schoolId: school, status: "active" });
    await seed("schoolYears/year-b", { id: "year-b", schoolId: "school-b", status: "active" });
    for (const role of ["secretary", "study_director", "school_admin", "cashier", "discipline_director"]) await seed(`users/${role}-a`, { id: `${role}-a`, role, schoolId: school, status: "active", active: true });
    await seed("teachers/teacher-a", { id: "teacher-a", ...scope, status: "active", createdBy: "study_director-a", createdAt: now });
    await seed("subjects/subject-a", { id: "subject-a", ...scope, name: "Chimie", active: true, createdBy: "study_director-a", createdAt: now });
    await seed("classes/class-a", { id: "class-a", ...scope, name: "4ème Humanité", active: true });
  });
  afterAll(async () => { await env?.cleanup(); });

  for (const role of ["secretary", "study_director", "school_admin"]) {
    it(`${role} : les quatre sections exactes sont acceptées`, async () => {
      for (const section of SECTIONS) await assertSucceeds(create(role, `bonne-${section.toLowerCase()}`, { section }));
    });
    it(`${role} : toute autre valeur est refusée`, async () => {
      for (const [index, section] of WRONG.entries()) await assertFails(create(role, `fausse-${index}`, { section }));
    });
    it(`${role} : la section ne donne aucun droit sur une autre école ou une autre année`, async () => {
      await assertFails(create(role, "autre-ecole", { section: "Primaire", schoolId: "school-b", schoolYearId: "year-b" }));
      await assertFails(create(role, "autre-annee", { section: "Primaire", schoolYearId: "year-b" }));
    });
  }

  it("étape 2 : sans section, la création est refusée à tous", async () => {
    for (const role of ["secretary", "study_director", "school_admin"]) await assertFails(create(role, "sans-section", {}));
    await assertFails(createOperational({}));
  });

  it("classe d'option du Directeur des études : section exacte acceptée, autre valeur refusée", async () => {
    await assertFails(createOperational({ section: "Humanités" }));
    await assertFails(createOperational({ section: null }));
    await assertSucceeds(createOperational({ section: "Secondaire" }));
  });

  it("la section n'ouvre la création ni au Caissier ni au Directeur de discipline", async () => {
    for (const role of ["cashier", "discipline_director"]) await assertFails(create(role, "interdite", { section: "Primaire" }));
  });

  it("les autres champs restent interdits au Secrétaire et au Directeur des études", async () => {
    for (const role of ["secretary", "study_director"]) await assertFails(create(role, "champ-en-trop", { section: "Primaire", capacity: 40 }));
  });

  it("une ancienne classe sans section reste modifiable comme avant par l'Administrateur", async () => {
    await assertSucceeds(updateDoc(doc(context("school_admin"), "classes", "class-a"), { name: "4ème Humanité renommée", updatedAt: now }));
    for (const role of ["secretary", "study_director"]) await assertFails(updateDoc(doc(context(role), "classes", "class-a"), { section: "Secondaire", updatedAt: now }));
  });
});

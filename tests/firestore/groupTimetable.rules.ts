import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

// Lot 4 (17/12/2026) : horaire CTEB + Secondaire. Règles de la base INCHANGÉES : ce test prouve
// qu'un compte qui n'a qu'une des deux sections ne gagne aucun droit avec le groupe.
let environment: RulesTestEnvironment;
const schoolId = "school-a";
const schoolYearId = "year-a";
const now = "2026-12-17T10:00:00.000Z";
const database = (userId: string) => environment.authenticatedContext(userId, { role: "study_director", schoolId }).firestore();
const seed = (path: string, data: Record<string, unknown>) => environment.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

beforeAll(async () => {
  environment = await initializeTestEnvironment({ projectId: "demo-group-timetable", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
}, 30_000);
beforeEach(async () => {
  await environment.clearFirestore();
  await seed("users/both", { id: "both", role: "study_director", schoolId, status: "active", sectionIds: ["CTEB", "Secondaire"] });
  await seed("users/cteb", { id: "cteb", role: "study_director", schoolId, status: "active", sectionIds: ["CTEB"] });
  await seed(`schools/${schoolId}`, { id: schoolId, status: "active" });
  await seed(`schoolYears/${schoolYearId}`, { id: schoolYearId, schoolId, status: "active" });
});
afterAll(async () => environment?.cleanup(), 30_000);

function part(id: string, createdBy: string, sectionId: string, extra: Record<string, unknown> = {}) {
  return { id, schoolId, schoolYearId, version: 3, status: "DRAFT", activeDraft: false, persistenceState: "PENDING", createdBy, createdAt: now, updatedAt: now,
    sectionId, sectionGroup: "CTEB+Secondaire", generationMetadata: { algorithm: "deterministic-backtracking", exploredBranches: 1, durationMs: 1, maxSameAssignmentPeriodsPerDay: 2 }, ...extra };
}

describe("horaire CTEB + Secondaire : règles inchangées, aucun droit en plus", () => {
  it("un compte qui a les deux sections enregistre les deux documents du groupe ensemble", async () => {
    const db = database("both"), batch = writeBatch(db);
    batch.set(doc(db, "timetables", "g-c"), part("g-c", "both", "CTEB"));
    batch.set(doc(db, "timetables", "g-s"), part("g-s", "both", "Secondaire"));
    await assertSucceeds(batch.commit());
  });

  it("un compte qui n'a que CTEB ne peut pas enregistrer la partie Secondaire du groupe", async () => {
    await assertFails(setDoc(doc(database("cteb"), "timetables", "g-s"), part("g-s", "cteb", "Secondaire")));
    const db = database("cteb"), batch = writeBatch(db);
    batch.set(doc(db, "timetables", "g-c"), part("g-c", "cteb", "CTEB"));
    batch.set(doc(db, "timetables", "g-s"), part("g-s", "cteb", "Secondaire"));
    await assertFails(batch.commit());
  });

  it("le lien de groupe ne peut pas être ajouté après coup à un ancien horaire, ni la section changée", async () => {
    await seed("timetables/old", { ...part("old", "both", "Secondaire", { activeDraft: true, persistenceState: "COMPLETE" }), sectionGroup: null });
    await assertFails(updateDoc(doc(database("both"), "timetables", "old"), { sectionGroup: "CTEB+Secondaire", updatedAt: "later" }));
    await seed("timetables/g-c", part("g-c", "both", "CTEB", { activeDraft: true, persistenceState: "COMPLETE" }));
    await assertFails(updateDoc(doc(database("both"), "timetables", "g-c"), { sectionId: "Secondaire", updatedAt: "later" }));
    // Un compte CTEB seul ne touche pas au brouillon Secondaire du groupe.
    await seed("timetables/g-s", part("g-s", "both", "Secondaire", { activeDraft: true, persistenceState: "COMPLETE" }));
    await assertFails(updateDoc(doc(database("cteb"), "timetables", "g-s"), { activeDraft: false, updatedAt: "later" }));
  });
});

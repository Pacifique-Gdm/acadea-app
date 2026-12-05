import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

// Lot A (4/12/2026) : résumés financiers lus par l'école et ses Coordinations, JAMAIS par le Super admin.
let environment: RulesTestEnvironment;
const schoolA = "school-summary-a", schoolB = "school-summary-b", coordinationId = "coord-summary";
const summaryA = `${schoolA}__year-a`, dayA = `${schoolA}__year-a__2026-10-01`, summaryB = `${schoolB}__year-b`;
const school = (uid: string, role: string, schoolId = schoolA) => environment.authenticatedContext(uid, { role, schoolId }).firestore();
const coordinator = () => environment.authenticatedContext("coord-user", { role: "coordination_admin", coordinationId }).firestore();
const superAdmin = () => environment.authenticatedContext("super-user", { role: "super_admin" }).firestore();
const seed = (path: string, data: Record<string, unknown>) => environment.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

beforeAll(async () => {
  environment = await initializeTestEnvironment({ projectId: "demo-school-summaries", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
}, 30000);
beforeEach(async () => {
  await environment.clearFirestore();
  for (const [uid, role, schoolId] of [["admin-a", "school_admin", schoolA], ["cashier-a", "cashier", schoolA], ["secretary-a", "secretary", schoolA], ["teacher-a", "teacher", schoolA], ["parent-a", "parent", schoolA], ["admin-b", "school_admin", schoolB]]) {
    await seed(`users/${uid}`, { id: uid, role, schoolId, status: "active" });
  }
  await seed("users/super-user", { id: "super-user", role: "super_admin", status: "active" });
  await seed("users/coord-user", { id: "coord-user", role: "coordination_admin", coordinationId, status: "active" });
  await seed(`coordinations/${coordinationId}`, { id: coordinationId, status: "active", name: "Coordination", principalCoordinatorUserId: "coord-user" });
  await seed(`coordinationSchools/${coordinationId}__${schoolA}`, { coordinationId, schoolId: schoolA, active: true });
  for (const id of [schoolA, schoolB]) await seed(`schools/${id}`, { id, name: id, status: "active" });
  await seed(`schoolSummaries/${summaryA}`, { schoolId: schoolA, schoolYearId: "year-a", calcVersion: 1, c: { x: 100 } });
  await seed(`schoolDaySummaries/${dayA}`, { schoolId: schoolA, schoolYearId: "year-a", day: "2026-10-01", calcVersion: 1, c: { x: 100 } });
  await seed(`schoolSummaries/${summaryB}`, { schoolId: schoolB, schoolYearId: "year-b", calcVersion: 1, c: { x: 5 } });
  await seed(`summaryStudentLines/${schoolA}__year-a__eleve`, { schoolId: schoolA, schoolYearId: "year-a", c: {} });
});
afterAll(async () => environment?.cleanup(), 30000);

describe("Lot A — lecture des résumés financiers", () => {
  it("l'administrateur et le caissier de l'école lisent les résumés de leur école", async () => {
    for (const [uid, role] of [["admin-a", "school_admin"], ["cashier-a", "cashier"]]) {
      await assertSucceeds(getDoc(doc(school(uid, role), "schoolSummaries", summaryA)));
      await assertSucceeds(getDoc(doc(school(uid, role), "schoolDaySummaries", dayA)));
    }
  });
  it("la Coordination lit les résumés de ses écoles, pas ceux des autres", async () => {
    await assertSucceeds(getDoc(doc(coordinator(), "schoolSummaries", summaryA)));
    await assertSucceeds(getDoc(doc(coordinator(), "schoolDaySummaries", dayA)));
    await assertFails(getDoc(doc(coordinator(), "schoolSummaries", summaryB)));
  });
  it("le Super admin ne lit JAMAIS aucun résumé financier", async () => {
    await assertFails(getDoc(doc(superAdmin(), "schoolSummaries", summaryA)));
    await assertFails(getDoc(doc(superAdmin(), "schoolDaySummaries", dayA)));
    await assertFails(getDoc(doc(superAdmin(), "summaryStudentLines", `${schoolA}__year-a__eleve`)));
  });
  it("ni une autre école, ni le secrétariat, ni un enseignant, ni un parent, ni sans connexion", async () => {
    await assertFails(getDoc(doc(school("admin-b", "school_admin", schoolB), "schoolSummaries", summaryA)));
    for (const [uid, role] of [["secretary-a", "secretary"], ["teacher-a", "teacher"], ["parent-a", "parent"]]) {
      await assertFails(getDoc(doc(school(uid, role), "schoolSummaries", summaryA)));
    }
    await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), "schoolSummaries", summaryA)));
  });
  it("les lignes internes restent illisibles, et personne n'écrit depuis l'application", async () => {
    await assertFails(getDoc(doc(school("admin-a", "school_admin"), "summaryStudentLines", `${schoolA}__year-a__eleve`)));
    await assertFails(setDoc(doc(school("admin-a", "school_admin"), "schoolSummaries", summaryA), { schoolId: schoolA, c: { x: 1 } }));
    await assertFails(setDoc(doc(coordinator(), "schoolDaySummaries", dayA), { schoolId: schoolA, c: { x: 1 } }));
    await assertFails(setDoc(doc(superAdmin(), "schoolSummaries", `${schoolA}__year-z`), { schoolId: schoolA, c: {} }));
  });
});

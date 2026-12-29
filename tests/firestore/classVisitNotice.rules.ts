import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

// 28/12/2026 (chantier F5) : message « Nouvelle fiche de visite » dans la cloche. Les règles existantes suffisent :
// seul l'enseignant concerné le lit et le marque « lu » ; ni un autre enseignant, ni une autre école, ni un parent.
let environment: RulesTestEnvironment;
const as = (uid: string, role = "teacher", schoolId = "school-a") => environment.authenticatedContext(uid, { role, schoolId }).firestore();
const path = "notifications/class_visit_sent_v1";
const notice = { id: "class_visit_sent_v1", schoolId: "school-a", schoolYearId: "year-a", recipientUserId: "teacher", visitId: "v1", type: "class_visit", title: "Nouvelle fiche de visite", body: "Texte", createdAt: "2026-12-28T09:00:00.000Z", read: false };

beforeAll(async () => { environment = await initializeTestEnvironment({ projectId: "demo-class-visit-notice", firestore: { rules: readFileSync("firestore.rules", "utf8") } }); }, 60000);
beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [school, year] of [["school-a", "year-a"], ["school-b", "year-b"]]) {
      await setDoc(doc(db, `schools/${school}`), { status: "active", activeSchoolYearId: year });
      await setDoc(doc(db, `schoolYears/${year}`), { schoolId: school, status: "active" });
    }
    for (const [uid, role, schoolId] of [["teacher", "teacher", "school-a"], ["teacher2", "teacher", "school-a"], ["teacherB", "teacher", "school-b"], ["parent", "parent", "school-a"], ["director", "study_director", "school-a"]]) {
      await setDoc(doc(db, `users/${uid}`), { role, schoolId, status: "active", active: true, activeSchoolYearId: schoolId === "school-a" ? "year-a" : "year-b", ...(role === "parent" ? { parentId: "p1" } : {}) });
    }
    await setDoc(doc(db, path), notice);
  });
});
afterAll(async () => environment?.cleanup(), 30000);

describe("cloche : fiche de visite reçue", () => {
  it("l'enseignant concerné lit son message (même recherche que la cloche) et le marque « lu »", async () => {
    const db = as("teacher");
    await assertSucceeds(getDocs(query(collection(db, "notifications"), where("schoolId", "==", "school-a"), where("schoolYearId", "==", "year-a"), where("recipientUserId", "==", "teacher"))));
    await assertSucceeds(updateDoc(doc(db, path), { read: true }));
  });
  it("autre enseignant, autre école, Direction et parent : refusés", async () => {
    for (const db of [as("teacher2"), as("teacherB", "teacher", "school-b"), as("director", "study_director"), as("parent", "parent")]) {
      await assertFails(getDoc(doc(db, path)));
      await assertFails(updateDoc(doc(db, path), { read: true }));
    }
  });
  it("personne n'écrit, ne détourne ni n'efface ce message depuis l'application", async () => {
    const db = as("teacher");
    await assertFails(setDoc(doc(db, "notifications/class_visit_sent_v2"), { ...notice, id: "class_visit_sent_v2" }));
    await assertFails(updateDoc(doc(db, path), { visitId: "v2" }));
    await assertFails(deleteDoc(doc(db, path)));
  });
});

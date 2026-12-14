// Passage d'année 1.74.0, étape 3 : règle examPendingStudents (élèves en attente de l'Examen d'État).
// Lecture : Administrateur et Secrétaire de LEUR école. Écriture : personne depuis l'application (serveur seulement).
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let environment: RulesTestEnvironment;
const auth = (uid: string, claims: Record<string, string>) => environment.authenticatedContext(uid, claims).firestore();
const seed = (path: string, data: Record<string, unknown>) =>
  environment.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
const pending = (schoolId: string) => ({ id: `pending-${schoolId}`, schoolId, schoolYearId: `year-${schoolId}`, sourceStudentId: `student-${schoolId}`, sourceSchoolYearId: "old", nom: "Fictif", prenom: "Un", className: "4ème Humanité", option: "Sciences", status: "pending" });

describe("examPendingStudents : lecture Administrateur et Secrétaire de l'école, écriture serveur seulement", () => {
  beforeAll(async () => {
    environment = await initializeTestEnvironment({ projectId: "demo-exam-pending-rules", firestore: { rules: readFileSync("firestore.rules", "utf8") } });
  }, 30_000);
  beforeEach(async () => {
    await environment.clearFirestore();
    for (const schoolId of ["school-a", "school-b"]) {
      await seed(`schools/${schoolId}`, { id: schoolId, status: "active", activeSchoolYearId: `year-${schoolId}` });
      await seed(`schoolYears/year-${schoolId}`, { id: `year-${schoolId}`, schoolId, status: "active" });
      await seed(`examPendingStudents/pending-${schoolId}`, pending(schoolId));
    }
    for (const [uid, role, schoolId] of [["admin-a", "school_admin", "school-a"], ["secretary-a", "secretary", "school-a"], ["cashier-a", "cashier", "school-a"], ["teacher-a", "teacher", "school-a"], ["admin-b", "school_admin", "school-b"]]) {
      await seed(`users/${uid}`, { id: uid, role, schoolId, status: "active", active: true });
    }
    await seed("users/parent-a", { id: "parent-a", role: "parent", schoolId: "school-a", parentId: "p-a", status: "active", active: true });
  });
  afterAll(async () => environment?.cleanup(), 30_000);

  it("l'Administrateur et le Secrétaire lisent les élèves en attente de leur école, jamais ceux d'une autre", async () => {
    for (const [uid, role] of [["admin-a", "school_admin"], ["secretary-a", "secretary"]]) {
      const db = auth(uid, { role, schoolId: "school-a" });
      await assertSucceeds(getDoc(doc(db, "examPendingStudents", "pending-school-a")));
      await assertFails(getDoc(doc(db, "examPendingStudents", "pending-school-b")));
      const own = await assertSucceeds(getDocs(query(collection(db, "examPendingStudents"), where("schoolId", "==", "school-a"), where("schoolYearId", "==", "year-school-a"))));
      expect(own.size).toBe(1);
      await assertFails(getDocs(collection(db, "examPendingStudents")));
      await assertFails(getDocs(query(collection(db, "examPendingStudents"), where("schoolId", "==", "school-b"))));
    }
  });

  it("personne ne peut écrire depuis l'application, même l'Administrateur", async () => {
    for (const [uid, role] of [["admin-a", "school_admin"], ["secretary-a", "secretary"]]) {
      const db = auth(uid, { role, schoolId: "school-a" });
      await assertFails(setDoc(doc(db, "examPendingStudents", "new-one"), pending("school-a")));
      await assertFails(updateDoc(doc(db, "examPendingStudents", "pending-school-a"), { status: "resumed" }));
      await assertFails(deleteDoc(doc(db, "examPendingStudents", "pending-school-a")));
    }
  });

  it("Caissier, Enseignant, Parent, inconnu et compte sans connexion ne voient rien", async () => {
    for (const [uid, claims] of [["cashier-a", { role: "cashier", schoolId: "school-a" }], ["teacher-a", { role: "teacher", schoolId: "school-a" }], ["parent-a", { role: "parent", schoolId: "school-a", parentId: "p-a" }]] as const) {
      const db = auth(uid, claims);
      await assertFails(getDoc(doc(db, "examPendingStudents", "pending-school-a")));
      await assertFails(getDocs(query(collection(db, "examPendingStudents"), where("schoolId", "==", "school-a"))));
    }
    const anonymous = environment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymous, "examPendingStudents", "pending-school-a")));
  });
});

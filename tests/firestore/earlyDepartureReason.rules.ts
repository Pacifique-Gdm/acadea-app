import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Départ anticipé (26/12/2026, P9) : le motif noté à la main (« Malade », « Renvoyé pour frais ») est rangé dans un espace fermé à tous
// les comptes ; le message d'un parent n'est lisible ni par un autre parent, ni par un enseignant. Les règles ne changent pas.
let env: RulesTestEnvironment;
const people = { "parent-a": ["parent", { parentId: "p-a" }], "parent-b": ["parent", { parentId: "p-b" }], prof: ["teacher", {}], dd: ["discipline_director", {}], admin: ["school_admin", {}], sec: ["secretary", {}], caisse: ["cashier", {}], de: ["study_director", {}] } as const;
const as = (uid: keyof typeof people) => env.authenticatedContext(uid, { role: people[uid][0], schoolId: "school-a", ...people[uid][1] }).firestore();
const departure = "staffAttendance/departure__school-a__2026-12-15__student__eleve-a", notice = "notifications/presence-student_early_departure-essai";

beforeAll(async () => { env = await initializeTestEnvironment({ projectId: "demo-early-departure-reason", firestore: { rules: readFileSync("firestore.rules", "utf8") } }); }, 30_000);
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore(), school = { schoolId: "school-a", schoolYearId: "year-a" };
    await setDoc(doc(db, "schools/school-a"), { status: "active", activeSchoolYearId: "year-a" });
    await setDoc(doc(db, "schoolYears/year-a"), { schoolId: "school-a", status: "active" });
    for (const [uid, [role, extra]] of Object.entries(people)) await setDoc(doc(db, `users/${uid}`), { role, schoolId: "school-a", status: "active", ...extra });
    for (const [id, student] of [["p-a", "eleve-a"], ["p-b", "eleve-b"]] as const) await setDoc(doc(db, `parents/${id}`), { schoolId: "school-a", studentIds: [student] });
    await setDoc(doc(db, departure), { ...school, kind: "departure", departureDate: "2026-12-15", personType: "student", personId: "eleve-a", time: "10:40", reason: "Malade" });
    await setDoc(doc(db, notice), { ...school, type: "attendance", event: "student_early_departure", recipientUserId: "parent-a", studentIds: ["eleve-a"], studentId: "eleve-a", title: "Départ anticipé", body: "Départ à 10 h 40.", departuresWithReason: [{ studentId: "eleve-a", time: "10:40" }], read: false, createdAt: "2026-12-15T09:41:00Z" });
  });
});
afterAll(() => env.cleanup(), 30_000);

describe("présence manuelle : relecture d'une classe à l'ouverture (31/12/2026)", () => {
  it("le Directeur de discipline la lit même si un élève n'a encore aucune présence ; jamais celle d'une autre école", async () => {
    await env.withSecurityRulesDisabled(async (context) => { await setDoc(doc(context.firestore(), "attendance/une"), { schoolId: "school-a", schoolYearId: "year-a", studentId: "eleve-a", attendanceDate: "2026-12-15", status: "absent" }); });
    const read = (schoolId: string) => getDocs(query(collection(as("dd"), "attendance"), where("schoolId", "==", schoolId), where("schoolYearId", "==", "year-a"), where("attendanceDate", "in", ["2026-12-15"]), where("studentId", "in", ["eleve-a", "eleve-b"])));
    expect((await assertSucceeds(read("school-a"))).docs.map((item) => item.data().status)).toEqual(["absent"]);
    await assertFails(read("school-b"));
  });
});

describe("motif d'un départ anticipé", () => {
  it("la fiche du départ n'est lisible ni modifiable par aucun compte, parent et enseignant compris", async () => {
    for (const uid of Object.keys(people) as (keyof typeof people)[]) {
      await assertFails(getDoc(doc(as(uid), departure)));
      await assertFails(getDocs(query(collection(as(uid), "staffAttendance"), where("schoolId", "==", "school-a"))));
      await assertFails(setDoc(doc(as(uid), departure), { reason: "Autre" }));
    }
  });
  it("le message, sans le motif : lu par le parent de l'élève, jamais par un autre parent, un enseignant, le Directeur de discipline ni celui des études", async () => {
    await assertSucceeds(getDoc(doc(as("parent-a"), notice)));
    for (const uid of ["parent-b", "prof", "dd", "de"] as const) await assertFails(getDoc(doc(as(uid), notice)));
  });
});

import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Présence manuelle d'un jour de plus de 31 jours (01/01/2027) : VRAIES règles et VRAIE fonction de l'application, base fictive.
const connection = vi.hoisted(() => ({ db: {} as unknown }));
vi.mock("../../src/firebase", () => ({ get db() { return connection.db; }, firebaseReady: true }));
import { existingAttendanceRecordIds } from "../../src/services/firestoreData";
import { attendanceRecordId } from "../../src/utils/attendance";

const DAY = "2026-10-05", YEAR = { schoolId: "school-a", schoolYearId: "year-a" };
const people = { dd: "discipline_director", admin: "school_admin", sec: "secretary" } as const;
const id = (studentId: string, date = DAY) => attendanceRecordId("school-a", "year-a", studentId, date);
const wanted = (...studentIds: string[]) => studentIds.map((studentId) => ({ studentId, attendanceDate: DAY }));
let env: RulesTestEnvironment;
const as = (uid: keyof typeof people) => env.authenticatedContext(uid, { role: people[uid], schoolId: "school-a" }).firestore();

beforeAll(async () => { env = await initializeTestEnvironment({ projectId: "demo-old-manual-attendance", firestore: { rules: readFileSync("firestore.rules", "utf8") } }); }, 30_000);
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "schools/school-a"), { status: "active", activeSchoolYearId: "year-a" });
    await setDoc(doc(db, "schoolYears/year-a"), { schoolId: "school-a", status: "active" });
    for (const [uid, role] of Object.entries(people)) await setDoc(doc(db, `users/${uid}`), { role, schoolId: "school-a", status: "active" });
    await setDoc(doc(db, "attendance", id("eleve-a")), { ...YEAR, studentId: "eleve-a", attendanceDate: DAY, status: "absent", source: "manual" });
    await setDoc(doc(db, "attendance", id("eleve-b", "2026-10-06")), { ...YEAR, studentId: "eleve-b", attendanceDate: "2026-10-06", status: "present", source: "manual" });
  });
});
afterAll(() => env.cleanup(), 30_000);

describe("présence manuelle de plus de 31 jours", () => {
  it("ancienne lecture, fiche par fiche : refusée dès qu'une fiche n'existe pas encore", async () => {
    for (const uid of Object.keys(people) as (keyof typeof people)[]) {
      await assertSucceeds(getDoc(doc(as(uid), "attendance", id("eleve-a"))));
      await assertFails(getDoc(doc(as(uid), "attendance", id("eleve-b"))));
    }
  });
  it("nouvelle lecture, par recherche : réussit et ne rend que la fiche qui existe ce jour-là", async () => {
    for (const uid of Object.keys(people) as (keyof typeof people)[]) {
      connection.db = as(uid);
      await expect(existingAttendanceRecordIds("school-a", "year-a", wanted("eleve-a", "eleve-b"))).resolves.toEqual(new Set([id("eleve-a")]));
    }
  });
  it("le Directeur de discipline crée ensuite la fiche manquante ; celle qui existe reste « absent »", async () => {
    const db = as("dd"); connection.db = db;
    const existing = await existingAttendanceRecordIds("school-a", "year-a", wanted("eleve-a", "eleve-b"));
    for (const studentId of ["eleve-a", "eleve-b"].filter((student) => !existing.has(id(student)))) {
      await assertSucceeds(setDoc(doc(db, "attendance", id(studentId)), { id: id(studentId), ...YEAR, studentId, attendanceDate: DAY, status: "present", source: "manual", manualReason: "Oubli de pointer", recordedAt: "2027-01-01T08:00:00Z", recordedBy: "dd" }));
    }
    expect((await getDoc(doc(db, "attendance", id("eleve-a")))).data()?.status).toBe("absent");
    expect((await getDoc(doc(db, "attendance", id("eleve-b")))).data()?.status).toBe("present");
  });
  it("une autre école reste fermée : la recherche échoue et rien n'est enregistré", async () => {
    connection.db = as("dd");
    await expect(existingAttendanceRecordIds("school-b", "year-a", wanted("eleve-a"))).rejects.toThrow();
  });
});

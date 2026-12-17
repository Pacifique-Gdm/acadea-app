import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { executeTimetableWorkflow } from "../../api/_lib/timetableWorkflow.js";
import { readPublishedTimetable } from "../../api/_lib/publishedTimetableRead.js";

// Lot 4 (17/12/2026) : horaire CTEB + Secondaire validé et publié ENSEMBLE (deux documents, une transaction).
const projectId = `demo-timetable-${randomUUID().slice(0, 8)}`;
const app = initializeApp({ projectId }, projectId), db = getFirestore(app);
const scope = { schoolId: "school", schoolYearId: "year" };
const both = { uid: "both", role: "study_director", schoolId: "school" };
const ctebOnly = { uid: "cteb", role: "study_director", schoolId: "school" };
const names = ["sectionSettingsManagers", "schools", "schoolYears", "users", "teachers", "classes", "subjects", "pedagogicalAssignments", "schedulePeriods", "teacherAvailabilities", "rooms", "attendanceSettings", "timetables", "timetableEntries", "timetablePublicationStates", "rateLimits"];
function guard() { if (!process.env.FIRESTORE_EMULATOR_HOST?.match(/^(localhost|127\.0\.0\.1):\d+$/) || !projectId.startsWith("demo-timetable-")) throw Error("Émulateur local requis"); }
async function cleanup() {
  guard();
  for (const name of names) { const snapshot = await db.collection(name).get(), batch = db.batch(); snapshot.docs.forEach((doc) => batch.delete(doc.ref)); await batch.commit(); }
}
const entry = (scheduleId: string, classId: string, assignmentId: string, periodId: string, teacherId = "teacher") =>
  ({ ...scope, scheduleId, teacherId, classId, subjectId: "math", assignmentId, periodId, dayOfWeek: "monday", roomId: null });
const part = (id: string, sectionId: string, extra: Record<string, unknown> = {}) =>
  ({ ...scope, id, version: 2, status: "DRAFT", activeDraft: true, sectionId, sectionGroup: "CTEB+Secondaire", updatedAt: "n", ...extra });
beforeAll(guard);
beforeEach(async () => {
  await cleanup(); const batch = db.batch();
  const fixtures: Record<string, Record<string, unknown>> = {
    "schools/school": { status: "active", educationLevels: ["Primaire", "CTEB", "Secondaire"] }, "schoolYears/year": { schoolId: "school", status: "active" },
    "users/both": { ...both, active: true, sectionIds: ["CTEB", "Secondaire"] },
    "users/cteb": { ...ctebOnly, active: true, sectionIds: ["CTEB"] },
    "users/whole": { uid: "whole", role: "study_director", schoolId: "school", active: true, sectionIds: ["Primaire", "CTEB", "Secondaire"] },
    "teachers/teacher": { ...scope, status: "active", fullName: "Enseignant partagé" },
    "classes/p1": { ...scope, name: "1ère Primaire", section: "Primaire", active: true },
    "classes/c7": { ...scope, name: "7ème EB", section: "CTEB", active: true },
    "classes/h1": { ...scope, name: "1ère Humanité", section: "Secondaire", active: true },
    "subjects/math": { ...scope, name: "Mathématiques", active: true },
    "pedagogicalAssignments/ap": { ...scope, teacherId: "teacher", classId: "p1", subjectId: "math", weeklyPeriods: 1, active: true },
    "pedagogicalAssignments/ac": { ...scope, teacherId: "teacher", classId: "c7", subjectId: "math", weeklyPeriods: 1, active: true },
    "pedagogicalAssignments/ah": { ...scope, teacherId: "teacher", classId: "h1", subjectId: "math", weeklyPeriods: 1, active: true },
    "schedulePeriods/p8": { ...scope, label: "Première", startTime: "08:00", endTime: "09:00", order: 1, type: "course", active: true },
    "schedulePeriods/p9": { ...scope, label: "Deuxième", startTime: "09:00", endTime: "10:00", order: 2, type: "course", active: true },
    "schedulePeriods/p10": { ...scope, label: "Troisième", startTime: "10:00", endTime: "11:00", order: 3, type: "course", active: true },
    // Horaire publié pour toute l'école (existant).
    "timetables/school": { ...scope, id: "school", version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, updatedAt: "old" },
    "timetableEntries/school-p": entry("school", "p1", "ap", "p8"),
    "timetableEntries/school-c": entry("school", "c7", "ac", "p9"),
    "timetableEntries/school-h": entry("school", "h1", "ah", "p10"),
    // Brouillon du groupe : le même enseignant en CTEB à 9 h et en Secondaire à 10 h.
    "timetables/g-c": part("g-c", "CTEB"),
    "timetables/g-s": part("g-s", "Secondaire"),
    "timetableEntries/g-c-1": entry("g-c", "c7", "ac", "p9"),
    "timetableEntries/g-s-1": entry("g-s", "h1", "ah", "p10"),
  };
  for (const [path, value] of Object.entries(fixtures)) batch.set(db.doc(path), value);
  await batch.commit();
}, 30000);
afterAll(async () => { await cleanup(); await deleteApp(app); }, 30000);

const validate = (caller: typeof both, scheduleId = "g-c", requestId = "v-1") =>
  executeTimetableWorkflow({ db, caller, body: { ...scope, action: "timetable-validate", scheduleId, expectedUpdatedAt: "n", requestId } });
async function publish(caller: typeof both, scheduleId = "g-c", expectedPublishedIds = ["school"]) {
  await validate(caller, scheduleId);
  const expectedUpdatedAt = (await db.doc(`timetables/${scheduleId}`).get()).data()!.updatedAt;
  return executeTimetableWorkflow({ db, caller, body: { ...scope, action: "timetable-publish", scheduleId, expectedUpdatedAt, requestId: "p-1", expectedPublishedIds } });
}
const activeIds = async () => (await db.collection("timetables").where("activePublished", "==", true).get()).docs.map((doc) => doc.id).sort();
const statusOf = async (id: string) => (await db.doc(`timetables/${id}`).get()).data()!.status;

describe("horaire CTEB + Secondaire (lot 4) sur Firestore émulé", () => {
  it("les deux documents sont validés puis publiés ensemble ; Primaire garde l'horaire de l'école", async () => {
    await validate(both);
    expect([await statusOf("g-c"), await statusOf("g-s")]).toEqual(["VALID", "VALID"]);
    // Chaque document garde ses heures (celles de sa section).
    const plans = await Promise.all(["g-c", "g-s"].map(async (id) => (await db.doc(`timetables/${id}`).get()).data()!.hourPlan.free as string[]));
    expect(plans[0].every((key) => key.includes("c7"))).toBe(true);
    expect(plans[1].every((key) => key.includes("h1"))).toBe(true);
    const expectedUpdatedAt = (await db.doc("timetables/g-c").get()).data()!.updatedAt;
    await executeTimetableWorkflow({ db, caller: both, body: { ...scope, action: "timetable-publish", scheduleId: "g-c", expectedUpdatedAt, requestId: "p-1", expectedPublishedIds: ["school"] } });
    expect(await activeIds()).toEqual(["g-c", "g-s", "school"]);
    const read = await readPublishedTimetable({ db, caller: { uid: "whole", role: "study_director", schoolId: "school" }, schoolYearId: "year" });
    const rows = (read!.rows as Array<{ kind?: string; classLabel: string; startTime: string }>).filter((row) => row.kind !== "free");
    expect(rows.map((row) => `${row.classLabel}:${row.startTime}`).sort()).toEqual(["1ère Humanité:10:00", "1ère Primaire:08:00", "7ème EB:09:00"]);
  });

  it("un enseignant jamais à deux endroits à la même heure entre CTEB et Secondaire", async () => {
    await db.doc("timetableEntries/g-s-1").update({ periodId: "p9" });
    await expect(validate(both)).rejects.toMatchObject({ status: 409, code: "invalid-timetable" });
    expect([await statusOf("g-c"), await statusOf("g-s")]).toEqual(["DRAFT", "DRAFT"]);
  });

  it("un compte qui n'a que CTEB ne valide ni ne publie le groupe (aucun droit en plus)", async () => {
    await expect(validate(ctebOnly)).rejects.toMatchObject({ status: 403 });
    await expect(validate(ctebOnly, "g-s")).rejects.toMatchObject({ status: 403 });
    expect([await statusOf("g-c"), await statusOf("g-s")]).toEqual(["DRAFT", "DRAFT"]);
  });

  it("un groupe incomplet (une seule moitié) est refusé", async () => {
    await db.doc("timetables/g-s").delete();
    await expect(validate(both)).rejects.toMatchObject({ status: 409, code: "failed-precondition" });
  });

  it("un ancien horaire Secondaire seul (sans lien de groupe) reste traité comme avant", async () => {
    await db.doc("timetables/old-s").set({ ...scope, id: "old-s", version: 3, status: "DRAFT", activeDraft: true, sectionId: "Secondaire", updatedAt: "n" });
    await db.doc("timetableEntries/old-s-1").set(entry("old-s", "h1", "ah", "p10"));
    await publish(both, "old-s");
    expect(await activeIds()).toEqual(["old-s", "school"]);
    // Le groupe publié ensuite remplace l'ancien horaire Secondaire seul.
    await publish(both, "g-c", ["old-s", "school"]);
    expect(await activeIds()).toEqual(["g-c", "g-s", "school"]);
  });
});

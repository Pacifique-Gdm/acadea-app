import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { executeStudyPeriodMutation } from "../../api/_lib/studyPeriodMutations.js";
import { executeTimetableWorkflow } from "../../api/_lib/timetableWorkflow.js";
import { readPublishedTimetable } from "../../api/_lib/publishedTimetableRead.js";

// F3 (26/12/2026) : changer l'heure d'une période déjà utilisée, sans jamais toucher un horaire publié.
const projectId = `demo-period-hours-${randomUUID().slice(0, 8)}`;
const app = initializeApp({ projectId }, projectId), db = getFirestore(app);
const scope = { schoolId: "school", schoolYearId: "year" };
const whole = { uid: "whole", role: "study_director", schoolId: "school" }, cteb = { ...whole, uid: "cteb" };
const names = ["schools", "schoolYears", "users", "teachers", "classes", "subjects", "pedagogicalAssignments", "schedulePeriods", "teacherAvailabilities", "rooms", "attendanceSettings", "timetables", "timetableEntries", "timetablePublicationStates", "rateLimits"];
function guard() { if (!process.env.FIRESTORE_EMULATOR_HOST?.match(/^(localhost|127\.0\.0\.1):\d+$/)) throw Error("Émulateur local requis"); }
async function cleanup() { guard(); for (const name of names) { const snapshot = await db.collection(name).get(), batch = db.batch(); snapshot.docs.forEach((doc) => batch.delete(doc.ref)); await batch.commit(); } }
const p8 = { ...scope, id: "p8", label: "Première", startTime: "08:00", endTime: "09:00", order: 1, type: "course", vacation: "morning", dayScope: "weekdays", active: true, createdBy: "whole", createdAt: "n", updatedAt: "n" };
const p9 = { ...p8, id: "p9", label: "Deuxième", startTime: "09:00", endTime: "10:00", order: 2 };
const entry = (scheduleId: string, classId: string, assignmentId: string, periodId: string) => ({ ...scope, scheduleId, teacherId: "teacher", classId, subjectId: "math", assignmentId, periodId, dayOfWeek: "monday", roomId: null });
const draft = (id: string, extra: Record<string, unknown> = {}) => ({ ...scope, id, version: 2, status: "DRAFT", activeDraft: true, updatedAt: "n", ...extra });
beforeAll(guard);
beforeEach(async () => {
  await cleanup(); const batch = db.batch();
  for (const [path, value] of Object.entries({
    "schools/school": { status: "active", educationLevels: ["Primaire", "CTEB"] }, "schoolYears/year": { schoolId: "school", status: "active" },
    "users/whole": { ...whole, active: true, sectionIds: ["Primaire", "CTEB"] }, "users/cteb": { ...cteb, active: true, sectionIds: ["CTEB"] },
    "teachers/teacher": { ...scope, status: "active", fullName: "Enseignant fictif" }, "subjects/math": { ...scope, name: "Mathématiques", active: true },
    "classes/p1": { ...scope, name: "1ère Primaire", section: "Primaire", active: true, vacation: "morning" },
    "classes/c7": { ...scope, name: "7ème EB", section: "CTEB", active: true, vacation: "morning" },
    "pedagogicalAssignments/ap": { ...scope, teacherId: "teacher", classId: "p1", subjectId: "math", weeklyPeriods: 1, active: true },
    "pedagogicalAssignments/ac": { ...scope, teacherId: "teacher", classId: "c7", subjectId: "math", weeklyPeriods: 1, active: true },
    "schedulePeriods/p8": p8, "schedulePeriods/p9": p9,
    "timetables/v1": { ...scope, id: "v1", version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, updatedAt: "old" },
    "timetableEntries/v1-p": entry("v1", "p1", "ap", "p8"), "timetableEntries/v1-c": entry("v1", "c7", "ac", "p9"),
    "timetables/v2": draft("v2"), "timetableEntries/v2-p": entry("v2", "p1", "ap", "p8"), "timetableEntries/v2-c": entry("v2", "c7", "ac", "p9"),
  })) batch.set(db.doc(path), value);
  await batch.commit();
}, 30000);
afterAll(async () => { await cleanup(); await deleteApp(app); }, 30000);

const read = async (path: string) => (await db.doc(path).get()).data()!;
async function change(values: Record<string, unknown>, base = p8, caller = whole) {
  const { updatedAt } = await read(`schedulePeriods/${base.id}`);
  return executeStudyPeriodMutation({ db, caller, body: { ...scope, action: "study-period-save", item: { ...base, ...values }, expectedUpdatedAt: updatedAt } });
}
async function step(action: "timetable-validate" | "timetable-publish", scheduleId: string, expectedPublishedIds = ["v1"]) {
  const { updatedAt } = await read(`timetables/${scheduleId}`);
  return executeTimetableWorkflow({ db, caller: whole, body: { ...scope, action, scheduleId, expectedUpdatedAt: updatedAt, requestId: `${action}-${randomUUID()}`, expectedPublishedIds } });
}
const publishedHour = async () => JSON.stringify(await readPublishedTimetable({ db, caller: whole, schoolYearId: "year" }));

describe("F3 : heure d'une période déjà utilisée, sur Firestore émulé", () => {
  it("en attente : l'heure en vigueur et l'horaire publié ne bougent pas ; à la publication, la nouvelle s'applique et l'ancienne reste à v1", async () => {
    const entriesBefore = (await db.collection("timetableEntries").where("scheduleId", "==", "v1").get()).docs.map((doc) => doc.data());
    await expect(change({ startTime: "08:10" })).resolves.toMatchObject({ ok: true });
    expect(await read("schedulePeriods/p8")).toMatchObject({ startTime: "08:00", endTime: "09:00", nextHours: { startTime: "08:10", endTime: "09:00" } });
    expect(await read("timetables/v1")).toMatchObject({ updatedAt: "old", activePublished: true });
    expect(await publishedHour()).toContain("08:00");
    expect(await publishedHour()).not.toContain("08:10");
    await step("timetable-validate", "v2"); await step("timetable-publish", "v2");
    const applied = await read("schedulePeriods/p8");
    expect(applied).toMatchObject({ startTime: "08:10", endTime: "09:00", publishedHours: { v1: { startTime: "08:00", endTime: "09:00" } } });
    expect(applied.nextHours).toBeUndefined();
    expect(await read("schedulePeriods/p9")).toEqual(p9);
    expect((await db.collection("timetableEntries").where("scheduleId", "==", "v1").get()).docs.map((doc) => doc.data())).toEqual(entriesBefore);
    expect(await publishedHour()).toContain("08:10");
  });
  it("remettre l'ancienne heure annule l'attente", async () => {
    await change({ startTime: "08:10" }); await change({});
    const row = await read("schedulePeriods/p8");
    expect(row.startTime).toBe("08:00"); expect(row.nextHours).toBeUndefined();
  });
  it("un horaire validé avant le changement ne peut plus être publié ; rien n'est appliqué", async () => {
    await step("timetable-validate", "v2"); await change({ startTime: "08:10" });
    await expect(step("timetable-publish", "v2")).rejects.toMatchObject({ code: "stale-timetable" });
    expect(await read("schedulePeriods/p8")).toMatchObject({ startTime: "08:00" });
  });
  it("seule l'heure peut changer, sans chevauchement, et une heure commune demande un compte de toute l'école", async () => {
    await expect(change({ startTime: "08:10", label: "Autre" })).rejects.toMatchObject({ code: "established-schedule" });
    await expect(change({ endTime: "09:10" })).rejects.toMatchObject({ code: "overlapping-period" });
    await expect(change({ startTime: "08:10" }, p8, cteb)).rejects.toMatchObject({ status: 403 });
    expect(await read("schedulePeriods/p8")).toEqual(p8);
  });
  it("deux périodes décalées l'une après l'autre sont publiées ensemble", async () => {
    await change({ startTime: "09:10", endTime: "10:10" }, p9); await change({ startTime: "08:10", endTime: "09:10" });
    await step("timetable-validate", "v2"); await step("timetable-publish", "v2");
    expect(await read("schedulePeriods/p8")).toMatchObject({ startTime: "08:10", endTime: "09:10" });
    expect(await read("schedulePeriods/p9")).toMatchObject({ startTime: "09:10", endTime: "10:10" });
  });
  it("une heure commune à deux horaires publiés séparément est refusée", async () => {
    await db.doc("timetables/v1").update({ sectionId: "Primaire" });
    await db.doc("timetables/c1").set({ ...draft("c1"), status: "PUBLISHED", activeDraft: false, activePublished: true, sectionId: "CTEB" });
    await expect(change({ startTime: "08:10" })).rejects.toMatchObject({ code: "shared-hour" });
    expect(await read("schedulePeriods/p8")).toEqual(p8);
  });
  it("une section ne publie pas une nouvelle heure qui changerait l'horaire publié d'une autre", async () => {
    await change({ startTime: "08:10" });
    await db.doc("timetables/v2").update({ sectionId: "CTEB" }); await db.doc("timetableEntries/v2-p").delete();
    await step("timetable-validate", "v2");
    await expect(step("timetable-publish", "v2")).rejects.toMatchObject({ code: "shared-hour" });
    expect(await read("schedulePeriods/p8")).toMatchObject({ startTime: "08:00" });
    expect(await read("timetables/v1")).toMatchObject({ activePublished: true });
  });
  it("sans horaire publié actif, l'heure change aussitôt et les anciens horaires gardent la leur", async () => {
    await db.doc("timetables/v1").update({ activePublished: false });
    await change({ startTime: "08:10" });
    const row = await read("schedulePeriods/p8");
    expect(row).toMatchObject({ startTime: "08:10", publishedHours: { v1: { startTime: "08:00", endTime: "09:00" } } });
    expect(row.nextHours).toBeUndefined();
  });
});

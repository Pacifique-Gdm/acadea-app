import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import { executeTimetableWorkflow } from "../../api/_lib/timetableWorkflow.js";
import { readPublishedTimetable } from "../../api/_lib/publishedTimetableRead.js";

// Lot R5 : horaire par section (brouillon, validation, publication) sur Firestore émulé.
const projectId = `demo-timetable-${randomUUID().slice(0, 8)}`;
const app = initializeApp({ projectId }, projectId), db = getFirestore(app);
const scope = { schoolId: "school", schoolYearId: "year" };
const primary = { uid: "primary", role: "study_director", schoolId: "school" };
const secondary = { uid: "secondary", role: "study_director", schoolId: "school" };
const whole = { uid: "whole", role: "study_director", schoolId: "school" };
const names = ["sectionSettingsManagers", "schools", "schoolYears", "users", "teachers", "classes", "subjects", "pedagogicalAssignments", "schedulePeriods", "teacherAvailabilities", "rooms", "attendanceSettings", "timetables", "timetableEntries", "timetablePublicationStates", "rateLimits"];
function guard() { if (!process.env.FIRESTORE_EMULATOR_HOST?.match(/^(localhost|127\.0\.0\.1):\d+$/) || !projectId.startsWith("demo-timetable-")) throw Error("Émulateur local requis"); }
async function cleanup() {
  guard();
  for (const name of names) { const snapshot = await db.collection(name).get(), batch = db.batch(); snapshot.docs.forEach((doc) => batch.delete(doc.ref)); await batch.commit(); }
}
const entry = (scheduleId: string, classId: string, assignmentId: string, periodId: string, teacherId = "teacher") =>
  ({ ...scope, scheduleId, teacherId, classId, subjectId: "math", assignmentId, periodId, dayOfWeek: "monday", roomId: null });
beforeAll(guard);
beforeEach(async () => {
  await cleanup(); const batch = db.batch();
  const fixtures: Record<string, Record<string, unknown>> = {
    "schools/school": { status: "active", educationLevels: ["Primaire", "Secondaire"] }, "schoolYears/year": { schoolId: "school", status: "active" },
    "users/primary": { ...primary, active: true, sectionIds: ["Primaire"] },
    "users/secondary": { ...secondary, active: true, sectionIds: ["Secondaire"] },
    "users/whole": { ...whole, active: true, sectionIds: ["Primaire", "Secondaire"] },
    "teachers/teacher": { ...scope, status: "active", fullName: "Enseignant partagé" },
    "teachers/other": { ...scope, status: "active", fullName: "Autre enseignant" },
    "classes/p1": { ...scope, name: "1ère Primaire", section: "Primaire", active: true },
    "classes/h1": { ...scope, name: "1ère Humanité", section: "Secondaire", active: true },
    "subjects/math": { ...scope, name: "Mathématiques", active: true },
    "pedagogicalAssignments/ap": { ...scope, teacherId: "teacher", classId: "p1", subjectId: "math", weeklyPeriods: 1, active: true },
    "pedagogicalAssignments/ah": { ...scope, teacherId: "teacher", classId: "h1", subjectId: "math", weeklyPeriods: 1, active: true },
    "schedulePeriods/p8": { ...scope, label: "Première", startTime: "08:00", endTime: "09:00", order: 1, type: "course", active: true },
    "schedulePeriods/p9": { ...scope, label: "Deuxième", startTime: "09:00", endTime: "10:00", order: 2, type: "course", active: true },
    // Horaire publié pour toute l'école (existant) : les deux sections.
    "timetables/school": { ...scope, id: "school", version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, updatedAt: "old" },
    "timetableEntries/school-p": entry("school", "p1", "ap", "p8"),
    "timetableEntries/school-h": entry("school", "h1", "ah", "p9"),
    // Brouillon de la section Primaire.
    "timetables/prim": { ...scope, id: "prim", version: 2, status: "DRAFT", activeDraft: true, sectionId: "Primaire", updatedAt: "n" },
    "timetableEntries/prim-p": entry("prim", "p1", "ap", "p8"),
  };
  for (const [path, value] of Object.entries(fixtures)) batch.set(db.doc(path), value);
  await batch.commit();
}, 30000);
afterAll(async () => { await cleanup(); await deleteApp(app); }, 30000);

const validate = (caller: typeof primary, scheduleId = "prim", requestId = "v-1") =>
  executeTimetableWorkflow({ db, caller, body: { ...scope, action: "timetable-validate", scheduleId, expectedUpdatedAt: "n", requestId } });
async function publish(caller: typeof primary, scheduleId = "prim", expectedPublishedIds = ["school"]) {
  await validate(caller, scheduleId);
  const expectedUpdatedAt = (await db.doc(`timetables/${scheduleId}`).get()).data()!.updatedAt;
  return executeTimetableWorkflow({ db, caller, body: { ...scope, action: "timetable-publish", scheduleId, expectedUpdatedAt, requestId: "p-1", expectedPublishedIds } });
}
const activeIds = async () => (await db.collection("timetables").where("activePublished", "==", true).get()).docs.map((doc) => doc.id).sort();

describe("horaire par section (R5) sur Firestore émulé", () => {
  it("la section publie son horaire ; l'horaire de l'école reste publié pour les autres sections", async () => {
    expect(await publish(primary)).toMatchObject({ status: "PUBLISHED", replayed: false });
    expect(await activeIds()).toEqual(["prim", "school"]);
    const read = await readPublishedTimetable({ db, caller: whole, schoolYearId: "year" });
    expect(read!.version).toBe(1);
    // 15/12/2026 (oui de Pacifique) : l'horaire publié montre aussi les heures libres figées de la section qui publie.
    const rows = read!.rows as Array<{ kind?: string; classLabel: string; startTime: string }>;
    expect(rows.filter((row) => row.kind !== "free").map((row) => `${row.classLabel}:${row.startTime}`)).toEqual(["1ère Primaire:08:00", "1ère Humanité:09:00"]);
    const free = rows.filter((row) => row.kind === "free");
    expect(free.length).toBeGreaterThan(0);
    expect(free.every((row) => row.classLabel === "1ère Primaire")).toBe(true);
  });

  it("une nouvelle publication de la section remplace seulement la sienne", async () => {
    await publish(primary);
    await db.doc("timetables/prim2").set({ ...scope, id: "prim2", version: 3, status: "DRAFT", activeDraft: true, sectionId: "Primaire", updatedAt: "n" });
    await db.doc("timetableEntries/prim2-p").set(entry("prim2", "p1", "ap", "p8"));
    await publish(primary, "prim2", ["prim", "school"]);
    expect(await activeIds()).toEqual(["prim2", "school"]);
  });

  it("refuse la section d'un autre compte et un enseignant déjà en cours dans une autre section", async () => {
    await expect(validate(secondary)).rejects.toMatchObject({ status: 403 });
    await db.doc("timetableEntries/prim-p").update({ periodId: "p9" });
    await expect(validate(primary)).rejects.toMatchObject({ status: 409, code: "invalid-timetable" });
    expect(await activeIds()).toEqual(["school"]);
  });

  it("un compte qui agit pour toute l'école peut publier l'horaire d'une section", async () => {
    expect(await publish(whole)).toMatchObject({ status: "PUBLISHED" });
    expect(await activeIds()).toEqual(["prim", "school"]);
  });

  it("une publication de toute l'école remplace aussi les horaires de section (comme avant)", async () => {
    await publish(primary);
    await db.doc("timetables/all").set({ ...scope, id: "all", version: 4, status: "DRAFT", activeDraft: true, updatedAt: "n" });
    await db.doc("timetableEntries/all-p").set(entry("all", "p1", "ap", "p8"));
    await db.doc("timetableEntries/all-h").set(entry("all", "h1", "ah", "p9"));
    await expect(publish(whole, "all", ["school"])).rejects.toMatchObject({ code: "publication-conflict" });
    await db.doc("timetables/all").update({ status: "VALID" });
    const expectedUpdatedAt = (await db.doc("timetables/all").get()).data()!.updatedAt;
    await expect(executeTimetableWorkflow({ db, caller: whole, body: { ...scope, action: "timetable-publish", scheduleId: "all", expectedUpdatedAt, requestId: "p-2", expectedPublishedIds: ["prim", "school"] } })).resolves.toMatchObject({ status: "PUBLISHED" });
    expect(await activeIds()).toEqual(["all"]);
  });

  it("un compte limité à une section reste bloqué pour l'horaire de toute l'école", async () => {
    await db.doc("timetables/all").set({ ...scope, id: "all", version: 4, status: "DRAFT", activeDraft: true, updatedAt: "n" });
    await db.doc("timetableEntries/all-p").set(entry("all", "p1", "ap", "p8"));
    await db.doc("timetableEntries/all-h").set(entry("all", "h1", "ah", "p9"));
    await expect(validate(primary, "all")).rejects.toMatchObject({ status: 403 });
  });
  // 17/12/2026 (décision de Pacifique) : plus de responsable désigné : le Directeur des études ET le Préfet
  // d'études de la section préparent tous les deux l'horaire, même avec un ancien responsable enregistré.
  it("Directeur et Préfet de la section valident tous les deux, malgré un ancien responsable enregistré, sans rien effacer", async () => {
    const prefect = { uid: "prefect", role: "study_director", schoolId: "school" };
    await db.doc("users/prefect").set({ ...prefect, studyFunction: "prefect_of_studies", active: true, sectionIds: ["Secondaire"] });
    const old = { schoolId: "school", managers: { Secondaire: { userId: "prefect", updatedAt: "t0", updatedBy: "admin" } }, updatedAt: "t0", updatedBy: "admin" };
    await db.doc("sectionSettingsManagers/school").set(old);
    await db.doc("timetables/sec").set({ ...scope, id: "sec", version: 3, status: "DRAFT", activeDraft: true, sectionId: "Secondaire", createdBy: "prefect", updatedAt: "n" });
    await db.doc("timetableEntries/sec-h").set(entry("sec", "h1", "ah", "p9"));
    // Commencé par le Préfet, continué par le Directeur (« secondary ») : accepté.
    await expect(validate(secondary, "sec")).resolves.toMatchObject({ status: "VALID" });
    // Le Préfet garde le droit, sur une autre version.
    await db.doc("timetables/sec2").set({ ...scope, id: "sec2", version: 4, status: "DRAFT", activeDraft: true, sectionId: "Secondaire", createdBy: "secondary", updatedAt: "n" });
    await db.doc("timetableEntries/sec2-h").set(entry("sec2", "h1", "ah", "p9"));
    await expect(validate(prefect, "sec2", "v-2")).resolves.toMatchObject({ status: "VALID" });
    // L'ancien choix reste enregistré tel quel.
    expect((await db.doc("sectionSettingsManagers/school").get()).data()).toEqual(old);
  });
  it("ni une autre section, ni un autre rôle, ni une autre école ; changement de l'autre jamais écrasé", async () => {
    await db.doc("timetables/sec").set({ ...scope, id: "sec", version: 3, status: "DRAFT", activeDraft: true, sectionId: "Secondaire", createdBy: "secondary", updatedAt: "n" });
    await db.doc("timetableEntries/sec-h").set(entry("sec", "h1", "ah", "p9"));
    await expect(validate(primary, "sec")).rejects.toMatchObject({ status: 403 });
    for (const role of ["secretary", "cashier", "teacher", "parent", "school_admin"]) {
      await expect(validate({ uid: "secondary", role, schoolId: "school" }, "sec")).rejects.toMatchObject({ status: 403 });
    }
    await expect(validate({ uid: "secondary", role: "study_director", schoolId: "autre" }, "sec")).rejects.toMatchObject({ status: 403 });
    // Déjà validé par le Directeur : le second (page non rechargée) reçoit qui a modifié.
    await expect(validate(secondary, "sec")).resolves.toMatchObject({ status: "VALID" });
    await expect(executeTimetableWorkflow({ db, caller: secondary, body: { ...scope, action: "timetable-validate", scheduleId: "sec", expectedUpdatedAt: "n", requestId: "v-autre" } }))
      .rejects.toMatchObject({ status: 409, modifiedBy: "secondary" });
  });
});

import { readFileSync } from "node:fs";
import { initializeApp, deleteApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import { importArchivedStudents, importedStudentDocument, reenrollTerminalStudent } from "../../api/_lib/archivedStudentsImport.js";
import type { Student } from "../../src/types";

const projectId = "demo-acadea-archive-import";
let app: App, db: Firestore, environment: RulesTestEnvironment;
const caller = { uid: "secretary-a", role: "secretary", schoolId: "school-a" };
const body = { schoolId: "school-a", schoolYearId: "new", sourceYearId: "old", mode: "import", confirmation: "IMPORTER LES ELEVES" };
const source = (id: string): Student => ({ id, schoolId: "school-a", schoolYearId: "old", matricule: id, nom: "Test", postnom: "", prenom: id, sexe: "F", birthDate: "2015-01-01", address: "", phone: "", className: "1ère Primaire", section: "Primaire", classId: "old-class", parentId: "parent-a", status: "ACTIVE" });
const execute = (changes: Record<string, unknown> = {}, actor = caller) => importArchivedStudents({ db, caller: actor, body: { ...body, ...changes } });
async function targetStudents() { return (await db.collection("students").where("schoolYearId", "==", "new").get()).docs; }

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST?.match(/^(127\.0\.0\.1|localhost):\d+$/)) throw new Error("Ce test exige exclusivement un Emulator Firestore local.");
  environment = await initializeTestEnvironment({ projectId, firestore: { rules: readFileSync("firestore.rules", "utf8") } });
  app = initializeApp({ projectId }, "archive-import-tests"); db = getFirestore(app);
}, 30_000);
beforeEach(async () => {
  await environment.clearFirestore();
  const batch = db.batch();
  for (const [path, value] of Object.entries({
    "schools/school-a": { id: "school-a", status: "active", activeSchoolYearId: "new" },
    "schoolYears/new": { id: "new", schoolId: "school-a", status: "active" },
    "schoolYears/old": { id: "old", schoolId: "school-a", status: "archived" },
    "schoolYears/foreign": { id: "foreign", schoolId: "school-b", status: "archived" },
    "users/secretary-a": { ...caller, status: "active" },
    "users/school_admin-reader": { id: "school_admin-reader", role: "school_admin", schoolId: "school-a", status: "active" },
    "users/secretary-reader": { id: "secretary-reader", role: "secretary", schoolId: "school-a", status: "active" },
    "users/cashier-reader": { id: "cashier-reader", role: "cashier", schoolId: "school-a", status: "active" },
    "users/parent-user": { id: "parent-user", role: "parent", schoolId: "school-a", parentId: "parent-a", studentIds: ["s0"] },
    "parents/parent-a": { id: "parent-a", schoolId: "school-a", schoolYearId: "old", userId: "parent-user", studentIds: ["s0"] },
    "classes/old-class": { id: "old-class", schoolId: "school-a", schoolYearId: "old", name: "1ère Primaire" },
    "classes/new-class": { id: "new-class", schoolId: "school-a", schoolYearId: "new", name: "2ème Primaire", active: true },
    "students/s0": source("s0"),
  })) batch.set(db.doc(path), value);
  await batch.commit();
});
afterAll(async () => { await environment?.cleanup(); if (app) await deleteApp(app); });

describe.each([false, true])("import réel Emulator, école coordonnée=%s", (coordinated) => {
  beforeEach(async () => { if (coordinated) await db.doc("schools/school-a").update({ activeCoordinationId: "coord-a" }); });
  it("importe sans option undefined, conserve l'identité et les liens parents sans copier les références annuelles", async () => {
    const before = (await db.doc("students/s0").get()).data();
    expect(await execute()).toMatchObject({ complete: true, importedCount: 1 });
    const [target] = await targetStudents();
    expect(target.data()).toMatchObject({ schoolId: "school-a", schoolYearId: "new", matricule: "s0", parentId: "parent-a", className: "2ème Primaire", classId: "new-class", importedFromStudentId: "s0" });
    expect(target.data()).not.toHaveProperty("option");
    expect((await db.doc("students/s0").get()).data()).toEqual(before);
    expect((await db.doc("parents/parent-a").get()).data()).toMatchObject({ schoolYearId: "old", studentIds: ["s0", target.id] });
    expect((await db.doc("users/parent-user").get()).data()?.studentIds).toEqual(["s0", target.id]);
    expect((await db.doc("schoolYears/new").get()).data()?.studentsImportedFromArchivedYear).toBe(true);
  });
  it("refuse les doublons lors d'une seconde soumission et vérifie réellement le statut", async () => {
    await execute();
    expect(await execute({ mode: "inspect" })).toMatchObject({ complete: true, remaining: 0 });
    await execute();
    expect(await targetStudents()).toHaveLength(1);
    expect((await db.collection("auditLogs").get()).size).toBe(1);
  });
  it("récupère un faux indicateur historique avec zéro élève", async () => {
    await db.doc("schoolYears/new").update({ studentsImportedFromArchivedYear: true, studentsImportedFromYearId: "old" });
    expect(await execute({ mode: "inspect" })).toMatchObject({ status: "legacy-incomplete", complete: false, remaining: 2 });
    expect(await execute()).toMatchObject({ complete: true });
    expect(await targetStudents()).toHaveLength(1);
  });
  it("reconnaît une reprise partielle legacy sans écraser la fiche présente", async () => {
    await db.doc("students/s1").set(source("s1"));
    const existing = { ...importedStudentDocument(source("s0"), "school-a", "new", []), id: "legacy-existing", phone: "test-preserved" };
    await db.doc("students/legacy-existing").set(existing);
    await db.doc("schoolYears/new").update({ studentsImportedFromArchivedYear: true });
    expect(await execute({ mode: "inspect" })).toMatchObject({ complete: false, existingCount: 1 });
    await execute();
    expect(await targetStudents()).toHaveLength(2);
    expect((await db.doc("students/legacy-existing").get()).data()).toEqual(existing);
    expect((await db.doc("parents/parent-a").get()).data()?.studentIds).toContain("legacy-existing");
  });
  it("ne publie ni élève ni marqueur lorsqu'une transaction échoue avant commit", async () => {
    const failingDb = { doc: db.doc.bind(db), collection: db.collection.bind(db), runTransaction: (run: (transaction: unknown) => Promise<unknown>) => db.runTransaction(async (transaction) => {
      await run(transaction); throw new Error("Panne simulée avant commit");
    }) };
    await expect(importArchivedStudents({ db: failingDb, caller, body })).rejects.toThrow("Panne simulée");
    expect(await targetStudents()).toHaveLength(0);
    expect((await db.doc("schoolYears/new").get()).data()?.studentsImportedFromArchivedYear).not.toBe(true);
    expect(await execute()).toMatchObject({ complete: true });
  });
  it("sérialise deux imports concurrents sans double fiche ni double audit", async () => {
    await Promise.all([execute(), execute()]);
    expect(await targetStudents()).toHaveLength(1);
    expect((await db.collection("auditLogs").get()).size).toBe(1);
  }, 30_000);
  it("reste lisible en archive pour Admin/Secrétaire/Caissier, sans écriture d'élève ni fuite inter-école", async () => {
    for (const role of ["school_admin", "secretary", "cashier"]) {
      const client = environment.authenticatedContext(`${role}-reader`, { role, schoolId: "school-a" }).firestore();
      const archive = await assertSucceeds(getDocs(query(collection(client, "students"), where("schoolId", "==", "school-a"), where("schoolYearId", "==", "old"))));
      expect(archive.size).toBe(1);
      await assertFails(updateDoc(doc(client, "students", "s0"), { nom: "Modification interdite" }));
      await assertFails(getDoc(doc(client, "schoolYears", "foreign")));
    }
  });
});

describe("limites, sécurité et gros volumes", () => {
  it.each(["school_admin", "cashier", "parent", "coordination_admin", "unknown"])("refuse le rôle %s", async (role) => {
    await expect(execute({}, { ...caller, role })).rejects.toMatchObject({ code: "permission-denied" });
  });
  it.each([
    { sourceYearId: "new" }, { sourceYearId: "foreign" }, { sourceYearId: "missing" }, { schoolYearId: "old" }, { schoolId: "school-b" }, { confirmation: "incorrect" },
  ])("refuse un périmètre ou une confirmation invalide %j", async (changes) => { await expect(execute(changes)).rejects.toThrow(); expect(await targetStudents()).toHaveLength(0); });
  it("refuse un profil Secrétaire devenu inactif", async () => { await db.doc("users/secretary-a").update({ status: "inactive" }); await expect(execute()).rejects.toMatchObject({ code: "permission-denied" }); });
  it("traite la source vide sans marquer un import réussi", async () => { await db.doc("students/s0").delete(); expect(await execute({ mode: "inspect" })).toMatchObject({ status: "empty", complete: false }); await expect(execute()).rejects.toThrow("Aucun élève"); });
  it("répare les liens d'un import legacy complet sans recréer de parent/compte", async () => {
    await db.doc("students/legacy").set({ ...importedStudentDocument(source("s0"), "school-a", "new", []), id: "legacy" });
    await db.doc("schoolYears/new").update({ studentsImportedFromArchivedYear: true });
    await execute();
    expect(await execute({ mode: "inspect" })).toMatchObject({ complete: true, importedCount: 0 });
    expect((await db.collection("parents").get()).size).toBe(1);
    expect((await db.collection("users").where("role", "==", "parent").get()).size).toBe(1);
  });
  it("préserve le lien users.parentId d'un parent legacy sans userId", async () => {
    await db.doc("parents/parent-a").set({ id: "parent-a", schoolId: "school-a", schoolYearId: "old", studentIds: ["s0"] });
    await execute();
    const [target] = await targetStudents();
    expect((await db.doc("users/parent-user").get()).data()?.studentIds).toContain(target.id);
  });
  it("n'autorise pas une seconde source après un import legacy réel", async () => {
    await db.doc("students/legacy").set({ ...importedStudentDocument(source("s0"), "school-a", "new", []), id: "legacy" });
    await db.doc("schoolYears/new").update({ studentsImportedFromArchivedYear: true, studentsImportedFromYearId: "old" });
    await db.doc("schoolYears/older").set({ id: "older", schoolId: "school-a", status: "archived" });
    await db.doc("students/older-student").set({ ...source("older-student"), schoolYearId: "older" });
    await expect(execute({ sourceYearId: "older" })).rejects.toThrow("source précédente");
    expect(await targetStudents()).toHaveLength(1);
  });
  it("refuse un parent d'une autre école sans aucune écriture partielle", async () => {
    await db.doc("parents/parent-a").update({ schoolId: "school-b" });
    await expect(execute()).rejects.toThrow("parent source");
    expect(await targetStudents()).toHaveLength(0);
  });
  it("refuse l'import si l'année cible a été clôturée entre deux appels", async () => {
    await execute({ mode: "inspect" });
    await db.doc("schoolYears/new").update({ status: "archived" });
    await expect(execute()).rejects.toMatchObject({ code: "failed-precondition" });
    expect(await targetStudents()).toHaveLength(0);
  });
  it("importe plus de 500 élèves et reprend après un lot validé sans faux succès", async () => {
    for (let start = 1; start < 601; start += 300) {
      const batch = db.batch();
      for (let index = start; index < Math.min(start + 300, 601); index++) batch.set(db.doc(`students/s${index}`), source(`s${index}`));
      await batch.commit();
    }
    const first = await execute();
    // Le premier lot contient une classe structurée puis 79 élèves : 80
    // écritures annuelles primaires au total, jamais 80 par collection.
    expect(first).toMatchObject({ complete: false, importedCount: 79, remaining: 522 });
    expect((await db.doc("schoolYears/new").get()).data()?.studentsImportedFromArchivedYear).not.toBe(true);
    // A lost response / interrupted client is resumed from actual committed data.
    let result = first;
    for (let attempt = 0; !result.complete && attempt < 10; attempt++) result = await execute();
    expect(result).toMatchObject({ complete: true, importedCount: 601 });
    expect(await targetStudents()).toHaveLength(601);
    expect(new Set((await db.doc("parents/parent-a").get()).data()?.studentIds).size).toBe(602);
  }, 90_000);
});

describe("nouvelle matrice annuelle et continuité multi-modules", () => {
  async function replaceSourceStudent(changes: Partial<Student>) {
    await db.doc("students/s0").set({ ...source("s0"), ...changes });
  }

  // Lot 20 (décision du propriétaire) : le finaliste n'est plus laissé « ACTIVE »
  // dans l'ancienne année ; il est archivé avec un motif clair (origine 2c232bd).
  it("ne recrée pas un terminaliste de 4ème Humanité et l'archive avec son motif", async () => {
    await replaceSourceStudent({ className: "4ème Humanité", section: "Secondaire", option: "Sciences" });
    await db.doc("classes/terminal").set({ id: "terminal", schoolId: "school-a", schoolYearId: "new", name: "4ème Humanité", section: "Secondaire", active: true });
    expect(await execute()).toMatchObject({ complete: true, terminalExitCount: 1, promotedCount: 0 });
    expect(await targetStudents()).toHaveLength(0);
    expect((await db.doc("students/s0").get()).data()).toMatchObject({ status: "TRANSFERRED", exitReason: "Fin de scolarité", exitReasonDetails: "Finaliste : fin du cycle secondaire", searchArchived: true });
  });

  it.each(["TRANSFERRED", "DROPPED", "DECEASED"] as const)("ignore un élève %s sans le réactiver", async (status) => {
    await replaceSourceStudent({ status });
    expect(await execute()).toMatchObject({ complete: true, skippedCount: 1, promotedCount: 0 });
    expect(await targetStudents()).toHaveLength(0);
  });

  it("marque une fin de cycle établissement lorsque le CTEB n'est pas proposé", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["Primaire"] });
    await replaceSourceStudent({ className: "6ème Primaire", section: "Primaire" });
    await db.doc("classes/old-class").update({ name: "6ème Primaire" });
    await db.doc("classes/new-class").delete();
    expect(await execute()).toMatchObject({ complete: true, schoolCycleExitCount: 1, promotedCount: 0 });
    expect(await targetStudents()).toHaveLength(0);
  });

  it("promeut 8ème CTEB vers une 1ère Humanité structurée avec option vide", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["CTEB", "Secondaire"] });
    await replaceSourceStudent({ className: "8ème CTEB", section: "CTEB", option: "Ancienne option" });
    await db.doc("classes/old-class").update({ name: "8ème CTEB", section: "CTEB" });
    await db.doc("classes/new-class").set({ id: "new-class", schoolId: "school-a", schoolYearId: "new", name: "1ère Humanité", section: "Secondaire", active: true });
    expect(await execute()).toMatchObject({ complete: true, promotedCount: 1 });
    const [target] = await targetStudents();
    expect(target.data()).toMatchObject({ className: "1ère Humanité", classId: "new-class", status: "ACTIVE" });
    expect(target.data()).not.toHaveProperty("option");
    expect(target.data()).not.toHaveProperty("classOptionKey");
  });

  it("reconduit médical, frais et configuration pédagogique sans copier notes ni paiements", async () => {
    const records: Record<string, Record<string, unknown>> = {
      "studentMedicalRecords/s0": { id: "s0", studentId: "s0", schoolId: "school-a", schoolYearId: "old", allergies: "Arachide", observations: "Suivi annuel" },
      "feeTypes/fee-old": { id: "fee-old", schoolId: "school-a", schoolYearId: "old", name: "Minerval", amount: 125, className: "1ère Primaire" },
      "teachers/teacher-old": { id: "teacher-old", userId: "teacher-user", schoolId: "school-a", schoolYearId: "old", fullName: "Professeur A", status: "active" },
      "users/teacher-user": { id: "teacher-user", role: "teacher", schoolId: "school-a", status: "active", active: true },
      "subjects/subject-old": { id: "subject-old", schoolId: "school-a", schoolYearId: "old", name: "Mathématiques", active: true, classIds: ["old-class"] },
      "rooms/room-old": { id: "room-old", schoolId: "school-a", schoolYearId: "old", name: "Salle 1", active: true },
      "schedulePeriods/period-old": { id: "period-old", schoolId: "school-a", schoolYearId: "old", label: "P1", startTime: "08:00", endTime: "09:00", order: 1, type: "course", active: true },
      "pedagogicalAssignments/assignment-old": { id: "assignment-old", schoolId: "school-a", schoolYearId: "old", teacherId: "teacher-old", subjectId: "subject-old", classId: "old-class", preferredRoomId: "room-old", weeklyPeriods: 4, active: true },
      "timetables/timetable-old": { id: "timetable-old", schoolId: "school-a", schoolYearId: "old", version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true },
      "timetableEntries/entry-old": { id: "entry-old", scheduleId: "timetable-old", schoolId: "school-a", schoolYearId: "old", teacherId: "teacher-old", subjectId: "subject-old", classId: "old-class", assignmentId: "assignment-old", dayOfWeek: "monday", periodId: "period-old", roomId: "room-old" },
      "payments/payment-old": { id: "payment-old", schoolId: "school-a", schoolYearId: "old", studentId: "s0", feeTypeId: "fee-old", amount: 125 },
      "gradeEntries/grade-old": { id: "grade-old", schoolId: "school-a", schoolYearId: "old", studentId: "s0", score: 16 },
    };
    const batch = db.batch(); for (const [path, value] of Object.entries(records)) batch.set(db.doc(path), value); await batch.commit();
    expect(await execute()).toMatchObject({
      complete: true,
      promotedCount: 1,
      importedCollections: {
        studentMedicalRecords: 1,
        feeTypes: 1,
        pedagogicalAssignments: 1,
        timetableEntries: 1,
      },
    });
    const [targetStudent] = await targetStudents();
    expect((await db.doc(`studentMedicalRecords/${targetStudent.id}`).get()).data()).toMatchObject({ studentId: targetStudent.id, schoolYearId: "new", allergies: "Arachide", observations: "Suivi annuel" });
    const targetFees = await db.collection("feeTypes").where("schoolYearId", "==", "new").get();
    expect(targetFees.docs.map((item) => item.data())).toEqual([expect.objectContaining({ name: "Minerval", amount: 125 })]);
    const assignments = await db.collection("pedagogicalAssignments").where("schoolYearId", "==", "new").get();
    const entries = await db.collection("timetableEntries").where("schoolYearId", "==", "new").get();
    expect(assignments.size).toBe(1); expect(entries.size).toBe(1);
    expect((await db.doc("users/teacher-user").get()).data()?.storageAssignmentKeys).toEqual([
      `school-a/new/${assignments.docs[0].data().teacherId}/${assignments.docs[0].id}`,
    ]);
    expect(entries.docs[0].data()).toMatchObject({ dayOfWeek: "monday" });
    expect((await db.collection("payments").where("schoolYearId", "==", "new").get()).size).toBe(0);
    expect((await db.collection("gradeEntries").where("schoolYearId", "==", "new").get()).size).toBe(0);
    expect((await db.doc("gradeEntries/grade-old").get()).exists).toBe(true);
  });
});

describe("lot 20 : classes, options et cycles non organisés, finalistes", () => {
  const sourceAt = (id: string, changes: Partial<Student> = {}): Student => ({ ...source(id), ...changes });
  async function seed(records: Record<string, Record<string, unknown>>) {
    const batch = db.batch(); for (const [path, value] of Object.entries(records)) batch.set(db.doc(path), value); await batch.commit();
  }
  const groupKeyOf = async () => {
    const inspected = await execute({ mode: "inspect" }) as unknown as { groups: Array<{ key: string }> };
    return inspected.groups[0].key;
  };

  it("classe suivante absente dans un cycle configuré : décision requise, puis « Ouvrir la classe suivante »", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["Primaire"] });
    await db.doc("classes/new-class").delete();
    const inspected = await execute({ mode: "inspect" }) as unknown as Record<string, unknown> & { groups: Array<Record<string, unknown>> };
    expect(inspected.decisionRequired).toBe(true);
    expect(inspected.groups).toEqual([expect.objectContaining({ kind: "missing-class", sourceClassName: "1ère Primaire", targetClassName: "2ème Primaire", canOpen: true, students: [expect.objectContaining({ id: "s0" })] })]);
    await expect(execute()).rejects.toThrow("Décision requise");
    expect(await targetStudents()).toHaveLength(0);
    const key = String(inspected.groups[0].key);
    expect(await execute({ decisions: { [key]: "open" } })).toMatchObject({ complete: true, promotedCount: 1, archivedCount: 0 });
    const opened = (await db.collection("classes").where("schoolYearId", "==", "new").where("name", "==", "2ème Primaire").get()).docs;
    expect(opened).toHaveLength(1);
    expect(opened[0].data()).toMatchObject({ schoolId: "school-a", active: true, section: "Primaire" });
    const [target] = await targetStudents();
    expect(target.data()).toMatchObject({ className: "2ème Primaire", classId: opened[0].id, status: "ACTIVE" });
    expect((await db.doc("students/s0").get()).data()?.status).toBe("ACTIVE");
    expect((await db.doc(`archivedStudentImports/${(await db.collection("archivedStudentImports").get()).docs[0].id}`).get()).data()?.decisions).toEqual({ [key]: "open" });
  });

  it("« Les élèves quittent l'école » archive la fiche de l'ancienne année avec le motif et le repère annualExit", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["Primaire"] });
    await db.doc("classes/new-class").delete();
    const key = await groupKeyOf();
    expect(await execute({ decisions: { [key]: "leave" } })).toMatchObject({ complete: true, promotedCount: 0, archivedCount: 1 });
    expect(await targetStudents()).toHaveLength(0);
    const archived = (await db.doc("students/s0").get()).data();
    expect(archived).toMatchObject({ schoolYearId: "old", status: "TRANSFERRED", exitReason: "Autre", exitReasonDetails: "Fin de parcours dans l'école : classe suivante non organisée", searchArchived: true });
    expect(typeof archived?.deletedAt).toBe("string");
    expect(archived?.annualExit).toMatchObject({ kind: "missing-class", targetSchoolYearId: "new", decidedBy: "secretary-a" });
    expect((await db.doc("parents/parent-a").get()).data()?.studentIds).toEqual(["s0"]);
  });

  it("cycle suivant absent : archivage par défaut « cycle CTEB non organisé », ou ouverture sur décision", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["Primaire"] });
    await seed({ "students/s0": sourceAt("s0", { className: "6ème Primaire" }), "students/s1": sourceAt("s1", { className: "6ème Primaire" }), "classes/old-class": { id: "old-class", schoolId: "school-a", schoolYearId: "old", name: "6ème Primaire" } });
    await db.doc("classes/new-class").delete();
    const inspected = await execute({ mode: "inspect" }) as unknown as { decisionRequired: boolean; groups: Array<Record<string, unknown>> };
    expect(inspected.decisionRequired).toBe(false);
    expect(inspected.groups).toEqual([expect.objectContaining({ kind: "missing-cycle", section: "CTEB", targetClassName: "7ème CTEB", defaultDecision: "leave" })]);
    expect(await execute({ retainedStudentIds: ["s1"] })).toMatchObject({ complete: true, schoolCycleExitCount: 1, archivedCount: 1, retainedCount: 1 });
    expect((await db.doc("students/s0").get()).data()).toMatchObject({ status: "TRANSFERRED", exitReason: "Autre", exitReasonDetails: "Fin de parcours dans l'école : cycle CTEB non organisé" });
    expect((await db.doc("students/s1").get()).data()).toEqual(sourceAt("s1", { className: "6ème Primaire" }));
  });

  it("cycle suivant absent ouvert par la Secrétaire : classe 7ème CTEB créée et élèves promus", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["Primaire"] });
    await seed({ "students/s0": sourceAt("s0", { className: "6ème Primaire" }), "classes/old-class": { id: "old-class", schoolId: "school-a", schoolYearId: "old", name: "6ème Primaire" } });
    await db.doc("classes/new-class").delete();
    const key = await groupKeyOf();
    expect(await execute({ decisions: { [key]: "open" } })).toMatchObject({ complete: true, promotedCount: 1, archivedCount: 0 });
    const [target] = await targetStudents();
    expect(target.data()).toMatchObject({ className: "7ème CTEB", section: "CTEB" });
    expect((await db.doc(`classes/${target.data().classId}`).get()).data()).toMatchObject({ name: "7ème CTEB", schoolYearId: "new" });
  });

  describe("option qui s'arrête", () => {
    beforeEach(async () => {
      await db.doc("schools/school-a").update({ educationLevels: ["Secondaire"], schoolOptions: ["Sciences", "Commerciale"] });
      await db.doc("classes/old-class").delete(); await db.doc("classes/new-class").delete();
      await seed({
        "classes/old-h2": { id: "old-h2", schoolId: "school-a", schoolYearId: "old", name: "2ème Humanité", active: true },
        "classes/old-h2-sci": { id: "old-h2-sci", schoolId: "school-a", schoolYearId: "old", name: "2ème Humanité - Sciences - A", parentClassId: "old-h2", classOptionKey: "old-h2::Sciences", subClassLabel: "A", active: true },
        "classes/new-h3": { id: "new-h3", schoolId: "school-a", schoolYearId: "new", name: "3ème Humanité", active: true },
        "classes/new-h3-com": { id: "new-h3-com", schoolId: "school-a", schoolYearId: "new", name: "3ème Humanité - Commerciale - A", parentClassId: "new-h3", classOptionKey: "new-h3::Commerciale", subClassLabel: "A", active: true },
        "students/s0": sourceAt("s0", { className: "2ème Humanité", section: "Secondaire", option: "Sciences", classId: "old-h2", classOptionKey: "old-h2::Sciences" }),
      });
    });

    it("ne monte plus silencieusement sans option : décision requise", async () => {
      const inspected = await execute({ mode: "inspect" }) as unknown as { decisionRequired: boolean; groups: Array<Record<string, unknown>> };
      expect(inspected.decisionRequired).toBe(true);
      expect(inspected.groups).toEqual([expect.objectContaining({ kind: "missing-option", sourceClassName: "2ème Humanité", option: "Sciences", targetClassName: "3ème Humanité" })]);
      await expect(execute()).rejects.toThrow("Décision requise");
      expect(await targetStudents()).toHaveLength(0);
    });

    it("« Ouvrir » crée l'option dans la nouvelle année et y place l'élève", async () => {
      const key = await groupKeyOf();
      expect(await execute({ decisions: { [key]: "open" } })).toMatchObject({ complete: true, promotedCount: 1 });
      const [target] = await targetStudents();
      expect(target.data()).toMatchObject({ className: "3ème Humanité", classId: "new-h3", classOptionKey: "new-h3::Sciences", option: "Sciences" });
      const option = (await db.collection("classes").where("classOptionKey", "==", "new-h3::Sciences").get()).docs;
      expect(option).toHaveLength(1);
      expect(option[0].data()).toMatchObject({ parentClassId: "new-h3", schoolYearId: "new", subClassLabel: "B", active: true });
    });

    it("« Quitter » archive avec le motif « classe suivante non organisée »", async () => {
      const key = await groupKeyOf();
      expect(await execute({ decisions: { [key]: "leave" } })).toMatchObject({ complete: true, archivedCount: 1 });
      expect((await db.doc("students/s0").get()).data()).toMatchObject({ status: "TRANSFERRED", exitReasonDetails: "Fin de parcours dans l'école : classe suivante non organisée" });
    });
  });

  it("finalistes listés, un finaliste gardé est mis en attente de l'Examen d'État, jamais compté comme départ", async () => {
    await seed({ "students/s0": sourceAt("s0", { className: "4ème Humanité", option: "Sciences" }), "students/s1": sourceAt("s1", { className: "4ème Humanité", option: "Sciences" }) });
    const inspected = await execute({ mode: "inspect" }) as unknown as { finalists: Array<{ id: string }> };
    expect(inspected.finalists.map((item) => item.id).sort()).toEqual(["s0", "s1"]);
    expect(await execute({ retainedStudentIds: ["s1"] })).toMatchObject({ complete: true, terminalExitCount: 2, archivedCount: 1, retainedCount: 0, examPendingCount: 1 });
    expect((await db.doc("students/s0").get()).data()).toMatchObject({ status: "TRANSFERRED", exitReason: "Fin de scolarité" });
    expect((await db.doc("students/s1").get()).data()).toMatchObject({ status: "TRANSFERRED", exitReasonDetails: "En attente des résultats de l'Examen d'État", annualExit: { kind: "exam-pending" } }); expect((await db.collection("examPendingStudents").where("sourceStudentId", "==", "s1").get()).size).toBe(1);
  });

  it("liste les élèves entrant en 1ère Humanité sans option", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["CTEB", "Secondaire"] });
    await seed({ "students/s0": sourceAt("s0", { className: "8ème CTEB", section: "CTEB" }), "classes/new-class": { id: "new-class", schoolId: "school-a", schoolYearId: "new", name: "1ère Humanité", active: true } });
    const inspected = await execute({ mode: "inspect" }) as unknown as { withoutOption: Array<{ id: string }> };
    expect(inspected.withoutOption.map((item) => item.id)).toEqual(["s0"]);
  });

  it("import interrompu puis repris sans doublon, avec les décisions enregistrées", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["Primaire"] });
    await db.doc("classes/new-class").delete();
    const batch = db.batch();
    for (let index = 1; index <= 90; index++) batch.set(db.doc(`students/s${index}`), source(`s${index}`));
    await batch.commit();
    const key = await groupKeyOf();
    const first = await execute({ decisions: { [key]: "leave" } });
    expect(first).toMatchObject({ complete: false });
    // Reprise sans renvoyer les décisions : celles de la fiche de suivi s'appliquent.
    let result = first;
    for (let attempt = 0; !result.complete && attempt < 5; attempt++) result = await execute();
    expect(result).toMatchObject({ complete: true });
    const archived = await db.collection("students").where("schoolYearId", "==", "old").where("status", "==", "TRANSFERRED").get();
    expect(archived.size).toBe(91);
    expect(await targetStudents()).toHaveLength(0);
    expect((await db.collection("auditLogs").get()).size).toBe(1);
    await expect(execute({ decisions: { [key]: "open" } })).resolves.toMatchObject({ complete: true });
    expect(await targetStudents()).toHaveLength(0);
  }, 60_000);

  it("refuse de changer les décisions d'un import déjà commencé", async () => {
    await db.doc("schools/school-a").update({ educationLevels: ["Primaire"] });
    await db.doc("classes/new-class").delete();
    const batch = db.batch();
    for (let index = 1; index <= 90; index++) batch.set(db.doc(`students/s${index}`), source(`s${index}`));
    await batch.commit();
    const key = await groupKeyOf();
    await execute({ decisions: { [key]: "leave" } });
    await expect(execute({ decisions: { [key]: "open" } })).rejects.toThrow("autres décisions");
  }, 30_000);
});

describe("réinscription annuelle d'un terminaliste", () => {
  const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a" };
  const request = (changes: Record<string, unknown> = {}, actor = admin) => reenrollTerminalStudent({ db, caller: actor, body: { schoolId: "school-a", sourceStudentId: "s0", mode: "reenroll", confirmation: "REINSCRIRE CET ELEVE", examResultConfirmed: true, ...changes } });
  beforeEach(async () => {
    await db.doc("users/admin-a").set({ ...admin, status: "active" });
    await db.doc("schoolYears/old").update({ name: "2026-2027" });
    await db.doc("schoolYears/new").update({ name: "2027-2028" });
    await db.doc("students/s0").set({ ...source("s0"), className: "4ème Humanité", section: "Secondaire", option: "Sciences" });
    await db.doc("classes/terminal-target").set({ id: "terminal-target", schoolId: "school-a", schoolYearId: "new", name: "4ème Humanité", section: "Secondaire", active: true });
    await db.doc("studentMedicalRecords/s0").set({ id: "s0", studentId: "s0", schoolId: "school-a", schoolYearId: "old", allergies: "Pénicilline" });
  });

  it("crée une seule fiche annuelle, conserve matricule/parent/médical et écrit un audit unique", async () => {
    const before = (await db.doc("students/s0").get()).data();
    const [first, second] = await Promise.all([request(), request()]);
    expect([first.status, second.status]).toContain("reenrolled");
    const targets = await targetStudents(); expect(targets).toHaveLength(1);
    expect(targets[0].data()).toMatchObject({ matricule: "s0", parentId: "parent-a", className: "4ème Humanité", classId: "terminal-target", option: "Sciences", status: "ACTIVE" });
    expect((await db.doc(`studentMedicalRecords/${targets[0].id}`).get()).data()).toMatchObject({ allergies: "Pénicilline", studentId: targets[0].id, schoolYearId: "new" });
    const { terminalDecision, ...sourceAfter } = (await db.doc("students/s0").get()).data() ?? {};
    expect(sourceAfter).toEqual(before);
    expect(terminalDecision).toMatchObject({ type: "reenrolled", targetStudentId: targets[0].id, targetSchoolYearId: "new" });
    expect((await db.collection("auditLogs").where("eventType", "==", "student.terminal_reenrolled").get()).size).toBe(1);
    expect(new Set((await db.doc("parents/parent-a").get()).data()?.studentIds).size).toBe(2);
  }, 15_000);

  it.each(["cashier", "discipline_director", "study_director", "parent", "coordination_admin", "sub_coordination_admin"])("refuse le rôle %s", async (role) => {
    await expect(request({}, { ...admin, role })).rejects.toMatchObject({ code: "permission-denied" });
    expect(await targetStudents()).toHaveLength(0);
  });

  it("refuse une décision officielle non confirmée ou une confirmation incorrecte", async () => {
    await expect(request({ examResultConfirmed: false })).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(request({ examResultConfirmed: undefined })).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(request({ confirmation: "REINSCRIRE" })).rejects.toMatchObject({ code: "invalid-argument" });
    expect(await targetStudents()).toHaveLength(0);
  });

  it("refuse autre école, année active absente et classe cible absente", async () => {
    await expect(request({ schoolId: "school-b" })).rejects.toThrow();
    await db.doc("schools/school-a").update({ activeSchoolYearId: "missing" });
    await expect(request()).rejects.toThrow("année cible");
    await db.doc("schools/school-a").update({ activeSchoolYearId: "new" });
    await db.doc("classes/terminal-target").delete();
    await expect(request()).rejects.toThrow();
    expect(await targetStudents()).toHaveLength(0);
  });
});

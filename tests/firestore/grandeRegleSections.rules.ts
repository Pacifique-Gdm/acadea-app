import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, setDoc, where, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Grande règle par section (PRÉPARÉE, NON PUBLIÉE, 14/12/2026) : classes, horaires, créneaux et présences.
// Règle unique : toutes les sections = toute l'école ; sinon ses sections seulement ; sans section = rien ;
// autre école = rien. Administrateur, Secrétaire, Enseignant : inchangés. L'essai tourne sur firestore.rules
// ET sur firestore.sections-commun.rules (même règle + « enseignants par section »).
const ALL = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

for (const rulesFile of ["firestore.rules", "firestore.sections-commun.rules"]) {
  describe(`grande règle par section (${rulesFile})`, () => {
    let env: RulesTestEnvironment;
    const seed = (path: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
    const as = (uid: string, role: string, schoolId = "school-a") => env.authenticatedContext(uid, { role, schoolId }).firestore();
    const readable = async (database: Firestore, path: string, ids: string[]) => {
      const visible: string[] = [];
      for (const id of ids) {
        try { await getDoc(doc(database, path, id)); visible.push(id); } catch { /* refusé */ }
      }
      return visible;
    };
    const scoped = (database: Firestore, path: string, ...extra: ReturnType<typeof where>[]) =>
      getDocs(query(collection(database, path), where("schoolId", "==", "school-a"), where("schoolYearId", "==", "year-a"), ...extra));

    const classes = ["c-mat", "c-prim", "c-sec", "c-sans", "c-b"];
    const timetables = ["t-ecole", "t-prim", "t-sec"];
    const entries = ["e-prim", "e-sec", "e-ecole-prim", "e-ecole-sec", "e-ecole-sans"];
    const attendance = ["a-prim", "a-sec", "a-sans"];

    beforeAll(async () => {
      env = await initializeTestEnvironment({
        projectId: rulesFile === "firestore.rules" ? "demo-grande-regle-sections" : "demo-grande-regle-sections-commun",
        firestore: { rules: readFileSync(rulesFile, "utf8") },
      });
    }, 30_000);
    beforeEach(async () => {
      await env.clearFirestore();
      await seed("schools/school-a", { schoolType: "Mixte", status: "active" });
      await seed("schools/school-b", { schoolType: "Mixte", status: "active" });
      const user = (id: string, role: string, extra: Record<string, unknown> = {}, schoolId = "school-a") =>
        seed(`users/${id}`, { schoolId, role, status: "active", ...extra });
      await user("dir-prim", "study_director", { sectionIds: ["Primaire"] });
      await user("dir-deux", "study_director", { sectionIds: ["Maternelle", "Primaire"] });
      await user("dir-ancien", "study_director", { section: "Secondaire" });
      await user("prefet", "study_director", { sectionIds: ALL });
      await user("dir-sans", "study_director", { sectionIds: [] });
      await user("disc-prim", "discipline_director", { sectionIds: ["Primaire"] });
      await user("disc-tout", "discipline_director", { sectionIds: ALL });
      await user("disc-sans", "discipline_director");
      await user("admin", "school_admin");
      await user("secretaire", "secretary");
      await user("enseignant", "teacher");
      await user("prefet-b", "study_director", { sectionIds: ALL }, "school-b");
      await user("disc-b", "discipline_director", { sectionIds: ALL }, "school-b");

      const year = { schoolId: "school-a", schoolYearId: "year-a" };
      await seed("classes/c-mat", { ...year, name: "1re maternelle", section: "Maternelle" });
      await seed("classes/c-prim", { ...year, name: "1re primaire", section: "Primaire" });
      await seed("classes/c-sec", { ...year, name: "1re secondaire", section: "Secondaire" });
      await seed("classes/c-sans", { ...year, name: "Ancienne classe" });
      await seed("classes/c-b", { schoolId: "school-b", schoolYearId: "year-b", name: "Autre école", section: "Primaire" });

      const published = { ...year, status: "PUBLISHED", activePublished: true, activeDraft: false, version: 1 };
      await seed("timetables/t-ecole", { ...published, id: "t-ecole" });
      await seed("timetables/t-prim", { ...published, id: "t-prim", sectionId: "Primaire" });
      await seed("timetables/t-sec", { ...published, id: "t-sec", sectionId: "Secondaire" });

      await seed("timetableEntries/e-prim", { ...year, scheduleId: "t-prim", classId: "c-prim", teacherId: "x" });
      await seed("timetableEntries/e-sec", { ...year, scheduleId: "t-sec", classId: "c-sec", teacherId: "x" });
      await seed("timetableEntries/e-ecole-prim", { ...year, scheduleId: "t-ecole", classId: "c-prim", section: "Primaire", teacherId: "x" });
      await seed("timetableEntries/e-ecole-sec", { ...year, scheduleId: "t-ecole", classId: "c-sec", section: "Secondaire", teacherId: "x" });
      await seed("timetableEntries/e-ecole-sans", { ...year, scheduleId: "t-ecole", classId: "c-sans", teacherId: "x" });

      await seed("attendance/a-prim", { ...year, studentId: "s1", attendanceDate: "2026-12-14", status: "present", section: "Primaire" });
      await seed("attendance/a-sec", { ...year, studentId: "s2", attendanceDate: "2026-12-14", status: "present", section: "Secondaire" });
      await seed("attendance/a-sans", { ...year, studentId: "s3", attendanceDate: "2026-12-14", status: "present" });

      await seed("grades/g1", { ...year, studentId: "s1", value: 12 });
    });
    afterAll(() => env.cleanup(), 30_000);

    describe("classes", () => {
      it("Directeur d'une section : seulement sa section", async () => {
        expect(await readable(as("dir-prim", "study_director"), "classes", classes)).toEqual(["c-prim"]);
      });
      it("Directeur de deux sections, et ancien champ « section »", async () => {
        expect(await readable(as("dir-deux", "study_director"), "classes", classes)).toEqual(["c-mat", "c-prim"]);
        expect(await readable(as("dir-ancien", "study_director"), "classes", classes)).toEqual(["c-sec"]);
      });
      it("Préfet de toutes les sections : toute l'école, classe sans section comprise ; jamais l'autre école", async () => {
        expect(await readable(as("prefet", "study_director"), "classes", classes)).toEqual(["c-mat", "c-prim", "c-sec", "c-sans"]);
      });
      it("compte sans section : rien", async () => {
        expect(await readable(as("dir-sans", "study_director"), "classes", classes)).toEqual([]);
      });
      it("autre école : rien", async () => {
        expect(await readable(as("prefet-b", "study_director", "school-b"), "classes", classes)).toEqual(["c-b"]);
      });
      it("liste : bornée par section pour un Directeur limité, toute l'école pour le Préfet", async () => {
        const limited = await assertSucceeds(scoped(as("dir-prim", "study_director"), "classes", where("section", "in", ["Primaire"])));
        expect(limited.docs.map((item) => item.id)).toEqual(["c-prim"]);
        await assertFails(scoped(as("dir-prim", "study_director"), "classes"));
        expect((await assertSucceeds(scoped(as("prefet", "study_director"), "classes"))).size).toBe(4);
      });
      it("Administrateur, Secrétaire et Enseignant : inchangés (toute l'école)", async () => {
        for (const [uid, role] of [["admin", "school_admin"], ["secretaire", "secretary"], ["enseignant", "teacher"]]) {
          expect(await readable(as(uid, role), "classes", classes)).toEqual(["c-mat", "c-prim", "c-sec", "c-sans"]);
        }
      });
    });

    describe("horaires", () => {
      it("Directeur d'une section : horaire de l'école et horaire de sa section", async () => {
        expect(await readable(as("dir-prim", "study_director"), "timetables", timetables)).toEqual(["t-ecole", "t-prim"]);
      });
      it("Préfet : tout ; sans section : rien ; autre école : rien", async () => {
        expect(await readable(as("prefet", "study_director"), "timetables", timetables)).toEqual(timetables);
        expect(await readable(as("dir-sans", "study_director"), "timetables", timetables)).toEqual([]);
        expect(await readable(as("prefet-b", "study_director", "school-b"), "timetables", timetables)).toEqual([]);
      });
      it("Directeur de discipline : horaire publié de l'école et de sa section ; sans section : rien", async () => {
        expect(await readable(as("disc-prim", "discipline_director"), "timetables", timetables)).toEqual(["t-ecole", "t-prim"]);
        expect(await readable(as("disc-tout", "discipline_director"), "timetables", timetables)).toEqual(timetables);
        expect(await readable(as("disc-sans", "discipline_director"), "timetables", timetables)).toEqual([]);
        expect(await readable(as("disc-b", "discipline_director", "school-b"), "timetables", timetables)).toEqual([]);
      });
      it("liste : par section pour un Directeur limité, toute l'école pour le Préfet", async () => {
        await assertSucceeds(scoped(as("dir-prim", "study_director"), "timetables", where("sectionId", "in", ["Primaire"])));
        await assertFails(scoped(as("dir-prim", "study_director"), "timetables"));
        expect((await assertSucceeds(scoped(as("prefet", "study_director"), "timetables"))).size).toBe(3);
      });
      it("Administrateur et Secrétaire : inchangés", async () => {
        expect(await readable(as("admin", "school_admin"), "timetables", timetables)).toEqual(timetables);
        expect(await readable(as("secretaire", "secretary"), "timetables", timetables)).toEqual(timetables);
      });
    });

    describe("créneaux d'horaire", () => {
      it("Directeur d'une section : créneaux de son horaire de section et créneaux marqués de sa section", async () => {
        expect(await readable(as("dir-prim", "study_director"), "timetableEntries", entries)).toEqual(["e-prim", "e-ecole-prim"]);
      });
      it("Préfet : tout ; sans section : rien ; autre école : rien", async () => {
        expect(await readable(as("prefet", "study_director"), "timetableEntries", entries)).toEqual(entries);
        expect(await readable(as("dir-sans", "study_director"), "timetableEntries", entries)).toEqual([]);
        expect(await readable(as("prefet-b", "study_director", "school-b"), "timetableEntries", entries)).toEqual([]);
      });
      it("Directeur de discipline : même règle sur les horaires publiés", async () => {
        expect(await readable(as("disc-prim", "discipline_director"), "timetableEntries", entries)).toEqual(["e-prim", "e-ecole-prim"]);
        expect(await readable(as("disc-tout", "discipline_director"), "timetableEntries", entries)).toEqual(entries);
        expect(await readable(as("disc-sans", "discipline_director"), "timetableEntries", entries)).toEqual([]);
      });
      it("liste : créneaux marqués de sa section acceptés ; toute l'école refusée au Directeur limité", async () => {
        await assertSucceeds(scoped(as("dir-prim", "study_director"), "timetableEntries", where("section", "in", ["Primaire"])));
        await assertFails(scoped(as("dir-prim", "study_director"), "timetableEntries"));
        expect((await assertSucceeds(scoped(as("prefet", "study_director"), "timetableEntries"))).size).toBe(5);
      });
      it("Administrateur et Secrétaire : inchangés", async () => {
        expect(await readable(as("admin", "school_admin"), "timetableEntries", entries)).toEqual(entries);
        expect(await readable(as("secretaire", "secretary"), "timetableEntries", entries)).toEqual(entries);
      });
    });

    describe("présences", () => {
      it("Directeur de discipline d'une section : seulement les fiches de sa section", async () => {
        expect(await readable(as("disc-prim", "discipline_director"), "attendance", attendance)).toEqual(["a-prim"]);
      });
      it("toutes les sections : tout ; sans section : rien ; autre école : rien", async () => {
        expect(await readable(as("disc-tout", "discipline_director"), "attendance", attendance)).toEqual(attendance);
        expect(await readable(as("disc-sans", "discipline_director"), "attendance", attendance)).toEqual([]);
        expect(await readable(as("disc-b", "discipline_director", "school-b"), "attendance", attendance)).toEqual([]);
      });
      it("liste : bornée par section pour le Directeur limité, toute l'école pour celui de toutes les sections", async () => {
        await assertSucceeds(scoped(as("disc-prim", "discipline_director"), "attendance", where("section", "in", ["Primaire"])));
        await assertFails(scoped(as("disc-prim", "discipline_director"), "attendance"));
        expect((await assertSucceeds(scoped(as("disc-tout", "discipline_director"), "attendance"))).size).toBe(3);
      });
      it("Administrateur et Secrétaire : inchangés ; Directeur des études : toujours rien", async () => {
        expect(await readable(as("admin", "school_admin"), "attendance", attendance)).toEqual(attendance);
        expect(await readable(as("secretaire", "secretary"), "attendance", attendance)).toEqual(attendance);
        expect(await readable(as("prefet", "study_director"), "attendance", attendance)).toEqual([]);
      });
    });

    describe("cotes (inchangées : aucun rôle à sections ne les lit directement)", () => {
      it("Directeurs et Préfet refusés, Administrateur accepté", async () => {
        await assertFails(getDoc(doc(as("prefet", "study_director"), "grades", "g1")));
        await assertFails(getDoc(doc(as("disc-tout", "discipline_director"), "grades", "g1")));
        await assertFails(getDoc(doc(as("enseignant", "teacher"), "grades", "g1")));
        await assertSucceeds(getDoc(doc(as("admin", "school_admin"), "grades", "g1")));
      });
    });
  });
}

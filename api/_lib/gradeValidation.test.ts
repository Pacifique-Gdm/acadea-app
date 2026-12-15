import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { executeGradePublication } from "./gradePublication.js";
import { resolveClassTitular } from "./classTitular.js";

type Row = { id: string; [key: string]: unknown };

// Même base en mémoire que gradePublication.test.ts, avec doc().set() pour la validation.
function fixture() {
  const records: Record<string, Row[]> = {
    schools: [{ id: "s", status: "active", activeSchoolYearId: "y", currency: "CDF", educationLevels: ["Primaire", "Secondaire"] }],
    schoolYears: [{ id: "y", schoolId: "s", name: "2027-2028", status: "active", currency: "CDF" }],
    users: [
      { id: "director", role: "study_director", schoolId: "s", active: true, sectionIds: ["Primaire"] },
      { id: "prefect", role: "study_director", studyFunction: "prefect_of_studies", name: "Jean Kasa", schoolId: "s", active: true, sectionIds: ["Primaire"] },
      { id: "prefect-sec", role: "study_director", studyFunction: "prefect_of_studies", name: "Marie Sec", schoolId: "s", active: true, sectionIds: ["Secondaire"] },
      { id: "parent-user", role: "parent", schoolId: "s", parentId: "parent", active: true },
    ],
    classes: [{ id: "class", schoolId: "s", schoolYearId: "y", name: "3ème Primaire", section: "Primaire", active: true }],
    students: [{ id: "student", schoolId: "s", schoolYearId: "y", classId: "class", className: "3ème Primaire", section: "Primaire", status: "ACTIVE", nom: "Test", postnom: "", prenom: "Aline" }],
    subjects: [{ id: "math", schoolId: "s", schoolYearId: "y", name: "Mathématiques" }],
    pedagogicalAssignments: [{ id: "assignment", schoolId: "s", schoolYearId: "y", classId: "class", subjectId: "math", teacherId: "teacher", active: true }],
    courseGradingConfigs: [{ id: "config", schoolId: "s", schoolYearId: "y", classId: "class", subjectId: "math", gradingSlot: "period_1", maxScore: 20 }],
    gradeEntries: [{ id: "grade", schoolId: "s", schoolYearId: "y", classId: "class", subjectId: "math", studentId: "student", gradingSlot: "period_1", status: "graded", score: 12, maxScoreSnapshot: 20 }],
    parents: [{ id: "parent", schoolId: "s", schoolYearId: "y", studentIds: ["student"], status: "active" }],
    feeTypes: [], payments: [], gradePublicationRuns: [], publishedGradeResults: [], notifications: [], gradeValidations: [],
  };
  const writes: string[] = [];
  const getRow = (path: string) => { const [collection, id] = path.split("/"); return records[collection]?.find((item) => item.id === id); };
  const snapshot = (row: Row | undefined) => ({ id: row?.id, exists: Boolean(row), data: () => row });
  const write = (path: string, row: Row, merge = false) => {
    const [collection, id] = path.split("/");
    records[collection] ??= [];
    const index = records[collection].findIndex((item) => item.id === id);
    if (index < 0) records[collection].push({ ...row, id });
    else records[collection][index] = merge ? { ...records[collection][index], ...row } : { ...row, id };
    writes.push(path);
  };
  const db = {
    doc: (path: string) => ({ path, get: async () => snapshot(getRow(path)), set: async (row: Row, options?: { merge?: boolean }) => write(path, row, options?.merge === true) }),
    collection: (collection: string) => {
      const query = (conditions: Array<[string, string, unknown]>): unknown => ({
        where: (field: string, op: string, value: unknown) => query([...conditions, [field, op, value]]),
        limit: () => query(conditions),
        get: async () => ({ docs: (records[collection] ?? []).filter((row) => conditions.every(([field, op, value]) =>
          op === "in" ? (value as unknown[]).includes(row[field]) : op === "array-contains" ? Array.isArray(row[field]) && row[field].includes(value) : row[field] === value)).map(snapshot) }),
      });
      return query([]);
    },
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
      const queued: Array<() => void> = [];
      const transaction = {
        get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
        create: (ref: { path: string }, row: Row) => queued.push(() => write(ref.path, row)),
        set: (ref: { path: string }, row: Row) => queued.push(() => write(ref.path, row)),
        update: (ref: { path: string }, row: Row) => queued.push(() => write(ref.path, row, true)),
      };
      const result = await callback(transaction);
      queued.forEach((operation) => operation());
      return result;
    },
  };
  return { db, records, writes };
}

const director = { uid: "director", role: "study_director", schoolId: "s" };
const prefect = { uid: "prefect", role: "study_director", schoolId: "s" };
const base = { schoolId: "s", schoolYearId: "y" };
const publish = { ...base, action: "grades-publish", classId: "class", slot: "period_1", requestId: "request_1234567890" };
const status = (db: unknown, caller = director) => executeGradePublication({ db, caller, body: { ...base, action: "grades-validation-status", classId: "class" } });
const validate = async (db: unknown, caller = prefect) => {
  const current = await status(db, caller);
  return executeGradePublication({ db, caller, body: { ...base, action: "grades-validation-validate", classId: "class", slot: "period_1", expectedFingerprint: current.validations.period_1.fingerprint } });
};

// Oui de Pacifique (15/12/2026, « Oui pour le lot 1 ») : le TITULAIRE valide, à la place du Préfet.
const titular = { uid: "titular-user", role: "teacher", schoolId: "s" };
/** Même base, avec l'enseignant de la classe (Primaire : seul enseignant, donc titulaire d'office). */
function titularFixture() {
  const { db, records, writes } = fixture();
  records.teachers = [{ id: "teacher", schoolId: "s", schoolYearId: "y", userId: "titular-user", status: "active" }];
  records.users.push({ id: "titular-user", role: "teacher", schoolId: "s", active: true, name: "Paul Kabongo" });
  type Ref = { set: (row: Row, options?: { merge?: boolean }) => Promise<void> };
  const batch = () => {
    const queued: Array<() => Promise<void>> = [];
    return { set: (ref: Ref, row: Row, options?: { merge?: boolean }) => { queued.push(() => ref.set(row, options)); }, commit: async () => { for (const run of queued) await run(); } };
  };
  // Le nombre de fiches trouvées (`size`), lu par le contrôle de l'enseignant connecté.
  type Query = { where: (field: string, op: string, value: unknown) => Query; limit: () => Query; get: () => Promise<{ docs: unknown[] }> };
  const sized = (query: Query): Query => ({
    where: (field, op, value) => sized(query.where(field, op, value)), limit: () => sized(query.limit()),
    get: async () => { const found = await query.get(); return { ...found, size: found.docs.length }; },
  });
  return { db: { ...db, batch, collection: (name: string) => sized(db.collection(name) as Query) }, records, writes };
}

describe("validation exigée pour toute classe, par son titulaire", () => {
  it("calcul : titulaire désigné, enseignant unique au Primaire, enseignant inactif, autre classe", () => {
    const schoolClass = { id: "class", schoolId: "s" };
    const course = (teacherId: string, classId = "class") => ({ classId, teacherId, active: true });
    const find = (section: string, options: object) => resolveClassTitular({ schoolClass, section, titulars: [], assignments: [], activeTeacherIds: new Set(["t1", "t2"]), ...options });
    const named = [{ classId: "class", teacherId: "t1", active: true }];
    expect(find("Secondaire", { titulars: named })).toEqual({ teacherId: "t1", designated: true });
    expect(find("Secondaire", { assignments: [course("t1")] })).toBeUndefined();
    expect(find("Primaire", { assignments: [course("t1")] })).toEqual({ teacherId: "t1", designated: false });
    expect(find("Primaire", { assignments: [course("t1"), course("t2")] })).toBeUndefined();
    expect(find("Secondaire", { titulars: named, activeTeacherIds: new Set(["t2"]) })).toBeUndefined();
    expect(find("Primaire", { assignments: [course("t1", "autre")] })).toBeUndefined();
  });

  it("classe sans section connue : seul un titulaire désigné compte", () => {
    const input = { schoolClass: { id: "class" }, section: undefined, assignments: [{ classId: "class", teacherId: "t1", active: true }], activeTeacherIds: new Set(["t1"]) };
    expect(resolveClassTitular({ ...input, titulars: [] })).toBeUndefined();
    expect(resolveClassTitular({ ...input, titulars: [{ classId: "class", teacherId: "t1", active: true }] })).toEqual({ teacherId: "t1", designated: true });
  });

  it("sans Préfet pour la section : la validation du titulaire est exigée aussi", async () => {
    const { db, records } = titularFixture();
    records.users = records.users.filter((user) => user.id !== "prefect");
    expect((await status(db)).validations.period_1).toMatchObject({ validated: false });
    await expect(executeGradePublication({ db, caller: director, body: publish })).rejects.toMatchObject({ status: 409, code: "validation-required" });
    expect(records.publishedGradeResults).toHaveLength(0);
    await validate(db, titular);
    await expect(executeGradePublication({ db, caller: director, body: publish })).resolves.toMatchObject({ ok: true, publishedCount: 1 });
  });

  it("avec un titulaire : publication refusée sans validation, puis acceptée après validation", async () => {
    const { db, records } = titularFixture();
    await expect(executeGradePublication({ db, caller: director, body: publish })).rejects.toMatchObject({ status: 409, code: "validation-required" });
    expect(records.publishedGradeResults).toHaveLength(0);
    await validate(db, titular);
    const options = await executeGradePublication({ db, caller: director, body: { ...base, action: "grades-options", classId: "class" } });
    expect(options.validations.period_1).toMatchObject({ validated: true, stale: false, validatedByName: "Paul Kabongo" });
    expect(options.validations.period_2).toMatchObject({ validated: false });
    await expect(executeGradePublication({ db, caller: director, body: publish })).resolves.toMatchObject({ ok: true, publishedCount: 1 });
  });

  it("une cote modifiée après la validation demande une nouvelle validation", async () => {
    const { db, records } = titularFixture();
    await validate(db, titular);
    records.gradeEntries[0].score = 15;
    await expect(executeGradePublication({ db, caller: director, body: publish })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("nouvelle validation") });
    expect((await status(db)).validations.period_1).toMatchObject({ validated: false, stale: true });
  });

  it("le titulaire valide ce qu'il a vu : empreinte différente → rechargez", async () => {
    const { db } = titularFixture();
    await expect(executeGradePublication({ db, caller: titular, body: { ...base, action: "grades-validation-validate", classId: "class", slot: "period_1", expectedFingerprint: "ancienne" } })).rejects.toMatchObject({ status: 409 });
  });

  it("annulation de la validation : la publication redevient refusée", async () => {
    const { db } = titularFixture();
    await validate(db, titular);
    await executeGradePublication({ db, caller: titular, body: { ...base, action: "grades-validation-cancel", classId: "class", slot: "period_1" } });
    await expect(executeGradePublication({ db, caller: director, body: publish })).rejects.toMatchObject({ status: 409 });
  });

  it("seul le titulaire de la classe valide : refus du Directeur, des Préfets et d'un autre enseignant", async () => {
    const { db, records } = titularFixture();
    records.teachers.push({ id: "other", schoolId: "s", schoolYearId: "y", userId: "other-teacher", status: "active" });
    records.users.push({ id: "other-teacher", role: "teacher", schoolId: "s", active: true, name: "Autre Enseignant" });
    const attempt = (caller: typeof director) => executeGradePublication({ db, caller, body: { ...base, action: "grades-validation-validate", classId: "class", slot: "period_1" } });
    for (const caller of [director, prefect, { ...prefect, uid: "prefect-sec" }, { ...titular, uid: "other-teacher" }]) {
      await expect(attempt(caller)).rejects.toMatchObject({ status: 403 });
    }
    expect(records.gradeValidations).toHaveLength(0);
  });

  it("refus en année archivée et pour une période sans résultat complet", async () => {
    const { db, records } = titularFixture();
    const current = await status(db, titular);
    await expect(executeGradePublication({ db, caller: titular, body: { ...base, action: "grades-validation-validate", classId: "class", slot: "period_2", expectedFingerprint: current.validations.period_2.fingerprint } })).rejects.toMatchObject({ status: 409 });
    records.schoolYears[0].status = "archived";
    await expect(validate(db, titular)).rejects.toMatchObject({ status: 403 });
  });

  it("aucun nouveau fichier api/ et aucune règle de sécurité modifiée pour gradeValidations", () => {
    const source = readFileSync(new URL("./gradePublication.js", import.meta.url), "utf8");
    expect(source).toContain('action.startsWith("grades-validation-")');
    const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
    expect(rules).not.toContain("gradeValidations");
  });
});

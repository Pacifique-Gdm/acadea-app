import { describe, expect, it } from "vitest";
import { executeGradePublication } from "./gradePublication.js";

// Décision de Pacifique (15/12/2026, choix B) : une classe SANS titulaire est validée par le Directeur de sa section
// ou par le Préfet ; dès qu'un titulaire est nommé, lui seul valide.
type Row = { id: string; [key: string]: unknown };
const own = { schoolId: "s", schoolYearId: "y" };
const entry = (classId: string, subjectId: string, studentId: string, score = 12): Row => ({ id: `${classId}-${subjectId}-${studentId}`, ...own, classId, subjectId, studentId, gradingSlot: "period_1", status: "graded", score, maxScoreSnapshot: 20 });

function fixture() {
  const records: Record<string, Row[]> = {
    schools: [{ id: "s", status: "active", activeSchoolYearId: "y", currency: "CDF", educationLevels: ["Primaire", "Secondaire"], timeZone: "Africa/Kinshasa" }],
    schoolYears: [{ id: "y", schoolId: "s", name: "2027-2028", status: "active", currency: "CDF" }],
    users: [
      { id: "director", role: "study_director", studyFunction: "director_of_studies", name: "Jean Mukendi", schoolId: "s", active: true, sectionIds: ["Secondaire"] },
      { id: "prefect", role: "study_director", studyFunction: "prefect_of_studies", name: "Marie Kasa", schoolId: "s", active: true, sectionIds: ["Secondaire"] },
      { id: "primary", role: "study_director", studyFunction: "primary_director", name: "Luc Primaire", schoolId: "s", active: true, sectionIds: ["Primaire"] },
      ...["kabongo", "tshala", "ilunga"].map((id) => ({ id: `u-${id}`, role: "teacher", schoolId: "s", active: true, name: id === "kabongo" ? "Paul Kabongo" : id })),
      { id: "parent-user", role: "parent", schoolId: "s", parentId: "parent", active: true },
    ],
    teachers: ["kabongo", "tshala", "ilunga"].map((id) => ({ id, ...own, userId: `u-${id}`, status: "active" })),
    classes: [
      { id: "sec", ...own, name: "3ème Scientifique", section: "Secondaire", active: true },
      { id: "pri", ...own, name: "5ème Primaire", section: "Primaire", active: true },
    ],
    students: [
      { id: "a", ...own, classId: "sec", className: "3ème Scientifique", status: "ACTIVE", nom: "Aline" },
      { id: "b", ...own, classId: "sec", className: "3ème Scientifique", status: "ACTIVE", nom: "Bob" },
      { id: "c", ...own, classId: "pri", className: "5ème Primaire", status: "ACTIVE", nom: "Cora" },
    ],
    subjects: [{ id: "math", ...own, name: "Mathématiques" }, { id: "anglais", ...own, name: "Anglais" }, { id: "calcul", ...own, name: "Calcul" }, { id: "lecture", ...own, name: "Lecture" }],
    pedagogicalAssignments: [
      { id: "as-math", ...own, classId: "sec", subjectId: "math", teacherId: "kabongo", active: true },
      { id: "as-anglais", ...own, classId: "sec", subjectId: "anglais", teacherId: "tshala", active: true },
      { id: "as-calcul", ...own, classId: "pri", subjectId: "calcul", teacherId: "ilunga", active: true },
      { id: "as-lecture", ...own, classId: "pri", subjectId: "lecture", teacherId: "ilunga", active: true },
    ],
    // Aucun titulaire désigné : « sec » est une classe sans titulaire.
    classTitulars: [],
    courseGradingConfigs: [["sec", "math"], ["sec", "anglais"], ["pri", "calcul"], ["pri", "lecture"]].map(([classId, subjectId]) => ({ id: `cfg-${classId}-${subjectId}`, ...own, classId, subjectId, maxScore: 20 })),
    gradeEntries: [entry("sec", "math", "a"), entry("sec", "math", "b"), entry("sec", "anglais", "a"), entry("pri", "calcul", "c"), entry("pri", "lecture", "c")],
    parents: [{ id: "parent", ...own, studentIds: ["a", "c"], status: "active" }],
    feeTypes: [], payments: [], gradePublicationRuns: [], publishedGradeResults: [], notifications: [], gradeValidations: [], pedagogicalActivityLogs: [],
  };
  const find = (path: string) => { const [name, id] = path.split("/"); return records[name]?.find((item) => item.id === id); };
  const snapshot = (row: Row | undefined) => ({ id: row?.id, exists: Boolean(row), data: () => row });
  const write = (path: string, row: object, merge = false) => {
    const [name, id] = path.split("/"), index = records[name].findIndex((item) => item.id === id);
    if (index < 0) records[name].push({ ...row, id }); else records[name][index] = merge ? { ...records[name][index], ...row } : { ...row, id };
  };
  type Ref = { path: string; get: () => Promise<unknown> };
  const writer = () => {
    const queued: Array<() => void> = [];
    return { flush: () => queued.forEach((run) => run()), api: {
      get: (ref: Ref) => ref.get(),
      create: (ref: Ref, row: object) => { queued.push(() => write(ref.path, row)); },
      set: (ref: Ref, row: object, options?: { merge?: boolean }) => { queued.push(() => write(ref.path, row, options?.merge)); },
      update: (ref: Ref, row: object) => { queued.push(() => write(ref.path, row, true)); },
    } };
  };
  const db = {
    doc: (path: string) => ({ path, get: async () => snapshot(find(path)) }),
    collection: (name: string) => {
      const query = (conditions: Array<[string, string, unknown]>): unknown => {
        const matching = () => (records[name] ?? []).filter((row) => conditions.every(([field, op, value]) =>
          op === "in" ? (value as unknown[]).includes(row[field]) : op === "array-contains" ? Array.isArray(row[field]) && (row[field] as unknown[]).includes(value) : row[field] === value));
        return { where: (field: string, op: string, value: unknown) => query([...conditions, [field, op, value]]), limit: () => query(conditions),
          get: async () => ({ size: matching().length, docs: matching().map(snapshot) }), count: () => ({ get: async () => ({ data: () => ({ count: matching().length }) }) }) };
      };
      return query([]);
    },
    batch: () => { const { api, flush } = writer(); return { ...api, commit: async () => flush() }; },
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => { const { api, flush } = writer(); const result = await callback(api); flush(); return result; },
  };
  const call = (uid: string, action: string, body: object = {}, schoolId = "s") => executeGradePublication({ db, caller: { uid, role: uid.startsWith("u-") ? "teacher" : "study_director", schoolId }, body: { ...own, action, ...body } });
  const period = { classId: "sec", slot: "period_1" };
  const publish = (uid: string, extra: object = {}) => call(uid, "grades-publish", { ...period, requestId: `request_${uid}_${Math.random().toString(36).slice(2)}_0000000000`, ...extra });
  const complete = () => records.gradeEntries.push(entry("sec", "anglais", "b"));
  const validate = (uid = "director", classId = "sec") => call(uid, "grades-validation-validate", { classId, slot: "period_1" });
  /** Comme l'écran des affectations : un titulaire est désigné. */
  const name = () => { records.classTitulars.push({ id: "s__y__sec", ...own, classId: "sec", teacherId: "kabongo", assignmentId: "as-math", active: true }); };
  return { records, db, call, period, publish, complete, validate, name };
}

describe("classe sans titulaire : la Direction des études valide à sa place", () => {
  it.each([["director", "Jean Mukendi"], ["prefect", "Marie Kasa"]])("%s valide : marque propre, trace dans l'Historique, puis publication", async (uid, author) => {
    const { records, call, validate, complete, publish } = fixture();
    const before = await call(uid, "grades-validation-status", { classId: "sec" });
    expect(before).toMatchObject({ titular: null, periods: { period_1: { canValidate: false } } });
    await expect(validate(uid)).rejects.toMatchObject({ status: 409, code: "courses-missing" });
    complete();
    await expect(publish(uid)).rejects.toMatchObject({ status: 409, code: "validation-required", message: expect.stringContaining("n'a pas de titulaire") });
    await validate(uid);
    expect(records.gradeValidations[0]).toMatchObject({ status: "validated", validatedAs: "direction", validatedBy: uid });
    expect(records.pedagogicalActivityLogs[0]).toMatchObject({ action: "Cotes validées sans titulaire", actorRole: "study_director", details: expect.stringContaining(`Validé sans titulaire, par ${author}`) });
    const [state] = (await call(uid, "grades-classes-status", { slot: "period_1", classIds: ["sec"] })).classes;
    expect(state).toMatchObject({ titular: null, validated: true, withoutTitular: true, validatedByName: author });
    expect((await call(uid, "grades-options", { classId: "sec" })).validations.period_1).toMatchObject({ validated: true, withoutTitular: true, validatedByName: author });
    await expect(publish(uid)).resolves.toMatchObject({ publishedCount: 1 });
  });

  it("avec un titulaire : ni le Directeur ni le Préfet ne valide ou n'annule", async () => {
    const { records, call, validate, complete, name, period } = fixture();
    complete(); name();
    for (const uid of ["director", "prefect"]) {
      await expect(validate(uid)).rejects.toMatchObject({ status: 403, message: expect.stringContaining("a un titulaire") });
      await expect(call(uid, "grades-validation-cancel", period)).rejects.toMatchObject({ status: 403 });
    }
    expect(records.gradeValidations).toHaveLength(0);
    await validate("u-kabongo");
    expect(records.gradeValidations[0]).toMatchObject({ validatedAs: "titular", validatedBy: "u-kabongo" });
  });

  it("Primaire : l'enseignant unique est titulaire d'office, sa Directrice ne valide pas à sa place", async () => {
    const { validate } = fixture();
    await expect(validate("primary", "pri")).rejects.toMatchObject({ status: 403 });
  });

  it("autre section et autre école : refus", async () => {
    const { records, call, validate, complete, period } = fixture();
    complete();
    await expect(validate("primary")).rejects.toMatchObject({ status: 403 });
    records.users.push({ id: "foreign", role: "study_director", name: "Autre École", schoolId: "other", active: true, sectionIds: ["Secondaire"] });
    await expect(call("foreign", "grades-validation-validate", period, "other")).rejects.toMatchObject({ status: 403 });
    await expect(call("foreign", "grades-validation-validate", period)).rejects.toMatchObject({ status: 403 });
    records.classes.push({ id: "elsewhere", schoolId: "other", schoolYearId: "y", name: "3ème Scientifique", section: "Secondaire", active: true });
    await expect(validate("director", "elsewhere")).rejects.toMatchObject({ status: 403 });
    expect(records.gradeValidations).toHaveLength(0);
  });

  it("un enseignant qui n'est pas titulaire ne valide pas, même sans titulaire", async () => {
    const { records, validate, complete } = fixture();
    complete();
    for (const uid of ["u-kabongo", "u-tshala", "u-ilunga"]) await expect(validate(uid)).rejects.toMatchObject({ status: 403 });
    expect(records.gradeValidations).toHaveLength(0);
  });

  it("titulaire nommé pendant la validation : refus au moment de l'enregistrement, rien n'est écrit", async () => {
    const { records, db, validate, complete, name } = fixture();
    complete();
    const run = db.runTransaction;
    db.runTransaction = async (callback) => { name(); return run(callback); };
    await expect(validate("director")).rejects.toMatchObject({ status: 403, message: expect.stringContaining("a un titulaire") });
    expect(records.gradeValidations).toHaveLength(0);
    expect(records.pedagogicalActivityLogs).toHaveLength(0);
  });

  it("titulaire nommé après la validation de la Direction : lui seul valide, la publication attend sa validation", async () => {
    const { validate, complete, name, publish } = fixture();
    complete(); await validate("director"); name();
    await expect(publish("director")).rejects.toMatchObject({ code: "validation-required", message: expect.stringContaining("Le titulaire doit") });
    await validate("u-kabongo");
    await expect(publish("director")).resolves.toMatchObject({ publishedCount: 1 });
  });

  it("annulation, cote modifiée, année archivée : mêmes contrôles", async () => {
    const { records, call, validate, complete, publish, period } = fixture();
    complete(); await validate("prefect");
    records.gradeEntries[0].score = 3;
    await expect(publish("director")).rejects.toMatchObject({ message: expect.stringContaining("nouvelle validation") });
    await validate("director"); await call("director", "grades-validation-cancel", period);
    await expect(publish("director")).rejects.toMatchObject({ code: "validation-required" });
    records.schoolYears[0].status = "archived";
    await expect(validate("director")).rejects.toMatchObject({ status: 403 });
  });
});

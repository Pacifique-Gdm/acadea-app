import { describe, expect, it } from "vitest";
import { executeGradePublication } from "./gradePublication.js";

// Accord de Pacifique (15/12/2026) : le TITULAIRE valide les cotes ; le Préfet ou le Directeur des études publie,
// et le second voit « Déjà publié par… ».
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
    classTitulars: [{ id: "s__y__sec", ...own, classId: "sec", teacherId: "kabongo", assignmentId: "as-math", active: true }],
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
  const call = (uid: string, action: string, body: object = {}) => executeGradePublication({ db, caller: { uid, role: uid.startsWith("u-") ? "teacher" : "study_director", schoolId: "s" }, body: { ...own, action, ...body } });
  const period = { classId: "sec", slot: "period_1" };
  const publish = (uid: string, extra: object = {}) => call(uid, "grades-publish", { ...period, requestId: `request_${uid}_${Math.random().toString(36).slice(2)}_0000000000`, ...extra });
  const complete = () => records.gradeEntries.push(entry("sec", "anglais", "b"));
  const validate = (uid = "u-kabongo", classId = "sec") => call(uid, "grades-validation-validate", { classId, slot: "period_1" });
  return { records, call, period, publish, complete, validate };
}

describe("validation des cotes par le titulaire", () => {
  it("Secondaire : cours manquants nommés et validation refusée, puis acceptée quand tout est encodé", async () => {
    const { call, validate, complete, records } = fixture();
    const before = await call("u-kabongo", "grades-validation-status", { classId: "sec" });
    expect(before.periods.period_1).toEqual({ canValidate: false, courses: [{ name: "Anglais", encoded: false, teacherName: "tshala" }, { name: "Mathématiques", encoded: true, teacherName: "Paul Kabongo" }] });
    await expect(validate()).rejects.toMatchObject({ status: 409, code: "courses-missing", message: "Il manque 1 cours : Anglais." });
    expect(records.gradeValidations).toHaveLength(0);
    complete();
    expect((await call("u-kabongo", "grades-validation-status", { classId: "sec" })).periods.period_1.canValidate).toBe(true);
    await validate();
    expect(records.gradeValidations[0]).toMatchObject({ status: "validated", validatedAs: "titular", validatedBy: "u-kabongo" });
    expect(records.pedagogicalActivityLogs[0]).toMatchObject({ action: "Cotes validées par le titulaire", actorRole: "teacher" });
  });

  it("un élève absent compte comme encodé", async () => {
    const { records, validate } = fixture();
    records.gradeEntries.push({ ...entry("sec", "anglais", "b"), status: "absent", score: null });
    await expect(validate()).resolves.toMatchObject({ validated: true });
  });

  it("seul le titulaire valide, annule ou lit la fiche : ni un autre enseignant, ni le Préfet, ni le Directeur", async () => {
    const { call, validate, complete, period, records } = fixture();
    complete();
    for (const uid of ["u-tshala", "u-ilunga", "prefect", "director"]) {
      await expect(validate(uid)).rejects.toMatchObject({ status: 403 });
      await expect(call(uid, "grades-validation-cancel", period)).rejects.toMatchObject({ status: 403 });
      await expect(call(uid, "grades-validation-report", period)).rejects.toMatchObject({ status: 403 });
    }
    expect(records.gradeValidations).toHaveLength(0);
  });

  it("un enseignant ne lit pas l'état des classes ni ne désigne un titulaire", async () => {
    const { call } = fixture();
    await expect(call("u-kabongo", "grades-classes-status", { slot: "period_1", classIds: ["sec"] })).rejects.toMatchObject({ status: 403 });
    await expect(call("u-kabongo", "grades-titular-set", { classId: "sec", teacherId: "kabongo" })).rejects.toMatchObject({ status: 403 });
    await expect(call("u-kabongo", "grades-titular-candidates", { classId: "sec" })).rejects.toMatchObject({ status: 403 });
  });

  it("Primaire : l'enseignant unique est titulaire d'office ; à deux enseignants, il faut en désigner un", async () => {
    const { call, validate, records } = fixture();
    expect((await call("u-ilunga", "grades-validation-classes")).classes).toEqual([{ id: "pri", name: "5ème Primaire", section: "Primaire", designated: false }]);
    expect((await call("u-kabongo", "grades-validation-classes")).classes.map((item: Row) => item.id)).toEqual(["sec"]);
    await expect(validate("u-ilunga", "pri")).resolves.toMatchObject({ validated: true });
    records.pedagogicalAssignments.find((item) => item.id === "as-lecture")!.teacherId = "tshala";
    await expect(validate("u-ilunga", "pri")).rejects.toMatchObject({ status: 403 });
  });

  it("titulaire dont le compte est désactivé : la classe est de nouveau sans titulaire", async () => {
    const { records, validate, complete, publish } = fixture();
    complete(); await validate();
    records.users.find((user) => user.id === "u-kabongo")!.active = false;
    await expect(publish("director")).rejects.toMatchObject({ code: "validation-required" });
  });

  it("année archivée : aucune validation", async () => {
    const { records, validate, complete } = fixture();
    complete(); records.schoolYears[0].status = "archived";
    await expect(validate()).rejects.toMatchObject({ status: 403 });
  });
});

describe("publication : titulaire exigé, validation exigée", () => {
  it("sans titulaire : refus, puis désignation parmi les enseignants de la classe", async () => {
    const { records, call, complete, validate, publish } = fixture();
    complete(); records.classTitulars = [];
    await expect(publish("director")).rejects.toMatchObject({ status: 409, code: "validation-required", message: "Cette classe n'a pas de titulaire : validez d'abord les cotes de cette période, ou désignez un titulaire." });
    expect((await call("prefect", "grades-titular-candidates", { classId: "sec" })).candidates.map((item: Row) => item.id)).toEqual(["kabongo", "tshala"]);
    await expect(call("prefect", "grades-titular-set", { classId: "sec", teacherId: "ilunga" })).rejects.toMatchObject({ status: 409 });
    await expect(call("primary", "grades-titular-set", { classId: "sec", teacherId: "tshala" })).rejects.toMatchObject({ status: 403 });
    await call("prefect", "grades-titular-set", { classId: "sec", teacherId: "tshala" });
    expect(records.classTitulars[0]).toMatchObject({ id: "s__y__sec", teacherId: "tshala", assignmentId: "as-anglais", active: true, updatedBy: "prefect" });
    expect(records.pedagogicalAssignments.find((item) => item.id === "as-anglais")).toMatchObject({ titularClassId: "sec" });
    await expect(call("director", "grades-titular-set", { classId: "sec", teacherId: "kabongo" })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("déjà titulaire") });
    await validate("u-tshala");
    await expect(publish("director")).resolves.toMatchObject({ publishedCount: 1 });
  });

  it("sans validation, ou avec une ancienne validation de Préfet : refus", async () => {
    const { records, complete, validate, publish } = fixture();
    complete();
    await expect(publish("prefect")).rejects.toMatchObject({ code: "validation-required" });
    await validate();
    delete records.gradeValidations[0].validatedAs;
    await expect(publish("prefect")).rejects.toMatchObject({ code: "validation-required" });
    expect(records.publishedGradeResults).toHaveLength(0);
  });

  it("une cote change après la validation : nouvelle validation demandée", async () => {
    const { records, complete, validate, publish } = fixture();
    complete(); await validate();
    records.gradeEntries[0].score = 3;
    await expect(publish("director")).rejects.toMatchObject({ message: expect.stringContaining("nouvelle validation") });
  });

  it("un Directeur d'une autre section ne publie pas et ne voit pas l'état de la classe", async () => {
    const { call, complete, validate, publish } = fixture();
    complete(); await validate();
    await expect(publish("primary")).rejects.toMatchObject({ status: 403 });
    expect((await call("primary", "grades-classes-status", { slot: "period_1", classIds: ["sec", "pri"] })).classes.map((item: Row) => item.id)).toEqual(["pri"]);
  });
});

describe("à deux : « Déjà publié par… »", () => {
  it("le second est prévenu avec nom, fonction, date et heure insécable ; Continuer republie et garde la trace", async () => {
    const { records, complete, validate, publish, call } = fixture();
    complete(); await validate();
    const first = await publish("director");
    records.gradePublicationRuns[0].publishedAt = "2026-12-12T13:05:00.000Z";
    await expect(publish("prefect")).rejects.toMatchObject({ status: 409, code: "already-published",
      message: "Déjà publié par Jean Mukendi, Directeur des études, le 12/12/2026 à 14 h 05." });
    // Continuer ne vaut que pour la publication vue.
    await expect(publish("prefect", { republish: true, expectedPublicationId: "ancienne" })).rejects.toMatchObject({ code: "already-published" });
    expect(records.notifications).toHaveLength(1);
    const second = await publish("prefect", { republish: true, expectedPublicationId: first.publicationId });
    expect(records.gradePublicationRuns).toHaveLength(2);
    expect(records.gradePublicationRuns[1]).toMatchObject({ id: second.publicationId, republishedFrom: first.publicationId, publishedBy: "prefect" });
    expect(records.pedagogicalActivityLogs.map((item) => item.action)).toEqual(["Cotes validées par le titulaire", "Cotes publiées", "Cotes publiées à nouveau"]);
    const options = await call("director", "grades-options", { classId: "sec" });
    expect(options.publications.period_1).toMatchObject({ own: false, publishedByName: "Marie Kasa" });
    expect(options.history.map((item: Row) => item.publicationId)).toEqual([second.publicationId, first.publicationId]);
    // Et dans l'autre sens : le Directeur voit le nom du Préfet.
    await expect(publish("director")).rejects.toMatchObject({ message: expect.stringContaining("Déjà publié par Marie Kasa, Préfet d'études") });
  });

  it("la même personne republie sans question", async () => {
    const { complete, validate, publish } = fixture();
    complete(); await validate(); await publish("director");
    await expect(publish("director")).resolves.toMatchObject({ ok: true });
  });
});

describe("écran de publication : état des classes", () => {
  const statusOf = async (call: ReturnType<typeof fixture>["call"]) => (await call("director", "grades-classes-status", { slot: "period_1", classIds: ["sec"] })).classes[0];
  it("cours sans aucune cote, puis validé, puis publié, puis sans titulaire", async () => {
    const { records, call, complete, validate, publish } = fixture();
    records.gradeEntries = records.gradeEntries.filter((item) => item.subjectId !== "anglais");
    expect(await statusOf(call)).toEqual({ id: "sec", titular: { name: "Paul Kabongo" }, validated: false, emptySubjectIds: ["anglais"] });
    records.gradeEntries.push(entry("sec", "anglais", "a")); complete(); await validate(); await publish("director");
    expect(await statusOf(call)).toMatchObject({ validated: true, emptySubjectIds: [], publication: { publishedByName: "Jean Mukendi", publishedByFunction: "Directeur des études" } });
    records.classTitulars = [];
    expect(await statusOf(call)).toMatchObject({ titular: null, validated: false });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Student } from "../../types";
import type { StudyClass } from "./studyTypes";

const mocks = vi.hoisted(() => ({ setDoc: vi.fn(), create: vi.fn() }));
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), onSnapshot: vi.fn(), runTransaction: vi.fn(),
  doc: vi.fn((_db: unknown, ...parts: string[]) => parts.join("/")), setDoc: mocks.setDoc,
}));
vi.mock("../../services/conditionalFirestoreWrite", () => ({ conditionalFirestoreWrite: mocks.create }));
vi.mock("../../services/auth", () => ({ getCurrentFirebaseIdToken: vi.fn(async () => "jeton-fictif") }));

import { saveStudyClassDayVacations, setStudyClassVacation } from "./studyService";
import { saveStudyAssignments } from "../../../api/_lib/studyAssignmentGrants.js";
// @ts-expect-error module JavaScript du serveur sans fichier de types
import { createSchoolSubclasses } from "../../../api/_lib/schoolSubclassCreation.js";
import * as annualImport from "../../../api/_lib/archivedStudentsImport.js";
import { knownNewClassSection, requireNewClassSection } from "../../utils/studentSectionRequired.js";

// Étape 1 « section obligatoire à la création d'une classe » (oui de Pacifique, 14/12/2026).
const user = { id: "director", name: "Direction", email: "direction@test", role: "study_director", schoolId: "s" } as AppUser;
const unknownMessage = "La section de la classe « Classe passerelle » est inconnue";
const studyClass = (id: string, name: string, extra: Partial<StudyClass> = {}): StudyClass => ({ id: `s__y__${id}`, schoolId: "s", schoolYearId: "y", name, active: true, ...extra });
const student = (className: string, section: string) => ({ id: `e-${section}`, schoolId: "s", schoolYearId: "y", className, section }) as unknown as Student;

describe("section certaine d'une classe à créer", () => {
  it("ne croit pas la section portée par la classe, qui peut être l'ancien « Primaire » d'office", () => {
    expect(knownNewClassSection(studyClass("p", "Classe passerelle", { section: "Primaire" }))).toBeUndefined();
    expect(() => requireNewClassSection(studyClass("p", "Classe passerelle", { section: "Primaire" }))).toThrow(unknownMessage);
  });
  it("lit le nom, puis la classe parente, puis les élèves", () => {
    expect(knownNewClassSection(studyClass("h", "2ème Humanité"))).toBe("Secondaire");
    const parent = studyClass("p", "Classe passerelle", { section: "CTEB" });
    expect(knownNewClassSection(studyClass("p-a", "Classe passerelle - A", { parentClassId: parent.id }), { classes: [parent] })).toBe("CTEB");
    expect(knownNewClassSection(studyClass("p", "Classe passerelle"), { students: [student("Classe passerelle", "Maternelle")] })).toBe("Maternelle");
    expect(knownNewClassSection(studyClass("p", "Classe passerelle"), { students: [student("Classe passerelle", "Maternelle"), student("Classe passerelle", "CTEB")] })).toBeUndefined();
  });
});

describe("écran Périodes : vacations d'une classe pas encore enregistrée", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  });
  const save = (classes: StudyClass[], extra: { sourceClasses?: StudyClass[]; students?: Student[] } = {}) => saveStudyClassDayVacations({
    user, classes, sourceClasses: extra.sourceClasses ?? [], students: extra.students, days: ["monday"],
    values: Object.fromEntries(classes.map((item) => [item.id, { monday: "morning" as const }])),
  });

  it("envoie la section certaine avec la nouvelle classe", async () => {
    await save([studyClass("7eme-cteb", "7ème CTEB"), studyClass("p", "Classe passerelle")], { students: [student("Classe passerelle", "Secondaire")] });
    expect(mocks.create.mock.calls.map(([, , item]) => [item.name, item.section])).toEqual([["7ème CTEB", "CTEB"], ["Classe passerelle", "Secondaire"]]);
  });
  it("refuse tout avant la première écriture si une section est inconnue", async () => {
    await expect(save([studyClass("7eme-cteb", "7ème CTEB"), studyClass("p", "Classe passerelle", { section: "Primaire" })])).rejects.toThrow(unknownMessage);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("ne bloque pas une ancienne classe déjà enregistrée sans section", async () => {
    const old = studyClass("p", "Classe passerelle");
    await save([old], { sourceClasses: [old] });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("enregistre aussi la section avec l'ancienne vacation unique", async () => {
    await setStudyClassVacation({ user, item: studyClass("3eme-primaire", "3ème Primaire"), vacation: "morning", saturdayEnabled: false, persisted: false });
    expect(mocks.setDoc.mock.calls[0]?.[1]).toMatchObject({ name: "3ème Primaire", section: "Primaire" });
    mocks.setDoc.mockClear();
    await expect(setStudyClassVacation({ user, item: studyClass("p", "Classe passerelle"), vacation: "morning", saturdayEnabled: false, persisted: false })).rejects.toThrow(unknownMessage);
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });
});

type Row = Record<string, unknown>;
function serverDatabase(initial: Record<string, Row>) {
  const records = new Map(Object.entries(initial));
  const doc = (path: string) => ({ path, id: path.split("/").at(-1)! });
  type Query = { name: string; filters: [string, unknown][]; where: (field: string, operator: string, value: unknown) => Query };
  const make = (name: string, filters: [string, unknown][]): Query => ({ name, filters, where: (field, _operator, value) => make(name, [...filters, [field, value]]) });
  const snapshot = (path: string) => ({ ref: doc(path), id: doc(path).id, exists: records.has(path), data: () => records.get(path) });
  const write = (reference: { path: string }, data: Row) => { records.set(reference.path, { ...data }); };
  return {
    records,
    db: {
      doc: (path: string) => ({ ...doc(path), get: async () => snapshot(path) }),
      collection: (name: string) => make(name, []),
      runTransaction: async (run: (transaction: unknown) => Promise<unknown>) => run({
        get: async (reference: { path: string } | Query) => "path" in reference ? snapshot(reference.path)
          : { docs: [...records].filter(([path, value]) => path.startsWith(`${reference.name}/`) && reference.filters.every(([key, expected]) => value[key] === expected)).map(([path]) => snapshot(path)) },
        set: write, create: write,
        update: (reference: { path: string }, data: Row) => write(reference, { ...records.get(reference.path), ...data }),
        delete: (reference: { path: string }) => { records.delete(reference.path); },
      }),
    },
  };
}

describe("serveur : affectation qui crée une ancienne classe", () => {
  const scope = { schoolId: "s", schoolYearId: "y" };
  const fixtures = (sectionIds: string[], extra: Record<string, Row> = {}) => serverDatabase({
    "users/director": { role: "study_director", schoolId: "s", status: "active", active: true, sectionIds },
    "schools/s": { status: "active", activeSchoolYearId: "y", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    "schoolYears/y": { schoolId: "s", status: "active" },
    "teachers/t": { ...scope, status: "active" },
    "subjects/m": { ...scope, active: true },
    ...extra,
  });
  const all = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
  const save = (db: unknown, item: StudyClass) => saveStudyAssignments({
    db, caller: { uid: "director", role: "study_director", schoolId: "s" },
    body: { ...scope, teacherId: "t", subjectIds: ["m"], classSelections: [{ classId: item.id }], legacyClasses: [item], weeklyPeriods: 2, active: true },
  });

  it("enregistre la section certaine, même si l'écran en envoie une autre", async () => {
    const { db, records } = fixtures(all);
    const item = studyClass("2eme-humanite", "2ème Humanité", { section: "Primaire" });
    await save(db, item);
    expect(records.get(`classes/${item.id}`)).toMatchObject({ name: "2ème Humanité", section: "Secondaire" });
  });
  it("lit la section des élèves de l'école quand le nom ne suffit pas", async () => {
    const item = studyClass("p", "Classe passerelle", { section: "Primaire" });
    const { db, records } = fixtures(all, {
      "students/a": { ...scope, className: "Classe passerelle", section: "CTEB" },
      "students/ailleurs": { schoolId: "autre", schoolYearId: "y", className: "Classe passerelle", section: "Maternelle" },
    });
    await save(db, item);
    expect(records.get(`classes/${item.id}`)?.section).toBe("CTEB");
  });
  it("refuse une section inconnue sans rien enregistrer", async () => {
    const { db, records } = fixtures(all);
    const before = records.size;
    await expect(save(db, studyClass("p", "Classe passerelle", { section: "Primaire" }))).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining(unknownMessage) });
    expect(records.size).toBe(before);
  });
  it("un Directeur limité ne crée pas une classe d'une autre section en annonçant la sienne", async () => {
    const { db, records } = fixtures(["Primaire"]);
    const before = records.size;
    await expect(save(db, studyClass("2eme-humanite", "2ème Humanité", { section: "Primaire" }))).rejects.toMatchObject({ statusCode: 403 });
    expect(records.size).toBe(before);
  });
});

describe("serveur : sous-classes", () => {
  const create = (parent: Row) => {
    const { db, records } = serverDatabase({
      "users/u": { role: "secretary", schoolId: "s", active: true }, "schools/s": { status: "active" },
      "schoolYears/y": { schoolId: "s", status: "active" }, "classes/p": { schoolId: "s", schoolYearId: "y", active: true, ...parent },
    });
    return { records, run: () => createSchoolSubclasses({ db, caller: { uid: "u", role: "secretary", schoolId: "s" }, body: { schoolId: "s", schoolYearId: "y", parentId: "p", parentName: parent.name, labels: ["A"], confirmation: "AJOUTER CETTE SOUS-CLASSE" } }) };
  };
  const child = (records: Map<string, Row>) => [...records.values()].find((item) => item.parentClassId === "p");
  it("garde la section de la classe parente, ou la lit dans un nom certain", async () => {
    const stored = create({ name: "Classe passerelle", section: "CTEB" });
    await stored.run();
    expect(child(stored.records)?.section).toBe("CTEB");
    const named = create({ name: "Maternelle 3" });
    await named.run();
    expect(child(named.records)?.section).toBe("Maternelle");
  });
  it("refuse une classe parente de section inconnue (avant : « Primaire » d'office)", async () => {
    const { records, run } = create({ name: "Classe passerelle" });
    await expect(run()).rejects.toThrow(unknownMessage);
    expect(child(records)).toBeUndefined();
  });
});

describe("serveur : copie des classes vers la nouvelle année", () => {
  const copy = (classes: Row[]) => annualImport.classMaps(classes, [], "s", "y2").payloads.map(({ payload }) => payload.section);
  it("garde la section enregistrée et déduit celle qui manque", () => {
    expect(copy([
      { id: "a", schoolYearId: "y", name: "Classe passerelle", section: "CTEB" },
      { id: "a-1", schoolYearId: "y", name: "Classe passerelle - A", parentClassId: "a", subClassLabel: "A" },
      { id: "b", schoolYearId: "y", name: "3ème Humanité" },
    ])).toEqual(["CTEB", "CTEB", "Secondaire"]);
  });
  it("refuse une classe active inconnue ; une classe archivée inconnue reste sans section", () => {
    expect(() => copy([{ id: "a", schoolYearId: "y", name: "Classe passerelle", active: true }])).toThrow(unknownMessage);
    expect(copy([{ id: "a", schoolYearId: "y", name: "Classe passerelle", active: false }])).toEqual([undefined]);
  });
});

// Carte « Passage d'année » : note « commencé » sur l'année, une seule fois, jamais bloquante.
import { afterEach, describe, expect, it, vi } from "vitest";
import { importArchivedStudents } from "./archivedStudentsImport.js";

type Document = Record<string, unknown>;
const scope = (schoolYearId: string) => ({ schoolId: "school", schoolYearId });

function fixture(update?: (path: string, value: Document) => Promise<unknown>) {
  const records = new Map<string, Document>(Object.entries({
    "users/secretary": { role: "secretary", name: "Marie Kabila", schoolId: "school", status: "active", active: true },
    "schools/school": { status: "active", activeSchoolYearId: "new", educationLevels: ["Primaire"] },
    "schoolYears/old": { schoolId: "school", name: "2026-2027", status: "archived", startsAt: "2026-09-01", endsAt: "2027-07-31" },
    "schoolYears/new": { schoolId: "school", name: "2027-2028", status: "active", startsAt: "2027-09-01", endsAt: "2028-07-31" },
    "students/a": { ...scope("old"), id: "a", nom: "BANZA", postnom: "Fictif", prenom: "Un", sexe: "F", birthDate: "2016-01-01", matricule: "M-1", status: "ACTIVE", className: "1ère Primaire", section: "Primaire" },
  }));
  const notes: Array<[string, Document]> = [];
  type Query = { collection: string; filters: Array<[string, unknown]>; where: (field: string, operator: string, value: unknown) => Query };
  const make = (collection: string, filters: Array<[string, unknown]> = []): Query => ({ collection, filters, where: (field, _operator, value) => make(collection, [...filters, [field, value]]) });
  const db = {
    records, notes,
    doc: (path: string) => ({ path, id: path.split("/")[1], update: async (value: Document) => {
      notes.push([path, value]);
      if (update) return update(path, value);
      records.set(path, { ...records.get(path), ...value });
    } }),
    collection: (name: string) => make(name),
    async runTransaction<T>(operation: (transaction: unknown) => Promise<T>) {
      const writes: Array<() => void> = [];
      const put = (reference: { path: string }, value: Document) => writes.push(() => records.set(reference.path, value));
      const result = await operation({
        get: async (reference: { path: string } | Query) => "path" in reference ? { exists: records.has(reference.path), data: () => records.get(reference.path) }
          : { docs: [...records].filter(([path, value]) => path.startsWith(`${reference.collection}/`) && reference.filters.every(([key, expected]) => value[key] === expected)).map(([path, value]) => ({ id: path.split("/")[1], data: () => value })) },
        set: put, create: put, update: (reference: { path: string }, value: Document) => writes.push(() => records.set(reference.path, { ...records.get(reference.path), ...value })),
      });
      writes.forEach((write) => write());
      return result;
    },
  };
  return db;
}
const run = (db: ReturnType<typeof fixture>, body: Document) => importArchivedStudents({ db: db as never, caller: { uid: "secretary", role: "secretary", schoolId: "school" }, body: { ...scope("new"), sourceYearId: "old", ...body } });
const save = (db: ReturnType<typeof fixture>, step = 1) => run(db, { mode: "save", step, decisions: {}, repeaterStudentIds: [], retainedStudentIds: [] });
const draft = (db: ReturnType<typeof fixture>) => [...db.records].find(([path]) => path.startsWith("archivedStudentImports/"))?.[1];

afterEach(() => { vi.useRealTimers(); });

describe("note « commencé » sur l'année", () => {
  it("écrite une seule fois, à la première étape enregistrée ; la consultation n'écrit rien", async () => {
    const db = fixture();
    await run(db, { mode: "inspect" });
    expect(db.notes).toEqual([]);
    const first = await save(db);
    await save(db, 2);
    await run(db, { mode: "inspect" });
    expect(db.notes).toEqual([["schoolYears/new", { yearPassageStartedAt: (first.startedBy as { at: string }).at }]]);
  });
  it("un passage commencé avant cette version est noté à l'étape suivante", async () => {
    const db = fixture();
    const first = await save(db);
    const { yearPassageStartedAt: _note, ...year } = db.records.get("schoolYears/new")!;
    db.records.set("schoolYears/new", year);
    await save(db, 2);
    expect(db.records.get("schoolYears/new")?.yearPassageStartedAt).toBe((first.startedBy as { at: string }).at);
  });
  it("la note en panne ne fait pas échouer l'étape, et sera refaite", async () => {
    const db = fixture(async () => { throw new Error("base indisponible"); });
    expect(await save(db)).toMatchObject({ saved: true, step: 1 });
    expect(draft(db)).toMatchObject({ status: "draft", step: 1 });
    expect(await save(db, 2)).toMatchObject({ saved: true, step: 2 });
    expect(db.notes).toHaveLength(2);
  });
  it("une note sans réponse n'attend pas plus de 3 secondes", async () => {
    vi.useFakeTimers();
    const db = fixture(() => new Promise(() => undefined));
    const pending = save(db);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toMatchObject({ saved: true });
  });
  it("étape refusée (ancienne année pas archivée) : aucune note", async () => {
    const db = fixture();
    db.records.set("schoolYears/old", { ...db.records.get("schoolYears/old"), status: "active" });
    await expect(save(db)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.notes).toEqual([]);
  });
});

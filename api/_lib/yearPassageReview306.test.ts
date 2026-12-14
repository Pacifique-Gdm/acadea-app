// Passage d'année 1.75.0 : défauts trouvés à la relecture de la PR 306.
// A : choix d'une autre personne jamais écrasés ; B : finaliste déjà décidé ; E : attente d'une année passée ;
// consultation : un redoublant garde son option dans « Vers ».
import { describe, expect, it } from "vitest";
import { FieldValue } from "firebase-admin/firestore";
import { examPendingId, importArchivedStudents, resolveExamPending } from "./archivedStudentsImport.js";
import { SCHOOL_OWNED_COLLECTIONS } from "./schoolDeletion.js";

type Document = Record<string, unknown>;
type Reference = { path: string; id: string };
type Query = { collection: string; filters: Array<[string, unknown]>; where: (field: string, operator: string, value: unknown) => Query; get: () => Promise<unknown> };

const DELETE = FieldValue.delete();
/** Mise à jour Firestore simplifiée : chemins « a.b », suppression de champ, ajout à une liste. */
function applyUpdate(current: Document, changes: Document) {
  const next = structuredClone(current);
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split(".");
    let target = next as Document;
    for (const key of keys.slice(0, -1)) target = (target[key] ??= {}) as Document;
    const last = keys.at(-1)!;
    if (value instanceof FieldValue && value.isEqual(DELETE)) delete target[last];
    else if (value instanceof FieldValue) target[last] = [...new Set([...((target[last] as unknown[]) ?? []), ...((value as unknown as { elements?: unknown[] }).elements ?? [])])];
    else target[last] = value;
  }
  return next;
}

function memoryDb(seed: Record<string, Document>) {
  const records = new Map<string, Document>(Object.entries(seed));
  const select = (reference: Query) => [...records].filter(([path, value]) => path.startsWith(`${reference.collection}/`) && path.split("/").length === 2 && reference.filters.every(([key, expected]) => value[key] === expected))
    .map(([path, value]) => ({ id: path.split("/")[1], data: () => value, ref: { path, id: path.split("/")[1] } }));
  const db = {
    records,
    doc(path: string) { return { path, id: path.split("/").at(-1) ?? "", get: async () => ({ exists: records.has(path), data: () => records.get(path) }) }; },
    collection(collection: string): Query {
      const make = (filters: Array<[string, unknown]>): Query => ({ collection, filters, where: (field, _operator, value) => make([...filters, [field, value]]), get: async () => ({ docs: select(make(filters)) }) });
      return make([]);
    },
    async runTransaction<T>(operation: (transaction: Record<string, (...args: never[]) => unknown>) => Promise<T>): Promise<T> {
      const writes: Array<() => void> = [];
      const result = await operation({
        get: (async (reference: Reference | Query) => "path" in reference
          ? { exists: records.has(reference.path), data: () => records.get(reference.path), ref: reference, id: reference.id }
          : { docs: select(reference) }) as never,
        set: ((reference: Reference, value: Document) => writes.push(() => records.set(reference.path, value))) as never,
        create: ((reference: Reference, value: Document) => writes.push(() => { if (records.has(reference.path)) throw new Error("existe déjà"); records.set(reference.path, value); })) as never,
        update: ((reference: Reference, value: Document) => writes.push(() => records.set(reference.path, applyUpdate(records.get(reference.path) ?? {}, value)))) as never,
        delete: ((reference: Reference) => writes.push(() => records.delete(reference.path))) as never,
      });
      writes.forEach((write) => write());
      return result;
    },
  };
  return db;
}

const scope = (year: string) => ({ schoolId: "school", schoolYearId: year });
const pupil = (id: string, extra: Document) => ({ ...scope("old"), id, nom: id.toUpperCase(), postnom: "Fictif", prenom: "Un", sexe: "F", birthDate: "2012-01-01", matricule: `M-${id}`, status: "ACTIVE", ...extra });

function fixture() {
  return memoryDb({
    "users/secretary": { role: "secretary", name: "Marie Kabila", schoolId: "school", status: "active", active: true },
    "users/admin": { role: "school_admin", name: "Jean Mukendi", schoolId: "school", status: "active", active: true },
    "users/teacher": { role: "teacher", name: "Prof", schoolId: "school", status: "active", active: true },
    "schools/school": { status: "active", activeSchoolYearId: "new", educationLevels: ["Primaire", "CTEB", "Secondaire"], schoolOptions: ["Sciences"] },
    "schoolYears/old": { schoolId: "school", name: "2026-2027", status: "archived", startsAt: "2026-09-01", endsAt: "2027-07-01" },
    "schoolYears/new": { schoolId: "school", name: "2027-2028", status: "active", startsAt: "2027-09-01", endsAt: "2028-07-01" },
    // Ancienne année : 6ème Primaire (A, B), 7ème CTEB (A, B), 3ème et 4ème Humanité Sciences (A).
    "classes/p6": { ...scope("old"), id: "p6", name: "6ème Primaire", section: "Primaire", active: true },
    "classes/p6-b": { ...scope("old"), id: "p6-b", name: "6ème Primaire - B", parentClassId: "p6", subClassLabel: "B", section: "Primaire", active: true },
    "classes/c7": { ...scope("old"), id: "c7", name: "7ème CTEB", section: "CTEB", active: true },
    "classes/c7-b": { ...scope("old"), id: "c7-b", name: "7ème CTEB - B", parentClassId: "c7", subClassLabel: "B", section: "CTEB", active: true },
    "classes/h3": { ...scope("old"), id: "h3", name: "3ème Humanité", section: "Secondaire", active: true },
    "classes/h3-sc-a": { ...scope("old"), id: "h3-sc-a", name: "3ème Humanité - Sciences - A", parentClassId: "h3", classOptionKey: "h3::sciences", option: "Sciences", subClassLabel: "A", section: "Secondaire", active: true },
    "classes/h4": { ...scope("old"), id: "h4", name: "4ème Humanité", section: "Secondaire", active: true },
    "classes/h4-sc": { ...scope("old"), id: "h4-sc", name: "4ème Humanité - Sciences", parentClassId: "h4", classOptionKey: "h4::sciences", option: "Sciences", section: "Secondaire", active: true },
    "students/pass": pupil("pass", { className: "6ème Primaire", classId: "p6", subClassId: "p6-b", subClassLabel: "B", section: "Primaire" }),
    "students/rep": pupil("rep", { className: "6ème Primaire", classId: "p6", subClassId: "p6-b", subClassLabel: "B", section: "Primaire" }),
    "students/rep-h3": pupil("rep-h3", { className: "3ème Humanité", classId: "h3", option: "Sciences", classOptionKey: "h3::sciences", subClassId: "h3-sc-a", subClassLabel: "A", section: "Secondaire" }),
    "students/final": pupil("final", { className: "4ème Humanité", classId: "h4", option: "Sciences", section: "Secondaire" }),
  });
}

const run = (db: ReturnType<typeof fixture>, body: Document, uid = "secretary", role = "secretary") => importArchivedStudents({
  db: db as never, caller: { uid, role, schoolId: "school" },
  body: { schoolId: "school", schoolYearId: "new", sourceYearId: "old", ...body },
});
const newStudents = (db: ReturnType<typeof fixture>) => [...db.records].filter(([path, value]) => path.startsWith("students/") && value.schoolYearId === "new").map(([, value]) => value);

const PHRASE = "CONFIRMER LE PASSAGE D'ANNÉE";
const choices = (repeaterStudentIds: string[] = [], extra: Document = {}) => ({ decisions: {}, repeaterStudentIds, retainedStudentIds: ["final"], ...extra });
const snapshot = (db: ReturnType<typeof fixture>) => structuredClone([...db.records].map(([path, value]) => [path, JSON.stringify(value)]));
const passageJob = (db: ReturnType<typeof fixture>) => [...db.records].find(([path]) => path.startsWith("archivedStudentImports/"))?.[1] as Document & { history: Document[] };
const refused = { statusCode: 409, code: "choices-changed", message: "Marie Kabila a modifié les choix. Fermez et rouvrez pour voir la dernière version." };
const pause = () => new Promise((resolve) => setTimeout(resolve, 3));

describe("A : deux personnes font le passage ensemble", () => {
  it("écran en retard : refus à l'enregistrement ET à la confirmation, rien n'est écrit", async () => {
    const db = fixture();
    const admin = await run(db, { mode: "inspect" }, "admin", "school_admin");
    expect(admin.revision).toBe("");
    const saved = await run(db, { mode: "save", step: 1, ...choices(["rep"]), revision: "" });
    expect(saved.revision).toBeTruthy();
    const before = snapshot(db);
    await expect(run(db, { mode: "save", step: 1, ...choices(), revision: admin.revision }, "admin", "school_admin")).rejects.toMatchObject(refused);
    await expect(run(db, { mode: "import", confirmation: PHRASE, ...choices(), revision: admin.revision }, "admin", "school_admin")).rejects.toMatchObject(refused);
    expect(snapshot(db)).toEqual(before);
    // Après réouverture, l'Administrateur voit le redoublant et peut confirmer.
    const reopened = await run(db, { mode: "inspect" }, "admin", "school_admin");
    expect(reopened).toMatchObject({ repeaterStudentIds: ["rep"], revision: saved.revision });
    expect(await run(db, { mode: "import", confirmation: PHRASE, ...choices(["rep"]), revision: reopened.revision }, "admin", "school_admin")).toMatchObject({ complete: true, repeatedCount: 1 });
  });

  it("étapes normales d'une seule personne : chaque enregistrement donne le repère suivant", async () => {
    const db = fixture();
    let revision = (await run(db, { mode: "inspect" })).revision;
    for (const step of [1, 2, 1, 2, 3]) { revision = (await run(db, { mode: "save", step, ...choices(step > 1 ? ["rep"] : []), revision })).revision; await pause(); }
    expect(await run(db, { mode: "import", confirmation: PHRASE, ...choices(["rep"]), revision })).toMatchObject({ complete: true, repeatedCount: 1 });
  });

  it("double clic ou réponse perdue : les mêmes choix renvoyés par la même personne passent", async () => {
    const db = fixture();
    await run(db, { mode: "save", step: 1, ...choices(["rep"]), revision: "" });
    await pause();
    expect(await run(db, { mode: "save", step: 1, ...choices(["rep"]), revision: "" })).toMatchObject({ saved: true });
    expect(await run(db, { mode: "import", confirmation: PHRASE, ...choices(["rep"]), revision: "" })).toMatchObject({ complete: true, repeatedCount: 1 });
    const before = snapshot(db);
    // Second clic sur « Confirmer » après la fin : rien de plus.
    expect(await run(db, { mode: "import", confirmation: PHRASE, ...choices(["rep"]), revision: "" })).toMatchObject({ complete: true });
    expect(snapshot(db)).toEqual(before);
  });

  it("reprise après interruption : l'autre personne termine, avec l'ancien ou le nouveau repère, sans doublon", async () => {
    const db = fixture();
    for (let index = 0; index < 100; index += 1) db.records.set(`students/many-${index}`, pupil(`many-${index}`, { className: "6ème Primaire", classId: "p6", section: "Primaire" }));
    const saved = await run(db, { mode: "save", step: 3, ...choices(["rep"]), revision: "" });
    const body = { mode: "import", confirmation: PHRASE, ...choices(["rep"]) };
    expect(await run(db, { ...body, revision: saved.revision })).toMatchObject({ complete: false });
    const reopened = await run(db, { mode: "inspect" }, "admin", "school_admin");
    expect(reopened.decisionsLocked).toBe(true);
    let result = await run(db, { ...body, revision: reopened.revision }, "admin", "school_admin");
    // Réponse perdue : la première personne renvoie avec son ancien repère.
    for (let turn = 0; turn < 5 && !result.complete; turn += 1) result = await run(db, { ...body, revision: saved.revision });
    expect(result.complete).toBe(true);
    expect(newStudents(db)).toHaveLength(103);
    expect(new Set(newStudents(db).map((item) => item.matricule)).size).toBe(103);
  });

  it("passage commencé : un écran en retard ne peut plus ouvrir un cycle que l'autre a laissé partir", async () => {
    const db = fixture();
    const school = db.records.get("schools/school")!;
    db.records.set("schools/school", { ...school, educationLevels: ["Primaire"], schoolOptions: [] });
    for (const path of [...db.records.keys()]) if (/^(classes\/(c7|h3|h4)|students\/(rep-h3|final))/.test(path)) db.records.delete(path);
    for (let index = 0; index < 100; index += 1) db.records.set(`students/many-${index}`, pupil(`many-${index}`, { className: "6ème Primaire", classId: "p6", section: "Primaire" }));
    const first = await run(db, { mode: "import", confirmation: PHRASE, decisions: {}, repeaterStudentIds: [], retainedStudentIds: [], revision: "" });
    expect(first).toMatchObject({ complete: false });
    const key = first.groups![0].key;
    const before = snapshot(db);
    await expect(run(db, { mode: "import", confirmation: PHRASE, decisions: { [key]: "open" }, repeaterStudentIds: [], retainedStudentIds: [], revision: "" }, "admin", "school_admin")).rejects.toMatchObject({ statusCode: 409 });
    expect(snapshot(db)).toEqual(before);
  });

  it("repère de mauvais type refusé ; repère absent (écran d'avant) accepté comme avant", async () => {
    const db = fixture();
    await expect(run(db, { mode: "save", step: 1, ...choices(), revision: { $ne: 1 } })).rejects.toMatchObject({ statusCode: 400 });
    expect(passageJob(db)).toBeUndefined();
    await run(db, { mode: "save", step: 1, ...choices(["rep"]) });
    expect(await run(db, { mode: "save", step: 2, ...choices(["rep"]) }, "admin", "school_admin")).toMatchObject({ saved: true });
  });
});

describe("B : finaliste déjà décidé dans l'année archivée", () => {
  it.each([[["final"], []], [[], ["final"]], [[], []]])("fin de scolarité confirmée : fin de cycle, jamais en attente (gardés %j, redoublants %j)", async (retainedStudentIds, repeaterStudentIds) => {
    const db = fixture();
    db.records.set("students/final", { ...db.records.get("students/final"), terminalDecision: { type: "completed" } });
    const shown = await run(db, { mode: "inspect", retainedStudentIds, repeaterStudentIds });
    expect(shown.roster!.find((item) => item.id === "final")).toMatchObject({ terminal: true, terminalDecision: "completed" });
    expect(shown.finalists).toEqual([]);
    const result = await run(db, { mode: "import", confirmation: PHRASE, decisions: {}, retainedStudentIds, repeaterStudentIds });
    expect(result).toMatchObject({ complete: true, examPendingCount: 0, schoolCycleExitCount: 1, archivedCount: 1 });
    expect([...db.records.keys()].some((path) => path.startsWith("examPendingStudents/"))).toBe(false);
    expect(newStudents(db).some((item) => item.matricule === "M-final")).toBe(false);
    expect(db.records.get("students/final")).toMatchObject({ status: "TRANSFERRED", exitReason: "Fin de scolarité", annualExit: { kind: "finalist" }, terminalDecision: { type: "completed" } });
  });
  it("déjà réinscrit : laissé tranquille et compté « non réimporté »", async () => {
    const db = fixture();
    db.records.set("students/final", { ...db.records.get("students/final"), terminalDecision: { type: "reenrolled" } });
    const before = structuredClone(db.records.get("students/final"));
    expect(await run(db, { mode: "import", confirmation: PHRASE, ...choices() })).toMatchObject({ complete: true, examPendingCount: 0, skippedCount: 1, archivedCount: 0 });
    expect(db.records.get("students/final")).toEqual(before);
  });
});

it("C : avec la décision « ouvrir », le résumé par classe du serveur compte des élèves qui passent", async () => {
  const db = fixture();
  for (const path of [...db.records.keys()]) if (/^classes\/c7/.test(path)) db.records.delete(path);
  const without = await run(db, { mode: "inspect", ...choices() });
  const key = without.groups![0].key;
  const row = (status: typeof without) => status.classSummary!.find((item) => item.label.startsWith("6ème Primaire"));
  expect(row(without)?.promoted ?? 0).toBe(0);
  expect(row(await run(db, { mode: "inspect", ...choices([], { decisions: { [key]: "open" } }) }))).toMatchObject({ promoted: 2, left: 0 });
});

it("consultation : un redoublant reste en « 3ème Humanité Sciences », avec son option", async () => {
  const db = fixture();
  await run(db, { mode: "import", confirmation: PHRASE, ...choices(["rep-h3"]) });
  expect((passageJob(db).outcomes as Document[]).find((item) => item.id === "rep-h3")).toMatchObject({ outcome: "repeated", to: "3ème Humanité Sciences" });
});

it("D : supprimer une école efface aussi les élèves en attente et les passages d'année", () => {
  expect(SCHOOL_OWNED_COLLECTIONS).toEqual(expect.arrayContaining(["examPendingStudents", "archivedStudentImports"]));
});

describe("E : élève en attente d'une année passée", () => {
  async function oneYearLater() {
    const db = fixture();
    await run(db, { mode: "import", confirmation: PHRASE, ...choices() });
    db.records.set("schoolYears/new", { ...db.records.get("schoolYears/new"), status: "archived" });
    db.records.set("schoolYears/next", { schoolId: "school", name: "2028-2029", status: "active", startsAt: "2028-09-01", endsAt: "2029-07-01" });
    db.records.set("schools/school", { ...db.records.get("schools/school"), activeSchoolYearId: "next" });
    db.records.set("classes/next-h4", { ...scope("next"), id: "next-h4", name: "4ème Humanité", section: "Secondaire", active: true });
    return db;
  }
  const pendingId = examPendingId("school", "new", "final");
  const decide = (db: ReturnType<typeof fixture>, decision: string) => resolveExamPending({ db: db as never, caller: { uid: "secretary", role: "secretary", schoolId: "school" }, body: { schoolId: "school", pendingId, decision } });

  it("« Reprend l'année » : une seule fiche, dans l'année active, liée à l'ancienne fiche (arriéré compté une fois)", async () => {
    const db = await oneYearLater();
    const result = await decide(db, "resume");
    expect(result).toMatchObject({ status: "resumed", schoolYearId: "next" });
    const created = [...db.records.values()].filter((item) => item.importedFromStudentId === "final");
    expect(created).toEqual([expect.objectContaining({ schoolYearId: "next", classId: "next-h4", className: "4ème Humanité", option: "Sciences", status: "ACTIVE", importedFromSchoolYearId: "old" })]);
    expect(db.records.get("students/final")).toMatchObject({ status: "ACTIVE", terminalDecision: { type: "reenrolled", targetSchoolYearId: "next" } });
    await expect(decide(db, "resume")).rejects.toMatchObject({ statusCode: 409 });
  });
  it("« Réussi » est accepté ; une année active plus ancienne que le passage est refusée", async () => {
    const db = await oneYearLater();
    db.records.set("schoolYears/next", { ...db.records.get("schoolYears/next"), name: "2025-2026", startsAt: "2025-09-01", endsAt: "2026-07-01" });
    await expect(decide(db, "passed")).rejects.toMatchObject({ statusCode: 409 });
    db.records.set("schoolYears/next", { ...db.records.get("schoolYears/next"), name: "2028-2029", startsAt: "2028-09-01", endsAt: "2029-07-01" });
    expect(await decide(db, "passed")).toMatchObject({ status: "passed" });
    expect(db.records.get("students/final")).toMatchObject({ status: "TRANSFERRED", terminalDecision: { type: "completed" } });
  });
});

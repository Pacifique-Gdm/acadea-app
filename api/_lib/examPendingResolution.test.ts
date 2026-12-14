// Passage d'année 1.74.0, étape 3 : 4ème Humanité en attente des résultats de l'Examen d'État.
// « Réussi : fin de scolarité » et « Reprend l'année » ; doublons refusés ; jamais compté comme départ.
import { describe, expect, it } from "vitest";
import { FieldValue } from "firebase-admin/firestore";
import { examPendingId, importArchivedStudents, resolveExamPending } from "./archivedStudentsImport.js";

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
const pupil = (id: string, extra: Document) => ({ ...scope("old"), id, nom: id.toUpperCase(), postnom: "Fictif", prenom: "Un", sexe: "F", birthDate: "2009-01-01", matricule: `M-${id}`, status: "ACTIVE", ...extra });
const finalist = (id: string) => pupil(id, { className: "4ème Humanité", classId: "h4", option: "Sciences", section: "Secondaire", parentId: "parent-a" });

function fixture() {
  return memoryDb({
    "users/secretary": { role: "secretary", name: "Marie Kabila", schoolId: "school", status: "active", active: true },
    "users/admin": { role: "school_admin", name: "Jean Mukendi", schoolId: "school", status: "active", active: true },
    "users/cashier": { role: "cashier", name: "Caisse", schoolId: "school", status: "active", active: true },
    "users/parent-user": { role: "parent", schoolId: "school", parentId: "parent-a", studentIds: ["f1", "f2"] },
    "parents/parent-a": { id: "parent-a", schoolId: "school", userId: "parent-user", studentIds: ["f1", "f2"] },
    "schools/school": { status: "active", activeSchoolYearId: "new", educationLevels: ["Secondaire"], schoolOptions: ["Sciences"] },
    "schoolYears/old": { schoolId: "school", name: "2026-2027", status: "archived", startsAt: "2026-09-01", endsAt: "2027-07-01" },
    "schoolYears/new": { schoolId: "school", name: "2027-2028", status: "active", startsAt: "2027-09-01", endsAt: "2028-07-01" },
    "classes/h4": { ...scope("old"), id: "h4", name: "4ème Humanité", section: "Secondaire", active: true },
    "classes/h4-sc": { ...scope("old"), id: "h4-sc", name: "4ème Humanité - Sciences - A", parentClassId: "h4", classOptionKey: "h4::Sciences", option: "Sciences", subClassLabel: "A", section: "Secondaire", active: true },
    "students/f1": finalist("f1"),
    "students/f2": finalist("f2"),
  });
}

const actor = (uid = "secretary", role = "secretary") => ({ uid, role, schoolId: "school" });
async function passage(db: ReturnType<typeof fixture>) {
  return importArchivedStudents({ db: db as never, caller: actor(), body: { schoolId: "school", schoolYearId: "new", sourceYearId: "old", mode: "import", confirmation: "CONFIRMER LE PASSAGE D'ANNÉE", retainedStudentIds: ["f1", "f2"] } });
}
const decide = (db: ReturnType<typeof fixture>, sourceId: string, decision: string, caller = actor()) =>
  resolveExamPending({ db: db as never, caller, body: { schoolId: "school", pendingId: examPendingId("school", "new", sourceId), decision } });
const newStudents = (db: ReturnType<typeof fixture>) => [...db.records].filter(([path, value]) => path.startsWith("students/") && value.schoolYearId === "new").map(([, value]) => value);

describe("4ème Humanité en attente de l'Examen d'État", () => {
  it("le passage met en attente sans créer de fiche dans la nouvelle année et sans compter de départ", async () => {
    const db = fixture();
    const before = structuredClone(db.records.get("students/f1"));
    const result = await passage(db);
    expect(result).toMatchObject({ complete: true, examPendingCount: 2, archivedCount: 0, schoolCycleExitCount: 0, promotedCount: 0 });
    expect(newStudents(db)).toEqual([]);
    expect(db.records.get(`examPendingStudents/${examPendingId("school", "new", "f1")}`)).toMatchObject({ status: "pending", sourceStudentId: "f1", className: "4ème Humanité", option: "Sciences", schoolYearId: "new" });
    expect(db.records.get("students/f1")).toMatchObject({ status: "TRANSFERRED", exitReasonDetails: "En attente des résultats de l'Examen d'État", annualExit: { kind: "exam-pending", previous: { status: "ACTIVE" } } });
    const job = [...db.records].find(([path]) => path.startsWith("archivedStudentImports/"))?.[1] as { outcomes: Document[]; classSummary: Document[] };
    expect(job.outcomes.map((item) => item.outcome)).toEqual(["pending", "pending"]);
    expect(job.classSummary).toEqual([expect.objectContaining({ pending: 2, left: 0 })]);
    // Le parent ne reçoit aucun nouvel élève pendant l'attente.
    expect(db.records.get("parents/parent-a")?.studentIds).toEqual(["f1", "f2"]);
    expect(before).toMatchObject({ status: "ACTIVE" });
  });

  it("« Reprend l'année » : ancienne fiche remise telle qu'avant, nouvelle fiche ACTIVE en 4ème Humanité même option, sans sous-classe", async () => {
    const db = fixture();
    const before = structuredClone(db.records.get("students/f1"));
    await passage(db);
    // Les classes de 4ème Humanité ont été recopiées dans la nouvelle année par le passage.
    const copied = (name: string) => [...db.records.values()].find((value) => value.schoolYearId === "new" && value.name === name)!;
    const parent = copied("4ème Humanité"), option = copied("4ème Humanité - Sciences - A");
    const result = await decide(db, "f1", "resume");
    expect(result).toMatchObject({ status: "resumed", sourceStudentId: "f1" });
    const created = db.records.get(`students/${result.targetStudentId}`);
    expect(created).toMatchObject({ schoolYearId: "new", status: "ACTIVE", className: "4ème Humanité", option: "Sciences", classId: parent.id, classOptionKey: option.classOptionKey, importedFromStudentId: "f1", importedFromSchoolYearId: "old", matricule: "M-f1" });
    expect(created).not.toHaveProperty("subClassId");
    expect(created).not.toHaveProperty("previousSubClassLabel");
    const { terminalDecision, ...restored } = db.records.get("students/f1") as Document;
    expect(restored).toEqual(before);
    expect(terminalDecision).toMatchObject({ type: "reenrolled", targetStudentId: result.targetStudentId });
    expect(db.records.get(`examPendingStudents/${examPendingId("school", "new", "f1")}`)).toMatchObject({ status: "resumed", targetStudentId: result.targetStudentId, resolution: { decision: "resume", decidedBy: "secretary" } });
    expect(db.records.get("parents/parent-a")?.studentIds).toEqual(["f1", "f2", result.targetStudentId]);
    // Refusé en double : la décision est déjà prise.
    await expect(decide(db, "f1", "resume")).rejects.toMatchObject({ statusCode: 409 });
    await expect(decide(db, "f1", "passed")).rejects.toMatchObject({ statusCode: 409 });
    expect(newStudents(db)).toHaveLength(1);
  });

  it("« Reprend l'année » est refusé si un élève de même identité existe déjà dans la nouvelle année", async () => {
    const db = fixture();
    await passage(db);
    db.records.set("students/manual", { ...finalist("manual"), ...scope("new"), id: "manual", nom: "F1", matricule: "M-f1" });
    await expect(decide(db, "f1", "resume")).rejects.toMatchObject({ statusCode: 409, code: "already-enrolled" });
    expect(db.records.get(`examPendingStudents/${examPendingId("school", "new", "f1")}`)).toMatchObject({ status: "pending" });
  });

  it("« Réussi : fin de scolarité » : l'ancienne fiche reste archivée, motif « Fin de scolarité », aucune fiche nouvelle", async () => {
    const db = fixture();
    await passage(db);
    expect(await decide(db, "f2", "passed", actor("admin", "school_admin"))).toMatchObject({ status: "passed" });
    expect(db.records.get("students/f2")).toMatchObject({ status: "TRANSFERRED", exitReason: "Fin de scolarité", exitReasonDetails: "Finaliste : fin du cycle secondaire", annualExit: { kind: "finalist" }, terminalDecision: { type: "completed" } });
    expect(newStudents(db)).toEqual([]);
    await expect(decide(db, "f2", "resume")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("refuse les autres rôles, une autre école, une décision inconnue et un passage pas terminé", async () => {
    const db = fixture();
    await passage(db);
    await expect(decide(db, "f1", "passed", actor("cashier", "cashier"))).rejects.toMatchObject({ statusCode: 403 });
    await expect(decide(db, "f1", "passed", { uid: "secretary", role: "secretary", schoolId: "other" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(decide(db, "f1", "autre")).rejects.toMatchObject({ statusCode: 400 });
    const jobPath = [...db.records.keys()].find((path) => path.startsWith("archivedStudentImports/"))!;
    db.records.set(jobPath, { ...db.records.get(jobPath), status: "in_progress" });
    await expect(decide(db, "f1", "passed")).rejects.toMatchObject({ statusCode: 409 });
  });
});

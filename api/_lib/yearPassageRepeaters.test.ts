// Passage d'année 1.74.0 : redoublants (même classe, même option, même sous-classe), élèves qui passent
// dans la classe parent sans sous-classe (choix A), 4ème Humanité en attente de l'Examen d'État (étape 3).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { consultYearPassages, importArchivedStudents } from "./archivedStudentsImport.js";

type Document = Record<string, unknown>;
type Reference = { path: string; id: string };
type Query = { collection: string; filters: Array<[string, unknown]>; where: (field: string, operator: string, value: unknown) => Query; get: () => Promise<unknown> };

function memoryDb(seed: Record<string, Document>) {
  const records = new Map<string, Document>(Object.entries(seed));
  const db = {
    records,
    doc(path: string) {
      return { path, id: path.split("/").at(-1) ?? "", get: async () => ({ exists: records.has(path), data: () => records.get(path) }) };
    },
    collection(collection: string): Query {
      const make = (filters: Array<[string, unknown]>): Query => ({ collection, filters, where: (field, _operator, value) => make([...filters, [field, value]]),
        get: async () => ({ docs: [...records].filter(([path, value]) => path.startsWith(`${collection}/`) && filters.every(([key, expected]) => value[key] === expected)).map(([, value]) => ({ data: () => value })) }) });
      return make([]);
    },
    async runTransaction<T>(operation: (transaction: Record<string, (...args: never[]) => unknown>) => Promise<T>): Promise<T> {
      const writes: Array<() => void> = [];
      const result = await operation({
        get: (async (reference: Reference | Query) => {
          if ("path" in reference) return { exists: records.has(reference.path), data: () => records.get(reference.path), ref: reference, id: reference.id };
          return { docs: [...records].filter(([path, value]) => path.startsWith(`${reference.collection}/`) && path.split("/").length === 2 && reference.filters.every(([key, expected]) => value[key] === expected))
            .map(([path, value]) => ({ id: path.split("/")[1], data: () => value, ref: { path, id: path.split("/")[1] } })) };
        }) as never,
        set: ((reference: Reference, value: Document) => writes.push(() => records.set(reference.path, value))) as never,
        create: ((reference: Reference, value: Document) => writes.push(() => { if (records.has(reference.path)) throw new Error("existe déjà"); records.set(reference.path, value); })) as never,
        update: ((reference: Reference, value: Document) => writes.push(() => records.set(reference.path, { ...records.get(reference.path), ...value }))) as never,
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

describe("passage d'année : redoublants et choix A", () => {
  it("la vérification liste tous les élèves, classe par classe, avec leur classe suivante", async () => {
    const inspected = await run(fixture(), { mode: "inspect" }) as unknown as { roster: Array<Record<string, unknown>> };
    expect(inspected.roster.map((item) => [item.id, item.className, item.nextClassName, item.terminal]).sort()).toEqual([
      ["final", "4ème Humanité", null, true], ["pass", "6ème Primaire", "7ème CTEB", false], ["rep", "6ème Primaire", "7ème CTEB", false], ["rep-h3", "3ème Humanité", "4ème Humanité", false],
    ]);
  });

  it("le redoublant garde classe, option et sous-classe ; celui qui passe arrive dans la classe parent sans sous-classe ; la 4ème Humanité est mise en attente de l'Examen d'État", async () => {
    const db = fixture();
    const before = structuredClone(db.records.get("students/final"));
    const result = await run(db, { mode: "import", confirmation: "CONFIRMER LE PASSAGE D'ANNÉE", repeaterStudentIds: ["rep", "rep-h3"], retainedStudentIds: ["final"] });
    expect(result).toMatchObject({ complete: true, promotedCount: 1, repeatedCount: 2, retainedCount: 0, examPendingCount: 1, archivedCount: 0, schoolCycleExitCount: 0 });
    const byName = Object.fromEntries(newStudents(db).map((item) => [String(item.nom), item]));
    const classes = Object.fromEntries([...db.records].filter(([path, value]) => path.startsWith("classes/") && value.schoolYearId === "new").map(([, value]) => [String(value.id), value]));
    // Celui qui passe : 7ème CTEB, classe parent, aucune sous-classe (lettre à confirmer dans « Élèves à placer »).
    expect(byName.PASS).toMatchObject({ className: "7ème CTEB" });
    expect(byName.PASS.subClassId).toBeUndefined();
    expect(byName.PASS.previousSubClassLabel).toBe("B");
    expect(byName.REP.previousSubClassLabel).toBeUndefined();
    expect(classes[String(byName.PASS.classId)]).toMatchObject({ name: "7ème CTEB" });
    expect(classes[String(byName.PASS.classId)].parentClassId).toBeUndefined();
    // Redoublant du primaire : 6ème Primaire, sous-classe B de la nouvelle année.
    expect(byName.REP).toMatchObject({ className: "6ème Primaire", subClassLabel: "B" });
    expect(classes[String(byName.REP.subClassId)]).toMatchObject({ name: "6ème Primaire - B", subClassLabel: "B", schoolYearId: "new" });
    // Redoublant d'Humanité : même classe, même option, même sous-classe.
    expect(byName["REP-H3"]).toMatchObject({ className: "3ème Humanité", option: "Sciences", subClassLabel: "A" });
    expect(classes[String(byName["REP-H3"].subClassId)]).toMatchObject({ subClassLabel: "A", option: "Sciences", schoolYearId: "new" });
    // 4ème Humanité en attente : aucune fiche dans la nouvelle année (donc aucun frais), un document d'attente seulement ;
    // l'ancienne fiche passe en TRANSFERRED avec le motif d'attente et garde son état d'avant.
    expect(byName.FINAL).toBeUndefined();
    expect(db.records.get("students/final")).toMatchObject({ ...before, status: "TRANSFERRED", exitReason: "Autre", exitReasonDetails: "En attente des résultats de l'Examen d'État", searchArchived: true,
      annualExit: { kind: "exam-pending", sourceSchoolYearId: "old", targetSchoolYearId: "new", previous: { status: "ACTIVE", deletedAt: null, exitReason: null, exitReasonDetails: null, searchArchived: null } } });
    const pending = [...db.records].filter(([path]) => path.startsWith("examPendingStudents/")).map(([, value]) => value);
    expect(pending).toEqual([expect.objectContaining({ schoolId: "school", schoolYearId: "new", sourceStudentId: "final", sourceSchoolYearId: "old", className: "4ème Humanité", option: "Sciences", status: "pending", nom: "FINAL", matricule: "M-final" })]);
    expect(pending[0]).not.toHaveProperty("amount");
    const audit = [...db.records].find(([path]) => path.startsWith("auditLogs/"))?.[1] as { metadata: Document };
    expect(audit.metadata).toMatchObject({ promotedCount: 1, repeatedCount: 2, examPendingCount: 1, archivedCount: 0 });
    const job = [...db.records].find(([path]) => path.startsWith("archivedStudentImports/"))?.[1];
    expect(job).toMatchObject({ status: "complete", repeaterStudentIds: ["rep", "rep-h3"], retainedStudentIds: ["final"] });
  });

  it("résume le passage classe par classe (classe, option, lettre de l'année qui se termine)", async () => {
    const inspected = await run(fixture(), { mode: "inspect", repeaterStudentIds: ["rep", "rep-h3"], retainedStudentIds: ["final"] }) as unknown as { classSummary: Array<Record<string, unknown>> };
    expect(inspected.classSummary.map(({ label, promoted, repeated, left, pending, targets }) => ({ label, promoted, repeated, left, pending, targets }))).toEqual([
      { label: "3ème Humanité Sciences - A", promoted: 0, repeated: 1, left: 0, pending: 0, targets: [] },
      { label: "4ème Humanité Sciences", promoted: 0, repeated: 0, left: 0, pending: 1, targets: [] },
      { label: "6ème Primaire - B", promoted: 1, repeated: 1, left: 0, pending: 0, targets: ["7ème CTEB"] },
    ]);
  });

  it("refuse un élève à la fois redoublant et en attente, et une liste de redoublants changée après le début", async () => {
    await expect(run(fixture(), { mode: "import", confirmation: "CONFIRMER LE PASSAGE D'ANNÉE", repeaterStudentIds: ["final"], retainedStudentIds: ["final"] })).rejects.toMatchObject({ statusCode: 400 });
    const db = fixture();
    const jobId = createHash("sha256").update("school/new").digest("hex");
    db.records.set(`archivedStudentImports/${jobId}`, { schoolId: "school", sourceYearId: "old", schoolYearId: "new", status: "in_progress", decisions: {}, retainedStudentIds: ["final"], repeaterStudentIds: ["rep"] });
    await expect(run(db, { mode: "inspect", repeaterStudentIds: ["rep", "pass"] })).rejects.toThrow("autres redoublants");
  });

  it("accepte encore l'ancienne phrase pour les téléphones pas à jour", async () => {
    await expect(run(fixture(), { mode: "import", confirmation: "IMPORTER LES ÉLÈVES", retainedStudentIds: ["final"] })).resolves.toMatchObject({ complete: true });
    await expect(run(fixture(), { mode: "import", confirmation: "AUTRE CHOSE" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("Secrétaire et Administrateur font le passage ensemble ; chaque étape est tracée", async () => {
    const db = fixture();
    const saved = await run(db, { mode: "save", step: 1, repeaterStudentIds: ["rep"], retainedStudentIds: ["final"] }) as unknown as Document;
    expect(saved).toMatchObject({ status: "draft", startedBy: { uid: "secretary", name: "Marie Kabila", role: "secretary", action: "saved", step: 1 } });
    // L'Administrateur reprend : il retrouve les choix enregistrés, rien n'est verrouillé.
    const resumed = await run(db, { mode: "inspect" }, "admin", "school_admin") as unknown as Document;
    expect(resumed).toMatchObject({ repeaterStudentIds: ["rep"], retainedStudentIds: ["final"], decisionsLocked: false, draft: { step: 1 }, startedBy: { name: "Marie Kabila" } });
    await run(db, { mode: "save", step: 2, repeaterStudentIds: ["rep", "rep-h3"] }, "admin", "school_admin");
    // La Secrétaire confirme.
    const done = await run(db, { mode: "import", confirmation: "CONFIRMER LE PASSAGE D'ANNÉE", repeaterStudentIds: ["rep", "rep-h3"], retainedStudentIds: ["final"] }) as unknown as Document;
    expect(done).toMatchObject({ complete: true, repeatedCount: 2, completedBy: { uid: "secretary", action: "confirmed" } });
    const job = [...db.records].find(([path]) => path.startsWith("archivedStudentImports/"))?.[1] as { history: Document[] };
    expect(job.history.map((item) => [item.uid, item.role, item.action, item.step])).toEqual([
      ["secretary", "secretary", "saved", 1], ["admin", "school_admin", "saved", 2], ["secretary", "secretary", "confirmed", undefined],
    ]);
    // Passage fini : le résultat garde qui l'a commencé et confirmé ; plus aucun changement possible.
    expect(await run(db, { mode: "inspect" }, "admin", "school_admin")).toMatchObject({ complete: true, startedBy: { name: "Marie Kabila" }, completedBy: { name: "Marie Kabila" } });
    await expect(run(db, { mode: "save", step: 1, repeaterStudentIds: [] }, "admin", "school_admin")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("refuse les autres rôles et un rôle qui ne correspond pas à la fiche du compte", async () => {
    await expect(run(fixture(), { mode: "inspect" }, "teacher", "teacher")).rejects.toMatchObject({ statusCode: 403 });
    await expect(run(fixture(), { mode: "inspect" }, "secretary", "school_admin")).rejects.toMatchObject({ statusCode: 403 });
    await expect(run(fixture(), { mode: "save", step: 9 }, "admin", "school_admin")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("consultation en lecture seule : qui, quand, résumé par classe et sort de chaque élève, sans rien écrire", async () => {
    const db = fixture();
    await run(db, { mode: "save", step: 1, repeaterStudentIds: ["rep"], retainedStudentIds: ["final"] });
    await run(db, { mode: "import", confirmation: "CONFIRMER LE PASSAGE D'ANNÉE" }, "admin", "school_admin");
    const before = JSON.stringify([...db.records]);
    const { passages } = await consultYearPassages({ db: db as never, caller: { uid: "secretary", role: "secretary", schoolId: "school" }, body: { schoolId: "school" } });
    expect(JSON.stringify([...db.records])).toBe(before);
    expect(passages).toHaveLength(1);
    expect(passages[0]).toMatchObject({ sourceYearId: "old", schoolYearId: "new", status: "complete", startedBy: { name: "Marie Kabila", role: "secretary" }, completedBy: { name: "Jean Mukendi", role: "school_admin" },
      counts: { promotedCount: 2, repeatedCount: 1, retainedCount: 0, examPendingCount: 1, archivedCount: 0 } });
    expect(passages[0].outcomes.map((item) => [item.id, item.outcome, item.to ?? null])).toEqual([
      ["rep-h3", "promoted", "4ème Humanité Sciences"], ["final", "pending", null], ["pass", "promoted", "7ème CTEB"], ["rep", "repeated", "6ème Primaire"],
    ]);
    await expect(consultYearPassages({ db: db as never, caller: { uid: "teacher", role: "teacher", schoolId: "school" }, body: { schoolId: "school" } })).rejects.toMatchObject({ statusCode: 403 });
  });
});

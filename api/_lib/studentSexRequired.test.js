// 23/12/2026 (Pacifique, « Sexe obligatoire ») : jamais d'élève enregistré sans sexe (inscription et modification) ;
// la marque « sexe à vérifier » (import Excel sans sexe) reste tant que l'écran la renvoie et disparaît quand l'école choisit.
import { describe, expect, it } from "vitest";
import { saveManualStudent } from "./manualStudentSave.js";

const secretary = { uid: "secretary-a", role: "secretary", schoolId: "school-a" };
const base = { id: `student-${"c".repeat(32)}`, schoolId: "school-a", schoolYearId: "year-a", classId: "class-a", className: "1ère Primaire",
  nom: "KABILA", postnom: "Mbuyi", prenom: "Anne", sexe: "F", birthDate: "2015-04-05", status: "ACTIVE" };

function fixture(extra = []) {
  const rows = new Map([
    ["users/secretary-a", { role: "secretary", schoolId: "school-a", active: true, name: "Secrétaire A" }],
    ["schools/school-a", { status: "active", activeSchoolYearId: "year-a" }],
    ["schoolYears/year-a", { name: "2026-2027", schoolId: "school-a", status: "active" }],
    ["classes/class-a", { name: "1ère Primaire", schoolId: "school-a", schoolYearId: "year-a", active: true }],
    ...extra,
  ]);
  const snapshot = (path) => ({ id: path.split("/").at(-1), exists: rows.has(path), data: () => structuredClone(rows.get(path)) });
  const db = {
    doc: (path) => ({ path }),
    collection: (collection) => {
      const filters = [];
      const query = { where(field, op, value) { filters.push([field, op, value]); return query; }, select() { return query; }, collection, filters };
      return query;
    },
    runTransaction: async (callback) => {
      const writes = [];
      const result = await callback({
        get: async (ref) => ref.path ? snapshot(ref.path) : { docs: [...rows.keys()].filter((path) => path.startsWith(`${ref.collection}/`))
          .filter((path) => ref.filters.every(([field, op, value]) => { const v = rows.get(path)?.[field]; return op === ">=" ? v >= value : op === "<" ? v < value : v === value; })).map(snapshot) },
        set: (ref, data) => writes.push([ref.path, data]), create: (ref, data) => writes.push([ref.path, data]), delete: (ref) => writes.push([ref.path, null]),
      });
      for (const [path, data] of writes) { if (data) rows.set(path, data); else rows.delete(path); }
      return result;
    },
  };
  return { db, rows };
}
const MESSAGE = "Le sexe de l’élève est obligatoire : choisissez Masculin ou Féminin.";

describe("sexe obligatoire au serveur d'inscription", () => {
  it("inscription sans sexe ou avec un sexe inconnu : refusée, rien n'est écrit", async () => {
    const { sexe: _omitted, ...withoutSex } = base;
    for (const student of [withoutSex, { ...base, sexe: "" }, { ...base, sexe: "X" }]) {
      const { db, rows } = fixture();
      await expect(saveManualStudent({ db, caller: secretary, body: { intent: "create", clientRequestId: "a".repeat(32), student } })).rejects.toThrow(MESSAGE);
      expect(rows.has(`students/${base.id}`)).toBe(false);
    }
  });

  it("modification qui retire le sexe : refusée, la fiche garde son sexe", async () => {
    const { db, rows } = fixture([[`students/${base.id}`, { ...base, matricule: "ACD-26-0001" }]]);
    await expect(saveManualStudent({ db, caller: secretary, body: { intent: "update", student: { ...base, sexe: "" } } })).rejects.toThrow(MESSAGE);
    expect(rows.get(`students/${base.id}`).sexe).toBe("F");
  });

  it("import sans sexe : Masculin avec la marque « sexe à vérifier »", async () => {
    const { db, rows } = fixture();
    const { student } = await saveManualStudent({ db, caller: secretary, body: { intent: "create", clientRequestId: "b".repeat(32), student: { ...base, sexe: "M", sexToVerify: true } } });
    expect(student.sexToVerify).toBe(true);
    expect(rows.get(`students/${base.id}`)).toMatchObject({ sexe: "M", sexToVerify: true });
  });

  it("l'école confirme ou corrige le sexe : la marque disparaît", async () => {
    for (const sexe of ["M", "F"]) {
      const { db, rows } = fixture([[`students/${base.id}`, { ...base, sexe: "M", sexToVerify: true, matricule: "ACD-26-0001" }]]);
      await saveManualStudent({ db, caller: secretary, body: { intent: "update", student: { ...base, sexe } } });
      expect(rows.get(`students/${base.id}`).sexe).toBe(sexe);
      expect(rows.get(`students/${base.id}`).sexToVerify).toBeUndefined();
    }
  });
});

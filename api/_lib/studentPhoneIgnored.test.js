// 21/12/2026 (oui de Pacifique) : plus de téléphone d'élève. Le serveur d'inscription ignore tout
// « phone » envoyé pour un élève : jamais enregistré, ni à la création ni à la modification.
// Un ancien numéro déjà présent n'est pas effacé ici (l'effacement viendra avec un autre oui).
import { createHash } from "node:crypto";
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
const studentLogs = (rows) => [...rows].filter(([path]) => path.startsWith("studentChangeLogs/")).map(([, data]) => data);

describe("téléphone de l'élève ignoré par le serveur d'inscription", () => {
  it("création avec un téléphone : aucun téléphone enregistré", async () => {
    const { db, rows } = fixture();
    const { student } = await saveManualStudent({ db, caller: secretary, body: { intent: "create", clientRequestId: "a".repeat(32), student: { ...base, phone: "0990000000" } } });
    expect(student.phone).toBeUndefined();
    expect(rows.get(`students/${base.id}`).phone).toBeUndefined();
    expect(JSON.stringify(studentLogs(rows))).not.toContain("0990000000");
  });

  it("modification avec un téléphone : rien n'est enregistré, le reste l'est", async () => {
    const { db, rows } = fixture([[`students/${base.id}`, { ...base, matricule: "ACD-26-0001", address: "" }]]);
    await saveManualStudent({ db, caller: secretary, body: { intent: "update", student: { ...base, address: "Kinshasa", phone: "0990000000" } } });
    expect(rows.get(`students/${base.id}`).phone).toBeUndefined();
    expect(rows.get(`students/${base.id}`).address).toBe("Kinshasa");
    expect(JSON.stringify(studentLogs(rows))).not.toContain("0990000000");
  });

  it("modification : un ancien numéro déjà présent n'est ni changé ni effacé", async () => {
    const { db, rows } = fixture([[`students/${base.id}`, { ...base, matricule: "ACD-26-0001", address: "", phone: "0991111111" }]]);
    await saveManualStudent({ db, caller: secretary, body: { intent: "update", student: { ...base, address: "", phone: "0992222222" } } });
    expect(rows.get(`students/${base.id}`).phone).toBe("0991111111");
    await saveManualStudent({ db, caller: secretary, body: { intent: "update", student: { ...base, address: "", phone: "" } } });
    expect(rows.get(`students/${base.id}`).phone).toBe("0991111111");
  });

  it("inscription hors ligne rejouée avec un téléphone : aucun téléphone enregistré", async () => {
    const operationId = "11111111-2222-4333-8444-555555555555";
    const offline = { ...base, id: `student-${operationId}`, address: "", phone: "0990000000" };
    const { db, rows } = fixture();
    await saveManualStudent({ db, caller: secretary, body: { intent: "create", offlineOperationId: operationId, student: offline } });
    expect(rows.get(`students/${offline.id}`).phone).toBeUndefined();
    // Rejouée une deuxième fois : reconnue, rien de neuf.
    const again = await saveManualStudent({ db, caller: secretary, body: { intent: "create", offlineOperationId: operationId, student: offline } });
    expect(again.idempotent).toBe(true);
  });

  it("une inscription hors ligne faite AVANT ce changement est reconnue (même empreinte qu'avant)", async () => {
    const operationId = "66666666-7777-4888-9999-aaaaaaaaaaaa";
    const offline = { ...base, id: `student-${operationId}`, address: "", phone: "" };
    // Empreinte calculée comme avant le changement : téléphone compris, à sa place (après l'adresse).
    const oldFields = { nom: "KABILA", postnom: "Mbuyi", prenom: "Anne", sexe: "F", birthDate: "2015-04-05", address: "", phone: "", className: "1ère Primaire", classId: "class-a" };
    const fingerprint = createHash("sha256").update(JSON.stringify({ schoolId: "school-a", schoolYearId: "year-a", id: offline.id, fields: oldFields })).digest("hex");
    const receipt = createHash("sha256").update(`secretary-a\0school-a\0${operationId}`).digest("hex");
    const { db } = fixture([
      [`students/${offline.id}`, { ...offline, matricule: "ACD-26-0001", section: "Primaire" }],
      [`offlineOperationReceipts/${receipt}`, { actorId: "secretary-a", schoolId: "school-a", fingerprint }],
    ]);
    const replay = await saveManualStudent({ db, caller: secretary, body: { intent: "create", offlineOperationId: operationId, student: offline } });
    expect(replay.idempotent).toBe(true);
  });

  it("import « à placer » fait avant ce changement : relancé, il est reconnu (classe en dernier, téléphone à sa place)", async () => {
    const requestId = "b".repeat(32);
    const pupil = { id: `student-${"d".repeat(32)}`, schoolId: "school-a", schoolYearId: "year-a", nom: "KABILA", postnom: "Mbuyi", prenom: "Paul",
      sexe: "M", birthDate: "2014-01-01", address: "", phone: "", section: "Primaire", className: "Classe inconnue", status: "ACTIVE" };
    // Empreinte de la version 1.86.0 : champs dans l'ordre, téléphone après l'adresse, classe vidée remise en dernier.
    const oldFields = { nom: "KABILA", postnom: "Mbuyi", prenom: "Paul", sexe: "M", birthDate: "2014-01-01", address: "", phone: "", section: "Primaire", className: "" };
    const fingerprint = createHash("sha256").update(JSON.stringify({ schoolId: "school-a", schoolYearId: "year-a", id: pupil.id, fields: oldFields })).digest("hex");
    const receipt = createHash("sha256").update(`secretary-a\0school-a\0${requestId}`).digest("hex");
    const { db } = fixture([
      [`students/${pupil.id}`, { ...pupil, className: "", toPlace: true, matricule: "ACD-26-0002" }],
      [`manualStudentReceipts/${receipt}`, { actorId: "secretary-a", schoolId: "school-a", fingerprint }],
    ]);
    const replay = await saveManualStudent({ db, caller: secretary, body: { intent: "create", toPlace: true, clientRequestId: requestId, student: pupil } });
    expect(replay.idempotent).toBe(true);
  });
});

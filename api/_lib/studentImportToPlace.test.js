// Import Excel, variante B (20/12/2026, maquette validée par Pacifique) : une classe inconnue du fichier crée l'élève
// SANS classe, « à placer », par le serveur d'inscription habituel. Isolement des écoles et rôles inchangés ;
// aucun frais tant que l'élève n'est pas placé ; une fois placé, seulement une classe officielle.
import { describe, expect, it } from "vitest";
import { saveManualStudent } from "./manualStudentSave.js";
import { feeAppliesToHistoricalStudent } from "./financialTransactions.js";
import { feeAppliesToPublishedStudent } from "./gradePublicationCriteria.js";

const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a" };
const secretary = { uid: "sec-a", role: "secretary", schoolId: "school-a" };
const cashier = { uid: "cash-a", role: "cashier", schoolId: "school-a" };
const scope = { schoolId: "school-a", schoolYearId: "year-a", active: true };
const H1 = "school-a__year-a__1ere-humanite";
const SCIENCES = `${H1}::sciences`;
const H2 = "school-a__year-a__2eme-humanite";
const H4 = "school-a__year-a__4eme-humanite";
const HOTEL = `${H2}::hotellerie`;

function fixture(extra = []) {
  const rows = new Map([
    ["users/admin-a", { role: "school_admin", schoolId: "school-a", active: true, name: "Admin A" }],
    ["users/sec-a", { role: "secretary", schoolId: "school-a", active: true, name: "Secrétaire A" }],
    ["users/cash-a", { role: "cashier", schoolId: "school-a", active: true, name: "Caissier A" }],
    ["schools/school-a", { status: "active", activeSchoolYearId: "year-a", schoolOptions: ["Coupe et Couture", "Littéraire"] }],
    ["schoolYears/year-a", { name: "2026-2027", schoolId: "school-a", status: "active" }],
    // Arbre à 2 étages : 7ème CTEB → A, B.
    ["classes/prim3", { ...scope, name: "3ème Primaire", section: "Primaire" }],
    [`classes/${H1}`, { ...scope, name: "1ère Humanité", section: "Secondaire" }],
    // Ancienne fiche d'option sans classe parent (comme chez C.S LUMBULA) : nom « 1ère Sciences ».
    [`classes/${SCIENCES}`, { ...scope, name: "1ère Sciences", section: "Secondaire" }],
    [`classes/${H2}`, { ...scope, name: "2ème Humanité", section: "Secondaire" }],
    [`classes/${H4}::commerciale`, { ...scope, name: "4ème Commerciale", section: "Secondaire" }],
    // Ancienne fiche d'option d'une autre école (LTP Ngaliema) : nom « 2ème Hôtellerie ».
    [`classes/${HOTEL}`, { ...scope, name: "2ème Hôtellerie", section: "Secondaire" }],
    ...extra,
  ]);
  const snapshot = (path) => ({ id: path.split("/").at(-1), ref: { path }, exists: rows.has(path), data: () => structuredClone(rows.get(path)) });
  const updates = [];
  const db = {
    doc: (path) => ({ path, get: async () => snapshot(path) }),
    collection: (collection) => {
      const filters = [];
      const query = { where(field, op, value) { filters.push([field, op, value]); return query; }, select() { return query; }, limit() { return query; }, collection, filters };
      return query;
    },
    runTransaction: async (callback) => {
      const writes = [];
      const result = await callback({
        get: async (ref) => ref.path ? snapshot(ref.path) : { docs: [...rows.keys()].filter((path) => path.startsWith(`${ref.collection}/`))
          .filter((path) => ref.filters.every(([field, op, value]) => { const v = rows.get(path)?.[field]; return op === ">=" ? v >= value : op === "<" ? v < value : op === "in" ? value.includes(v) : v === value; })).map(snapshot) },
        set: (ref, data) => writes.push([ref.path, data]), create: (ref, data) => writes.push([ref.path, data]), delete: (ref) => writes.push([ref.path, null]),
        update: (ref, data) => { updates.push([ref.path, data]); writes.push([ref.path, { ...rows.get(ref.path), ...data }]); },
      });
      for (const [path, data] of writes) { if (data) rows.set(path, data); else rows.delete(path); }
      return result;
    },
  };
  return { db, rows, updates };
}



const id = (letter) => `student-${letter.repeat(32)}`;
const pupil = (letter, extra = {}) => ({ id: id(letter), schoolId: "school-a", schoolYearId: "year-a", nom: `NOM${letter.toUpperCase()}`, postnom: "Post", prenom: "Prénom", sexe: "F", status: "ACTIVE", section: "Secondaire", ...extra });
const importToPlace = (db, student, caller = admin) => saveManualStudent({ db, caller, body: { intent: "create", toPlace: true, student } });

describe("import Excel : élève « à placer » sans classe", () => {
  it("crée l'élève sans classe, avec la classe du fichier et un matricule", async () => {
    const { db, rows } = fixture();
    const { student } = await importToPlace(db, pupil("a", { className: "1ère Sciences", classId: SCIENCES, option: "Sciences", importedClassLabel: "1ère Sciences" }));
    expect(student).toMatchObject({ className: "", toPlace: true, importedClassLabel: "1ère Sciences", section: "Secondaire" });
    expect(student.classId).toBeUndefined();
    expect(student.option).toBeUndefined();
    expect(student.matricule).toMatch(/^ACD-26-\d{4}$/);
    expect(rows.get(`students/${id("a")}`)).toMatchObject({ className: "", toPlace: true });
  });

  it("rôles : Administrateur, Secrétaire et Caissier de l'école (comme l'inscription) ; jamais une autre école", async () => {
    const { db, rows } = fixture([["users/teacher-a", { role: "teacher", schoolId: "school-a", active: true }], ["users/admin-b", { role: "school_admin", schoolId: "school-b", active: true }]]);
    await expect(importToPlace(db, pupil("b"), secretary)).resolves.toBeTruthy();
    await expect(importToPlace(db, pupil("c"), cashier)).resolves.toBeTruthy();
    await expect(importToPlace(db, pupil("d"), { uid: "teacher-a", role: "teacher", schoolId: "school-a" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(importToPlace(db, pupil("e"), { uid: "admin-b", role: "school_admin", schoolId: "school-b" })).rejects.toMatchObject({ statusCode: 403 });
    expect(rows.has(`students/${id("d")}`)).toBe(false);
    expect(rows.has(`students/${id("e")}`)).toBe(false);
  });

  it("section obligatoire, création seulement, jamais une classe vide sans « à placer »", async () => {
    const { db } = fixture();
    await expect(importToPlace(db, pupil("f", { section: "" }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveManualStudent({ db, caller: admin, body: { intent: "update", toPlace: true, student: pupil("g") } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveManualStudent({ db, caller: admin, body: { intent: "create", student: pupil("h", { className: "" }) } })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("une fois placé : classe officielle seulement, puis il n'est plus « à placer »", async () => {
    const { db } = fixture();
    const { student } = await importToPlace(db, pupil("i", { section: "Primaire" }));
    const update = (next) => saveManualStudent({ db, caller: admin, body: { intent: "update", student: { ...student, ...next } } });
    await expect(update({ className: "3ème Primaire bis" })).rejects.toMatchObject({ code: "unknown-class" });
    // Correction du nom sans classe : permise tant qu'il est à placer.
    await expect(update({ prenom: "Autre" })).resolves.toMatchObject({ student: { className: "", toPlace: true } });
    const placed = await update({ classId: "prim3", className: "3ème Primaire", prenom: "Autre" });
    expect(placed.student).toMatchObject({ className: "3ème Primaire", section: "Primaire" });
    expect(placed.student.toPlace).toBeUndefined();
    expect(placed.student.importedClassLabel).toBeUndefined();
  });

  it("aucun frais tant qu'il n'est pas placé (même un frais « toutes les classes »)", () => {
    const toPlace = { className: "", option: undefined, toPlace: true };
    for (const fee of [{ className: "" }, { className: undefined }, { className: "3ème Primaire" }, { classOptionKey: "1ère Humanité::option::Sciences" }]) {
      expect(feeAppliesToHistoricalStudent(fee, toPlace)).toBe(false);
      expect(feeAppliesToPublishedStudent(fee, toPlace)).toBe(false);
    }
    expect(feeAppliesToHistoricalStudent({ className: "" }, { className: "3ème Primaire" })).toBe(true);
    // Ancienne fiche sans classe (pas importée « à placer ») : frais « toutes les classes » inchangés.
    expect(feeAppliesToHistoricalStudent({ className: "" }, { className: "" })).toBe(true);
    // Marque « à placer » avec une classe : les frais s'appliquent (jamais une façon d'échapper aux frais).
    expect(feeAppliesToHistoricalStudent({ className: "3ème Primaire" }, { className: "3ème Primaire", toPlace: true })).toBe(true);
  });
});

describe("noms réservés du langage (20/12/2026)", () => {
  it("« __proto__ », « constructor » et « prototype » refusés par le serveur d'inscription, rien n'est écrit", async () => {
    const { db, rows } = fixture();
    for (const [key, field] of [["x", "nom"], ["y", "postnom"], ["z", "prenom"]]) {
      const value = { x: "__proto__", y: "constructor", z: "Prototype" }[key];
      await expect(importToPlace(db, pupil(key, { [field]: value }))).rejects.toThrow("Nom d’élève invalide.");
      expect(rows.has(`students/${id(key)}`)).toBe(false);
    }
  });
});

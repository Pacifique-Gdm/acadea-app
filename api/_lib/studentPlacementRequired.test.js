// Option et sous-classe obligatoires (11/12/2026) : refus serveur sans sous-classe, élèves déjà mal placés
// non bloqués, placement par la liste « Élèves à placer » qui ne change JAMAIS className ni option (dû inchangé au centime).
import { describe, expect, it } from "vitest";
import { saveManualStudent } from "./manualStudentSave.js";
import { placeStudents, placeStudentsInSubclass } from "./studentSubclassPlacement.js";
import { createSchoolSubclasses } from "./schoolSubclassCreation.js";
import { feeAppliesToHistoricalStudent } from "./financialTransactions.js";
import { toMoneyMinor } from "./money.js";

const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a" };
const secretary = { uid: "sec-a", role: "secretary", schoolId: "school-a" };
const cashier = { uid: "cash-a", role: "cashier", schoolId: "school-a" };
const scope = { schoolId: "school-a", schoolYearId: "year-a", active: true };
const LEVEL = "school-a__year-a__4eme-humanite";
const OPTION_KEY = `${LEVEL}::coupe et couture`;

function fixture(extra = []) {
  const rows = new Map([
    ["users/admin-a", { role: "school_admin", schoolId: "school-a", active: true, name: "Admin A" }],
    ["users/sec-a", { role: "secretary", schoolId: "school-a", active: true, name: "Secrétaire A" }],
    ["users/cash-a", { role: "cashier", schoolId: "school-a", active: true, name: "Caissier A" }],
    ["schools/school-a", { status: "active", activeSchoolYearId: "year-a", schoolOptions: ["Coupe et Couture", "Littéraire"] }],
    ["schoolYears/year-a", { name: "2026-2027", schoolId: "school-a", status: "active" }],
    // Arbre à 2 étages : 7ème CTEB → A, B.
    ["classes/cteb7", { ...scope, name: "7ème CTEB", section: "CTEB" }],
    ["classes/cteb7-a", { ...scope, name: "7ème CTEB - A", parentClassId: "cteb7", subClassLabel: "A" }],
    ["classes/cteb7-b", { ...scope, name: "7ème CTEB - B", parentClassId: "cteb7", subClassLabel: "B" }],
    // Arbre à 3 étages : 4ème Humanité → Coupe et Couture → A, B ; Littéraire sans sous-classe.
    [`classes/${LEVEL}`, { ...scope, name: "4ème Humanité", section: "Secondaire" }],
    ["classes/cc-a", { ...scope, name: "4ème Humanité - Coupe et Couture - A", parentClassId: LEVEL, classOptionKey: OPTION_KEY, subClassLabel: "A" }],
    ["classes/cc-b", { ...scope, name: "4ème Humanité - Coupe et Couture - B", parentClassId: LEVEL, classOptionKey: OPTION_KEY, subClassLabel: "B" }],
    ["classes/prim1", { ...scope, name: "1ère Primaire", section: "Primaire" }],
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
const pupil = (letter, extra = {}) => ({ id: id(letter), schoolId: "school-a", schoolYearId: "year-a", nom: `NOM${letter.toUpperCase()}`, postnom: "Post", prenom: "Prénom", sexe: "F", status: "ACTIVE", ...extra });
const ctebPupil = (letter, extra = {}) => pupil(letter, { classId: "cteb7", className: "7ème CTEB", section: "CTEB", ...extra });
const ccPupil = (letter, extra = {}) => pupil(letter, { classId: LEVEL, className: "4ème Humanité", option: "Coupe et Couture", classOptionKey: OPTION_KEY, section: "Secondaire", ...extra });

describe("refus serveur sans option ou sans sous-classe", () => {
  it("arbre à 2 étages : inscription refusée dans la 7ème CTEB sans sous-classe, acceptée en 7ème CTEB A", async () => {
    const { db } = fixture();
    await expect(saveManualStudent({ db, caller: secretary, body: { intent: "create", student: ctebPupil("a") } }))
      .rejects.toMatchObject({ code: "placement-required", message: "Choisissez la sous-classe (A ou B) de la 7ème CTEB." });
    const { student } = await saveManualStudent({ db, caller: secretary, body: { intent: "create", student: ctebPupil("a", { subClassId: "cteb7-a" }) } });
    expect(student).toMatchObject({ classId: "cteb7", subClassId: "cteb7-a", className: "7ème CTEB" });
  });

  it("arbre à 3 étages : Humanités sans option refusée, option avec sous-classes refusée sans sous-classe", async () => {
    const { db } = fixture();
    await expect(saveManualStudent({ db, caller: admin, body: { intent: "create", student: pupil("b", { classId: LEVEL, className: "4ème Humanité" }) } }))
      .rejects.toMatchObject({ code: "placement-required", message: "Choisissez l'option de la 4ème Humanité." });
    await expect(saveManualStudent({ db, caller: admin, body: { intent: "create", student: ccPupil("b") } }))
      .rejects.toMatchObject({ code: "placement-required", message: "Choisissez la sous-classe (A ou B) de la 4ème Humanité Coupe et Couture." });
    const { student } = await saveManualStudent({ db, caller: admin, body: { intent: "create", student: ccPupil("b", { subClassId: "cc-b" }) } });
    expect(student).toMatchObject({ subClassId: "cc-b", option: "Coupe et Couture" });
    // Option sans sous-classe (Littéraire) : l'option suffit.
    await expect(saveManualStudent({ db, caller: admin, body: { intent: "create", student: pupil("c", { classId: LEVEL, className: "4ème Humanité", option: "Littéraire", classOptionKey: `${LEVEL}::litteraire` }) } }))
      .resolves.toBeTruthy();
  });

  it("une classe sans sous-classe reste libre", async () => {
    const { db } = fixture();
    await expect(saveManualStudent({ db, caller: secretary, body: { intent: "create", student: pupil("d", { classId: "prim1", className: "1ère Primaire" }) } })).resolves.toBeTruthy();
  });

  it("un élève déjà mal placé n'est pas bloqué pour le reste (téléphone), mais un changement de classe exige la sous-classe", async () => {
    const { db } = fixture([[`students/${id("e")}`, { ...ctebPupil("e"), matricule: "ACD-26-0001" }]]);
    await expect(saveManualStudent({ db, caller: secretary, body: { intent: "update", student: { ...ctebPupil("e"), phone: "0990000000" } } })).resolves.toBeTruthy();
    await expect(saveManualStudent({ db, caller: secretary, body: { intent: "update", student: ctebPupil("e", { subClassId: "" }) } })).resolves.toBeTruthy();
    const moved = { ...pupil("e"), classId: "cteb7", className: "7ème CTEB" };
    const { db: other } = fixture([[`students/${id("e")}`, { ...pupil("e", { classId: "prim1", className: "1ère Primaire" }), matricule: "ACD-26-0001" }]]);
    await expect(saveManualStudent({ db: other, caller: secretary, body: { intent: "update", student: moved } })).rejects.toMatchObject({ code: "placement-required" });
  });

  it("section transmise : une sous-classe créée reçoit la section de sa classe parent", async () => {
    const { db, rows } = fixture();
    const result = await createSchoolSubclasses({ db, caller: admin, body: { schoolId: "school-a", schoolYearId: "year-a", parentId: "cteb7", parentName: "7ème CTEB", labels: ["C"], confirmation: "AJOUTER CETTE SOUS-CLASSE" } });
    expect(rows.get(`classes/${result.subclassIds[0]}`)).toMatchObject({ section: "CTEB", parentClassId: "cteb7", subClassLabel: "C" });
  });
});

describe("liste « Élèves à placer » : placement par le serveur", () => {
  const fees = [
    { id: "fee-cteb", className: "7ème CTEB", amount: 125.35 },
    { id: "fee-cc", className: "4ème Humanité", classOptionKey: "4ème Humanité::option::Coupe et Couture", amount: 210.4 },
    { id: "fee-lit", className: "4ème Humanité", classOptionKey: "4ème Humanité::option::Littéraire", amount: 300 },
    { id: "fee-all", amount: 15.05 },
  ];
  const dueMinor = (student) => fees.filter((fee) => feeAppliesToHistoricalStudent(fee, student)).reduce((sum, fee) => sum + toMoneyMinor(fee.amount), 0);

  it("place un groupe (2 étages) : seule la sous-classe change, le dû reste identique au centime", async () => {
    const { db, rows, updates } = fixture([
      [`students/${id("f")}`, ctebPupil("f")],
      [`students/${id("g")}`, ctebPupil("g", { classId: undefined })],
    ]);
    const before = [id("f"), id("g")].map((studentId) => structuredClone(rows.get(`students/${studentId}`)));
    const result = await placeStudentsInSubclass({ db, caller: admin, body: { schoolId: "school-a", schoolYearId: "year-a", subclassId: "cteb7-b", studentIds: [id("f"), id("g")] } });
    expect(result).toMatchObject({ placedCount: 2, subclassId: "cteb7-b" });
    for (const previous of before) {
      const after = rows.get(`students/${previous.id}`);
      expect(after.subClassId).toBe("cteb7-b");
      expect(after.classId).toBe("cteb7");
      expect(after.className).toBe(previous.className);
      expect(after.option).toBe(previous.option);
      expect(dueMinor(after)).toBe(dueMinor(previous));
      expect(dueMinor(after)).toBe(14040);
    }
    for (const [, changes] of updates.filter(([path]) => path.startsWith("students/"))) {
      expect(Object.keys(changes)).not.toContain("className");
      expect(Object.keys(changes)).not.toContain("option");
    }
    expect([...rows.keys()].filter((path) => path.startsWith("studentChangeLogs/"))).toHaveLength(2);
    // Historique : de quelle classe à quelle classe, sans « Références internes ».
    const audits = [...rows.entries()].filter(([path]) => path.startsWith("auditLogs/")).map(([, value]) => value.metadata.changes);
    expect(audits).toEqual(["Élève placé — 7ème CTEB → 7ème CTEB - B", "Élève placé — 7ème CTEB → 7ème CTEB - B"]);
  });

  it("place un élève (3 étages) dans la sous-classe de SON option ; le dû reste identique au centime", async () => {
    const { db, rows } = fixture([[`students/${id("h")}`, ccPupil("h", { classOptionKey: `${LEVEL}::Coupe et Couture` })]]);
    const previous = structuredClone(rows.get(`students/${id("h")}`));
    await placeStudentsInSubclass({ db, caller: secretary, body: { schoolId: "school-a", schoolYearId: "year-a", subclassId: "cc-a", studentIds: [id("h")] } });
    const after = rows.get(`students/${id("h")}`);
    expect(after).toMatchObject({ subClassId: "cc-a", classOptionKey: OPTION_KEY, className: "4ème Humanité", option: "Coupe et Couture" });
    expect(dueMinor(after)).toBe(dueMinor(previous));
    expect(dueMinor(after)).toBe(22545);
  });

  it("refuse : caissier, autre classe, autre option, déjà placé, sans option ; rien n'est écrit", async () => {
    const { db, updates } = fixture([
      [`students/${id("i")}`, ctebPupil("i")],
      [`students/${id("j")}`, ctebPupil("j", { subClassId: "cteb7-a" })],
      [`students/${id("k")}`, pupil("k", { classId: LEVEL, className: "4ème Humanité", option: "Littéraire" })],
      [`students/${id("l")}`, pupil("l", { classId: LEVEL, className: "4ème Humanité" })],
    ]);
    const body = (subclassId, studentIds) => ({ schoolId: "school-a", schoolYearId: "year-a", subclassId, studentIds });
    await expect(placeStudentsInSubclass({ db, caller: cashier, body: body("cteb7-a", [id("i")]) })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(placeStudentsInSubclass({ db, caller: admin, body: body("cc-a", [id("i")]) })).rejects.toMatchObject({ code: "failed-precondition" });
    await expect(placeStudentsInSubclass({ db, caller: admin, body: body("cteb7-a", [id("i"), id("j")]) })).rejects.toMatchObject({ code: "already-placed" });
    await expect(placeStudentsInSubclass({ db, caller: admin, body: body("cc-a", [id("k")]) })).rejects.toMatchObject({ code: "failed-precondition" });
    await expect(placeStudentsInSubclass({ db, caller: admin, body: body("cc-a", [id("l")]) })).rejects.toMatchObject({ code: "missing-option" });
    await expect(placeStudentsInSubclass({ db, caller: admin, body: body("cteb7", [id("i")]) })).rejects.toMatchObject({ code: "not-found" });
    expect(updates).toEqual([]);
  });

  describe("placement dans une option (Humanités sans option)", () => {
    const feeRows = fees.map((fee) => [`feeTypes/${fee.id}`, { ...fee, schoolId: "school-a", schoolYearId: "year-a" }]);
    const optionBody = (studentIds, mode, option = "Coupe et Couture") => ({ schoolId: "school-a", schoolYearId: "year-a", option, parentClassId: LEVEL, studentIds, mode });

    it("aperçu puis placement : dû = frais sans option + frais de l'option, exactement ; className inchangé", async () => {
      const { db, rows, updates } = fixture([...feeRows, [`students/${id("m")}`, pupil("m", { classId: LEVEL, className: "4ème Humanité", section: "Secondaire" })]]);
      const previous = structuredClone(rows.get(`students/${id("m")}`));
      const preview = await placeStudents({ db, caller: secretary, body: optionBody([id("m")], "preview") });
      expect(preview).toMatchObject({ mode: "preview", students: [{ id: id("m"), feesBeforeMinor: 1505, feesAfterMinor: 22545 }] });
      expect(preview.students[0].refused).toBeUndefined();
      expect(updates).toEqual([]);
      await placeStudents({ db, caller: secretary, body: optionBody([id("m")], "apply") });
      const after = rows.get(`students/${id("m")}`);
      expect(after).toMatchObject({ className: "4ème Humanité", classId: LEVEL, option: "Coupe et Couture", classOptionKey: OPTION_KEY });
      expect(dueMinor(previous)).toBe(1505);
      expect(dueMinor(after) - dueMinor(previous)).toBe(21040);
      const audit = [...rows.entries()].find(([path]) => path.startsWith("auditLogs/"))[1];
      expect(audit.metadata.changes).toBe("Élève placé — 4ème Humanité → 4ème Humanité Coupe et Couture · Frais de l'année : 15,05 FC → 225,45 FC");
      expect(audit.metadata.placement).toBe("option");
    });

    it("un élève qui a déjà payé cette année est refusé (renvoyé au caissier) ; rien n'est écrit", async () => {
      const { db, updates } = fixture([...feeRows,
        [`students/${id("n")}`, pupil("n", { classId: LEVEL, className: "4ème Humanité", section: "Secondaire" })],
        ["payments/pay-n", { studentId: id("n"), schoolId: "school-a", schoolYearId: "year-a", amount: 10 }],
      ]);
      const preview = await placeStudents({ db, caller: admin, body: optionBody([id("n")], "preview") });
      expect(preview.students[0]).toMatchObject({ refused: "paid" });
      await expect(placeStudents({ db, caller: admin, body: optionBody([id("n")], "apply") })).rejects.toMatchObject({ code: "paid-option-change" });
      expect(updates).toEqual([]);
    });

    it("refuse une option que l'école n'a pas", async () => {
      const { db, updates } = fixture([[`students/${id("o")}`, pupil("o", { classId: LEVEL, className: "4ème Humanité" })]]);
      await expect(placeStudents({ db, caller: admin, body: optionBody([id("o")], "apply", "Électricité") })).rejects.toBeTruthy();
      expect(updates).toEqual([]);
    });
  });
});

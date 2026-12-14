import { describe, expect, it } from "vitest";
import { loadPrefectDashboard, prefectScope } from "./prefectDashboard.js";
import { listPrefectDiscipline } from "./prefectDiscipline.js";
import { loadPrefectPayments } from "./prefectPayments.js";
import { listPrefectStaff } from "./prefectStaff.js";

// 14/12/2026 (oui de Pacifique) : règle unique des sections pour TOUT l'Accueil du Préfet.
// Toutes les sections = toute l'école (élèves SANS section compris) ; limité = ses sections ; sans section = rien.
function memoryDb(values) {
  const snap = (path) => ({ exists: values.has(path), id: path.split("/").at(-1), data: () => values.get(path) });
  const query = (name, filters) => ({
    where: (key, op, value) => query(name, [...filters, [key, op, value]]),
    get: async () => ({ docs: [...values].filter(([path, data]) => path.startsWith(`${name}/`) && path.split("/").length === 2
      && filters.every(([key, op, value]) => op === "in" ? value.includes(data[key]) : data[key] === value)).map(([path]) => snap(path)) }),
  });
  return { doc: (path) => ({ get: async () => snap(path) }), collection: (name) => query(name, []) };
}
const school = "school-a", year = "year-1", today = "2026-12-14";
const base = { schoolId: school, schoolYearId: year };
const TOUTES = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
function seeded(prefet) {
  const v = new Map();
  v.set(`schools/${school}`, { status: "active", schoolType: "Mixte" });
  v.set(`schoolYears/${year}`, { schoolId: school, status: "active" });
  v.set("users/prefet", { role: "study_director", schoolId: school, studyFunction: "prefect_of_studies", ...prefet });
  v.set("students/primaire", { ...base, nom: "PRIM", className: "1ère Primaire", section: "Primaire", status: "ACTIVE" });
  v.set("students/secondaire", { ...base, nom: "SEC", className: "1ère Humanité", section: "Secondaire", status: "ACTIVE" });
  v.set("students/sans-section", { ...base, nom: "SANS", className: "Classe X", status: "ACTIVE" });
  for (const id of ["primaire", "secondaire", "sans-section"]) {
    v.set(`disciplineSanctions/s-${id}`, { ...base, studentId: id, studentName: `Élève ${id}`, reason: "Retard", sanctionType: "Avertissement", startDate: "2026-12-01", status: "active" });
  }
  v.set("teachers/t-prim", { ...base, fullName: "ENSEIGNANT PRIMAIRE", section: "Primaire", status: "active" });
  v.set("teachers/t-sans", { ...base, fullName: "ENSEIGNANT SANS SECTION", status: "active" });
  return v;
}
const zero = async ({ studentIds }) => ({ totals: Object.fromEntries(studentIds.map((id) => [id, { USD: 0, CDF: 0 }])) });
const caller = { uid: "prefet", role: "study_director", schoolId: school };
async function accueil(prefet) {
  const db = memoryDb(seeded(prefet));
  const [dashboard, discipline, payments, staff] = await Promise.all([
    loadPrefectDashboard({ db, caller, body: { ...base, today } }),
    listPrefectDiscipline({ db, caller, body: base }),
    loadPrefectPayments({ db, caller, body: base, arrearsLoader: zero }),
    listPrefectStaff({ db, caller, body: { ...base, today } }),
  ]);
  return {
    effectifs: dashboard.enrollment.students,
    sanctions: discipline.sanctions.map((item) => item.studentName).sort(),
    paiements: payments.overall.students,
    classesPaiements: payments.classes.map((row) => row.className),
    enseignants: staff.teachers.map((item) => item.teacherName).sort(),
  };
}

describe("Accueil du Préfet : règle unique des sections", () => {
  it("Préfet de toutes les sections = toute l'école : l'élève SANS section est compté partout", async () => {
    const result = await accueil({ sectionIds: TOUTES });
    expect(result.effectifs).toBe(3);
    expect(result.paiements).toBe(3);
    expect(result.classesPaiements).toContain("Classe X");
    expect(result.sanctions).toEqual(["Élève primaire", "Élève sans-section", "Élève secondaire"]);
    expect(result.enseignants).toEqual(["ENSEIGNANT PRIMAIRE", "ENSEIGNANT SANS SECTION"]);
  });

  it("Préfet limité (Primaire) : l'élève sans section et les autres sections ne sont pas comptés", async () => {
    const result = await accueil({ sectionIds: ["Primaire"] });
    expect(result.effectifs).toBe(1);
    expect(result.paiements).toBe(1);
    expect(result.classesPaiements).toEqual(["1ère Primaire"]);
    expect(result.sanctions).toEqual(["Élève primaire"]);
    expect(result.enseignants).toEqual(["ENSEIGNANT PRIMAIRE"]);
  });

  it("Préfet sans section : rien, dans aucun bloc", async () => {
    const result = await accueil({});
    expect(result).toEqual({ effectifs: 0, sanctions: [], paiements: 0, classesPaiements: [], enseignants: [] });
  });

  it("le périmètre vient de la règle commune (authoritySections)", () => {
    const mixte = { schoolType: "Mixte" };
    expect(prefectScope({ role: "study_director", sectionIds: TOUTES }, mixte)).toEqual({ wholeSchool: true, sections: TOUTES });
    expect(prefectScope({ role: "study_director", sectionIds: ["Primaire"] }, mixte)).toEqual({ wholeSchool: false, sections: ["Primaire"] });
    expect(prefectScope({ role: "study_director" }, mixte)).toEqual({ wholeSchool: false, sections: [] });
    // École « Primaire uniquement » : un Préfet « Primaire » couvre toute l'école.
    expect(prefectScope({ role: "study_director", sectionIds: ["Primaire"] }, { schoolType: "Primaire uniquement" })).toEqual({ wholeSchool: true, sections: ["Primaire"] });
  });

  it("pourcentages de la PR 314 inchangés (33 %, 0 %, 25 %) ; l'élève sans section ne s'ajoute que pour le Préfet de toute l'école", async () => {
    const calcul = async (sectionIds, sansSection) => {
      const v = new Map();
      v.set(`schools/${school}`, { status: "active", schoolType: "Mixte" });
      v.set(`schoolYears/${year}`, { schoolId: school, status: "active", currency: "USD" });
      v.set("users/prefet", { role: "study_director", schoolId: school, studyFunction: "prefect_of_studies", sectionIds });
      v.set("feeTypes/minerval1", { ...base, name: "Minerval", amount: 100, className: "1ère Primaire" });
      v.set("feeTypes/etat1", { ...base, name: "Frais d'état", amount: 25.5, className: "1ère Primaire" });
      v.set("feeTypes/minerval3", { ...base, name: "Minerval", amount: 80, className: "3ème Primaire" });
      v.set("feeTypes/x", { ...base, name: "Minerval", amount: 10.01, className: "Classe X" });
      const eleve = (id, className, section, payes) => {
        v.set(`students/${id}`, { ...base, className, status: "ACTIVE", ...(section ? { section } : {}) });
        for (const [feeTypeId, amount] of Object.entries(payes)) v.set(`payments/${id}-${feeTypeId}`, { ...base, studentId: id, feeTypeId, amount, currency: "USD" });
      };
      eleve("tout-paye", "1ère Primaire", "Primaire", { minerval1: 100, etat1: 25.5 });
      eleve("un-centime", "1ère Primaire", "Primaire", { minerval1: 100, etat1: 25.49 });
      eleve("arriere", "1ère Primaire", "Primaire", { minerval1: 100, etat1: 25.5 });
      eleve("rien-paye", "3ème Primaire", "Primaire", {});
      if (sansSection) eleve("sans-section", "Classe X", undefined, { x: 10 });
      return loadPrefectPayments({ db: memoryDb(v), caller, body: base, arrearsLoader: async ({ studentIds }) => ({ totals: Object.fromEntries(studentIds.map((id) => [id, { USD: id === "arriere" ? 30.15 : 0, CDF: 0 }])) }) });
    };
    for (const result of [await calcul(["Primaire"], true), await calcul(TOUTES, false)]) {
      expect(result.classes.map((row) => [row.className, row.students, row.settledRate])).toEqual([["1ère Primaire", 3, 33], ["3ème Primaire", 1, 0]]);
      expect(result.overall).toEqual({ students: 4, settled: 1, remaining: 3, unknown: 0, settledRate: 25 });
    }
    // Toute l'école : l'élève sans section (0,01 restant) est compté « reste à payer » ; les deux classes ne bougent pas.
    const ecole = await calcul(TOUTES, true);
    expect(ecole.classes.map((row) => [row.className, row.students, row.settledRate])).toEqual([["1ère Primaire", 3, 33], ["3ème Primaire", 1, 0], ["Classe X", 1, 0]]);
    expect(ecole.overall).toEqual({ students: 5, settled: 1, remaining: 4, unknown: 0, settledRate: 20 });
  });
});

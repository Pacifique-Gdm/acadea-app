import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { computePrefectPayments, currentYearRemainingMinor, loadPrefectPayments } from "./prefectPayments.js";

function memoryDb(values) {
  const snap = (path) => ({ exists: values.has(path), id: path.split("/").at(-1), data: () => values.get(path) });
  const query = (name, filters) => ({
    where: (key, op, value) => query(name, [...filters, [key, op, value]]),
    get: async () => ({ docs: [...values].filter(([path, data]) => path.startsWith(`${name}/`) && path.split("/").length === 2
      && filters.every(([key, op, value]) => op === "in" ? value.includes(data[key]) : data[key] === value)).map(([path]) => snap(path)) }),
  });
  return { doc: (path) => ({ get: async () => snap(path) }), collection: (name) => query(name, []) };
}
const school = "school-a", year = "year-1";
const base = { schoolId: school, schoolYearId: year };
function seeded() {
  const v = new Map();
  v.set(`schools/${school}`, { status: "active" });
  v.set(`schoolYears/${year}`, { schoolId: school, status: "active" });
  v.set("users/prefet", { role: "study_director", schoolId: school, studyFunction: "prefect_of_studies", sectionIds: ["Primaire"] });
  v.set("users/directeur", { role: "study_director", schoolId: school, sectionIds: ["Primaire"] });
  for (const [id, className] of [["p1", "1ère Primaire"], ["p2", "1ère Primaire"], ["p3", "1ère Primaire"], ["p4", "3ème Primaire"]]) {
    v.set(`students/${id}`, { ...base, nom: `NOM-${id}`, className, section: "Primaire", status: "ACTIVE" });
  }
  v.set("students/s1", { ...base, nom: "SECONDAIRE", className: "2ème Secondaire", section: "Secondaire", status: "ACTIVE" });
  v.set("students/old", { ...base, nom: "PARTI", className: "1ère Primaire", section: "Primaire", status: "TRANSFERRED" });
  return v;
}
const arrears = { p1: { USD: 0, CDF: 0 }, p2: { USD: 120, CDF: 0 }, p3: { USD: 0, CDF: 0 }, p4: { USD: 0, CDF: 5000 }, s1: { USD: 999, CDF: 0 } };
const loader = vi.fn(async ({ studentIds }) => ({ totals: Object.fromEntries(studentIds.map((id) => [id, arrears[id]])) }));
const call = (uid, values = seeded(), arrearsLoader = loader) => loadPrefectPayments({ db: memoryDb(values), caller: { uid, role: "study_director", schoolId: school }, body: base, arrearsLoader });

describe("lot P4 : situation des paiements du Préfet d'études, sans montant (serveur)", () => {
  it("par classe de SES sections : % soldé (plus rien à payer) et % reste à payer (reste > 0)", async () => {
    const result = await call("prefet");
    expect(result.classes).toEqual([
      { className: "1ère Primaire", students: 3, settled: 2, remaining: 1, unknown: 0, settledRate: 67, remainingRate: 33 },
      { className: "3ème Primaire", students: 1, settled: 0, remaining: 1, unknown: 0, settledRate: 0, remainingRate: 100 },
    ]);
    expect(result.overall).toEqual({ students: 4, settled: 2, remaining: 2, unknown: 0, settledRate: 50 });
  });

  it("le calcul des arriérés de la caisse est demandé seulement pour les élèves actifs de ses sections", async () => {
    loader.mockClear();
    await call("prefet");
    expect(loader.mock.calls.flatMap(([input]) => input.studentIds).sort()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(loader.mock.calls[0][0].schoolIds).toEqual([school]);
  });

  it("ne renvoie aucun montant ni aucun nom d'élève", async () => {
    const text = JSON.stringify(await call("prefet"));
    expect(text).not.toContain("NOM-");
    expect(text).not.toContain("SECONDAIRE");
    expect(text).not.toContain("120");
    expect(text).not.toContain("5000");
    expect(text).not.toMatch(/USD|CDF|amount|montant/i);
  });

  it("calcul impossible : élèves « non calculés », jamais comptés soldés", async () => {
    const result = await call("prefet", seeded(), async () => { throw new Error("contexte"); });
    expect(result.overall).toEqual({ students: 4, settled: 0, remaining: 0, unknown: 4, settledRate: null });
  });

  it("refuse le Directeur des études et un autre rôle ; Préfet sans section : liste vide", async () => {
    await expect(call("directeur")).rejects.toMatchObject({ status: 403 });
    await expect(loadPrefectPayments({ db: memoryDb(seeded()), caller: { uid: "prefet", role: "cashier", schoolId: school }, body: base, arrearsLoader: loader })).rejects.toMatchObject({ status: 403 });
    const values = seeded();
    values.set("users/prefet", { role: "study_director", schoolId: school, studyFunction: "prefect_of_studies" });
    expect((await call("prefet", values)).classes).toEqual([]);
  });

  it("calcul pur : un total invalide est « non calculé »", () => {
    const result = computePrefectPayments({ sections: ["Primaire"], students: [{ id: "a", section: "Primaire", className: "X" }], totals: { a: { USD: Number.NaN, CDF: 0 } } });
    expect(result.classes[0]).toMatchObject({ unknown: 1, settled: 0, remaining: 0 });
  });

  it("le point d'entrée existant porte l'action, sans nouveau fichier api/", () => {
    const source = readFileSync(new URL("../manage-teacher-grading.js", import.meta.url), "utf8");
    expect(source).toContain('action === "prefect-payments"');
    expect(source).toContain("loadPrefectPayments");
  });
});

// 14/12/2026 (oui de Pacifique) : « soldé » = plus rien à payer du tout, année en cours ET arriérés.
describe("situation des paiements du Préfet : année en cours et arriérés, au centime", () => {
  const pay = (v, id, studentId, feeTypeId, amount, schoolYearId = year) => v.set(`payments/${id}`, { schoolId: school, schoolYearId, studentId, feeTypeId, amount, currency: "USD" });
  function money() {
    const v = new Map();
    v.set(`schools/${school}`, { status: "active" });
    v.set(`schoolYears/${year}`, { schoolId: school, status: "active", currency: "USD" });
    v.set("users/prefet", { role: "study_director", schoolId: school, studyFunction: "prefect_of_studies", sectionIds: ["Primaire"] });
    v.set("feeTypes/minerval1", { ...base, name: "Minerval", amount: 100, className: "1ère Primaire" });
    v.set("feeTypes/etat1", { ...base, name: "Frais d'état", amount: 25.5, className: "1ère Primaire" });
    v.set("feeTypes/minerval3", { ...base, name: "Minerval", amount: 80, className: "3ème Primaire" });
    v.set("feeTypes/sec", { ...base, name: "Minerval", amount: 300, className: "2ème Secondaire" });
    v.set("feeTypes/autre-annee", { schoolId: school, schoolYearId: "year-0", name: "Ancien", amount: 999, className: "1ère Primaire" });
    const student = (id, className, section = "Primaire", extra = {}) => v.set(`students/${id}`, { ...base, nom: `NOM-${id}`, className, section, status: "ACTIVE", ...extra });
    student("tout-paye", "1ère Primaire"); pay(v, "a1", "tout-paye", "minerval1", 100); pay(v, "a2", "tout-paye", "etat1", 25.5);
    student("un-centime", "1ère Primaire"); pay(v, "b1", "un-centime", "minerval1", 100); pay(v, "b2", "un-centime", "etat1", 25.49);
    student("arriere", "1ère Primaire"); pay(v, "c1", "arriere", "minerval1", 100); pay(v, "c2", "arriere", "etat1", 25.5);
    student("rien-paye", "3ème Primaire");
    student("secondaire", "2ème Secondaire", "Secondaire");
    return v;
  }
  const arrearsOf = { arriere: { USD: 30.15, CDF: 0 } };
  const moneyLoader = vi.fn(async ({ studentIds }) => ({ totals: Object.fromEntries(studentIds.map((id) => [id, arrearsOf[id] ?? { USD: 0, CDF: 0 }])) }));
  const run = (values, uid = "prefet") => loadPrefectPayments({ db: memoryDb(values), caller: { uid, role: "study_director", schoolId: school }, body: base, arrearsLoader: moneyLoader });

  it("tout payé = soldé ; 0,01 restant = pas soldé ; payé cette année mais arriéré 30,15 = pas soldé ; rien payé = pas soldé", async () => {
    const result = await run(money());
    expect(result.classes).toEqual([
      { className: "1ère Primaire", students: 3, settled: 1, remaining: 2, unknown: 0, settledRate: 33, remainingRate: 67 },
      { className: "3ème Primaire", students: 1, settled: 0, remaining: 1, unknown: 0, settledRate: 0, remainingRate: 100 },
    ]);
    expect(result.overall).toEqual({ students: 4, settled: 1, remaining: 3, unknown: 0, settledRate: 25 });
  });

  it("hors section = non compté (ni ses frais, ni ses arriérés) ; toutes les sections = toute l'école", async () => {
    moneyLoader.mockClear();
    const limited = await run(money());
    expect(limited.classes.map((row) => row.className)).not.toContain("2ème Secondaire");
    expect(moneyLoader.mock.calls.flatMap(([input]) => input.studentIds)).not.toContain("secondaire");
    const values = money();
    values.set("users/prefet", { role: "study_director", schoolId: school, studyFunction: "prefect_of_studies", sectionIds: ["Primaire", "Secondaire"] });
    const all = await run(values);
    expect(all.classes.find((row) => row.className === "2ème Secondaire")).toMatchObject({ students: 1, settled: 0, remaining: 1 });
    expect(all.overall.students).toBe(5);
  });

  it("même calcul que l'Administrateur : frais par frais, un frais payé en trop ne compense pas un autre", () => {
    const fees = [{ id: "m", ...base, amount: 100, className: "X" }, { id: "e", ...base, amount: 25.5, className: "X" }];
    const student = { id: "s", ...base, className: "X" };
    const payments = [{ ...base, studentId: "s", feeTypeId: "m", amount: 125.5 }];
    expect(currentYearRemainingMinor(student, fees, payments)).toBe(2550);
  });

  it("une prise en charge déduite (cas social) compte comme payée ; un paiement d'une autre année ne compte pas pour l'année en cours", () => {
    const fees = [{ id: "m", ...base, amount: 100, className: "X" }];
    const aide = { financialSupport: { d1: { id: "d1", schoolYearId: year, lines: { m: { reductionMinor: 10000 } } } } };
    expect(currentYearRemainingMinor({ id: "s", ...base, className: "X", ...aide }, fees, [])).toBe(0);
    const ancienPaiement = [{ schoolId: school, schoolYearId: "year-0", studentId: "s", feeTypeId: "m", amount: 100 }];
    expect(currentYearRemainingMinor({ id: "s", ...base, className: "X" }, fees, ancienPaiement)).toBe(10000);
  });

  it("frais illisibles : aucun élève compté « soldé »", async () => {
    const db = memoryDb(money());
    const collection = db.collection;
    db.collection = (name) => name === "feeTypes" ? { where: () => ({ where: () => ({ get: async () => { throw new Error("lecture"); } }) }) } : collection(name);
    const result = await loadPrefectPayments({ db, caller: { uid: "prefet", role: "study_director", schoolId: school }, body: base, arrearsLoader: moneyLoader });
    expect(result.overall).toMatchObject({ settled: 0, remaining: 0, unknown: 4, settledRate: null });
  });

  it("ne renvoie toujours aucun montant ni nom d'élève", async () => {
    const text = JSON.stringify(await run(money()));
    expect(text).not.toContain("NOM-");
    expect(text).not.toMatch(/USD|CDF|amount|montant|30\.15|25\.49/i);
  });
});

import { describe, expect, it } from "vitest";
import { listScopedStudentArrears, listStudentArrearsBatch } from "./financialTransactions.js";
import { matchesArrearsFilter } from "../../src/utils/arrearsFilter";
import { loadControlArrearsTotals } from "../../src/services/controlArrearsTotals";

// Correction A (16/12/2026) : chiffres du filtre « Arriérés ≥ / < » du Contrôle, AU CENTIME.
// Arriérés de deux années passées (USD puis CDF), plusieurs frais, paiements partiels, un frais soldé,
// un trop-payé (jamais déduit d'un autre frais) et un frais « Arriéré : non » (pas reporté).
type RecordData = Record<string, unknown>;
function fixture() {
  const data = new Map<string, RecordData>([
    ["schools/a", { status: "active", currency: "USD", activeSchoolYearId: "now" }],
    ["schoolYears/now", { schoolId: "a", status: "active", startsAt: "2026" }],
    ["schoolYears/old", { schoolId: "a", status: "archived", startsAt: "2025", currency: "USD" }],
    ["schoolYears/older", { schoolId: "a", status: "archived", startsAt: "2024", currency: "CDF" }],
    ["feeTypes/minerval", { schoolId: "a", schoolYearId: "old", amount: 100.10, name: "Minerval" }],
    ["feeTypes/bulletin", { schoolId: "a", schoolYearId: "old", amount: 45.55, name: "Bulletin" }],
    ["feeTypes/assurance", { schoolId: "a", schoolYearId: "old", amount: 12, name: "Assurance" }],
    ["feeTypes/sortie", { schoolId: "a", schoolYearId: "old", amount: 7.77, name: "Sortie", carryArrears: false }],
    ["feeTypes/frais-cdf", { schoolId: "a", schoolYearId: "older", amount: 10000, name: "Frais" }],
    ["users/admin", { schoolId: "a", role: "school_admin", status: "active" }],
    ["users/caisse", { schoolId: "a", role: "cashier", status: "active" }],
  ]);
  const student = (i: number) => {
    data.set(`students/current${i}`, { schoolId: "a", schoolYearId: "now", importedFromStudentId: `old${i}`, matricule: `M${i}`, nom: `Nom${i}`, status: "ACTIVE" });
    data.set(`students/old${i}`, { schoolId: "a", schoolYearId: "old", importedFromStudentId: `older${i}`, matricule: `M${i}`, nom: `Nom${i}` });
    data.set(`students/older${i}`, { schoolId: "a", schoolYearId: "older", matricule: `M${i}`, nom: `Nom${i}` });
  };
  const pay = (id: string, studentId: string, schoolYearId: string, feeTypeId: string, amount: number) =>
    data.set(`payments/${id}`, { schoolId: "a", schoolYearId, studentId, feeTypeId, amount });
  // Élève 0 : paiements partiels en deux fois, assurance soldée, CDF partiel avec centimes.
  student(0);
  pay("p0a", "old0", "old", "minerval", 35.35); pay("p0b", "old0", "old", "minerval", 20.20);
  pay("p0c", "old0", "old", "bulletin", 10.05); pay("p0d", "old0", "old", "assurance", 12);
  pay("p0e", "older0", "older", "frais-cdf", 1000.50);
  // Élève 1 : trop-payé sur le minerval (le surplus n'efface pas le bulletin), CDF soldé.
  student(1);
  pay("p1a", "old1", "old", "minerval", 120); pay("p1b", "older1", "older", "frais-cdf", 10000);
  // Élève 2 : rien payé.
  student(2);
  const snapshot = (path: string) => ({ id: path.split("/")[1], exists: data.has(path), data: () => data.get(path) });
  type Filter = { field: string; operator: string; value: unknown };
  type Query = Filter & { collection: string; and?: Filter[] };
  const transaction = {
    getAll: async (...paths: string[]) => paths.map(snapshot),
    get: async (value: string | Query) => {
      if (typeof value === "string") return snapshot(value);
      const filters = [value, ...(value.and ?? [])];
      return { docs: [...data.keys()].filter((path) => path.startsWith(`${value.collection}/`) && filters.every((filter) => {
        const values = filter.operator === "in" ? filter.value as unknown[] : [filter.value];
        return values.includes(data.get(path)![filter.field]);
      })).map(snapshot) };
    },
  };
  const db = { doc: (path: string) => path, collection: (collection: string) => ({ where: (field: string, operator: string, value: unknown) => {
    const query: Query & { where: (f: string, o: string, v: unknown) => typeof query } = { collection, field, operator, value, and: [], where: (f, o, v) => { query.and!.push({ field: f, operator: o, value: v }); return query; } };
    return query;
  } }), runTransaction: <T>(fn: (tx: typeof transaction) => T) => fn(transaction) };
  return { db, ids: ["current0", "current1", "current2"] };
}

// Attendu, calculé à la main :
// Élève 0 : minerval 100,10 − 55,55 = 44,55 ; bulletin 45,55 − 10,05 = 35,50 ; assurance 0 ; sortie non reportée
//           → 80,05 USD ; CDF 10 000 − 1 000,50 = 8 999,50.
// Élève 1 : minerval 0 (trop-payé 19,90 non déduit) ; bulletin 45,55 ; assurance 12 → 57,55 USD ; CDF 0.
// Élève 2 : 100,10 + 45,55 + 12 = 157,65 USD ; CDF 10 000.
const EXPECTED = { current0: { USD: 80.05, CDF: 8999.5 }, current1: { USD: 57.55, CDF: 0 }, current2: { USD: 157.65, CDF: 10000 } };

describe("arriérés du filtre du Contrôle, au centime", () => {
  it("le serveur (Administrateur et Caissier) donne les totaux attendus, identiques à la fiche de chaque élève", async () => {
    const f = fixture();
    for (const uid of ["admin", "caisse"]) {
      const caller = { uid, schoolId: "a", role: uid === "admin" ? "school_admin" : "cashier" };
      const batch = await listStudentArrearsBatch({ db: f.db, caller, body: { schoolYearId: "now", studentIds: f.ids } });
      expect(batch.totals).toEqual(EXPECTED);
    }
    for (const id of f.ids) {
      const one = await listScopedStudentArrears({ db: f.db, schoolIds: ["a"], studentId: id });
      const sum = (currency: string) => one.debts.filter((debt: { currency: string }) => debt.currency === currency)
        .reduce((total: number, debt: { remaining: number }) => total + Math.round(debt.remaining * 100), 0) / 100;
      expect({ USD: sum("USD"), CDF: sum("CDF") }).toEqual(EXPECTED[id as keyof typeof EXPECTED]);
    }
  });

  it("le chargement du Contrôle rend exactement les totaux du serveur (rien d'arrondi, rien d'ajouté)", async () => {
    const f = fixture();
    const caller = { uid: "admin", schoolId: "a", role: "school_admin" };
    const totals = await loadControlArrearsTotals({
      scope: "centimes", schoolYearId: "now",
      students: f.ids.map((id) => ({ id, schoolId: "a", schoolYearId: "now" })), payments: [],
      loader: async (schoolYearId, studentIds) => (await listStudentArrearsBatch({ db: f.db, caller, body: { schoolYearId, studentIds } })).totals,
    });
    expect(totals).toEqual(EXPECTED);
  });

  it("le seuil est respecté au centime près (≥ et <), dans la devise de l'école", () => {
    const usd = { currency: "USD" as const };
    expect(matchesArrearsFilter(EXPECTED.current0, { minimum: "80.05", maximum: "" }, usd)).toBe(true);
    expect(matchesArrearsFilter(EXPECTED.current0, { minimum: "80.06", maximum: "" }, usd)).toBe(false);
    expect(matchesArrearsFilter(EXPECTED.current0, { minimum: "", maximum: "80.05" }, usd)).toBe(false);
    expect(matchesArrearsFilter(EXPECTED.current0, { minimum: "", maximum: "80.06" }, usd)).toBe(true);
    expect(matchesArrearsFilter(EXPECTED.current1, { minimum: "", maximum: "57.56" }, usd)).toBe(true);
    expect(matchesArrearsFilter(EXPECTED.current2, { minimum: "157.65", maximum: "" }, usd)).toBe(true);
    const cdf = { currency: "CDF" as const };
    expect(matchesArrearsFilter(EXPECTED.current0, { minimum: "8999.50", maximum: "" }, cdf)).toBe(true);
    expect(matchesArrearsFilter(EXPECTED.current0, { minimum: "8999.51", maximum: "" }, cdf)).toBe(false);
    // Un élève dont le total est inconnu n'est jamais compté comme zéro.
    expect(matchesArrearsFilter(undefined, { minimum: "", maximum: "1" }, usd)).toBe(false);
  });
});

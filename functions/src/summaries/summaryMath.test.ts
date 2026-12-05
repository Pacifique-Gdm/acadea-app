import { describe, expect, it } from "vitest";
import { key, lineDelta, operationLine, studentLine, summaryView, type Counters, type LineContribution } from "./summaryMath.js";

const fee = (id: string, amount: number, extra: Record<string, unknown> = {}) => ({ id, schoolId: "s", schoolYearId: "y", name: "Minerval", amount, className: "3ème Primaire", ...extra });
const student = { id: "a", schoolId: "s", schoolYearId: "y", className: "3ème Primaire", sexe: "F", parentId: "p1" };
const pay = (id: string, amount: number, extra: Record<string, unknown> = {}) => ({ id, schoolId: "s", studentId: "a", schoolYearId: "y", feeTypeId: "f1", amount, currency: "USD", paidAt: "2026-10-01T09:00:00Z", ...extra });

/** Ce que ferait la base : appliquer chaque différence au résumé, dans l'ordre d'arrivée. */
function applyAll(updates: LineContribution[]) {
  const summary: Counters = {};
  let previous: LineContribution | undefined;
  for (const line of updates) {
    const delta = lineDelta(previous, line);
    for (const [name, value] of Object.entries(delta.c)) summary[name] = (summary[name] ?? 0) + value;
    previous = line;
  }
  return Object.fromEntries(Object.entries(summary).filter(([, value]) => value !== 0));
}

describe("Lot A — calcul des lignes de résumé (centimes)", () => {
  it("compte les montants en centimes entiers, sans erreur d'arrondi", () => {
    const line = studentLine({ schoolId: "s", schoolYearId: "y", studentId: "a", student, feeTypes: [fee("f1", 100.1)], payments: [pay("p1", 0.1), pay("p2", 0.2)] });
    expect(line.c[key("fo", "3ème Primaire", "", "minerval")]).toBe(10010);
    expect(line.c[key("fp", "3ème Primaire", "", "minerval", "USD")]).toBe(30);
    expect(line.d["2026-10-01"]?.[key("fp", "3ème Primaire", "", "minerval", "USD")]).toBe(30);
  });

  it("trop-perçu : au-delà du net dû, et paiements sur un frais qui ne concerne plus l'élève", () => {
    const line = studentLine({ schoolId: "s", schoolYearId: "y", studentId: "a", student,
      feeTypes: [fee("f1", 50), fee("f2", 30, { className: "6ème Primaire", name: "Bus" })],
      payments: [pay("p1", 70), pay("p2", 30, { feeTypeId: "f2" }), pay("p3", 5, { feeTypeId: "f2", refundedByClassChangeId: "c" })] });
    expect(line.c[key("ov", "3ème Primaire", "", "USD")]).toBe(2000 + 3000);
  });

  it("un ancien élève : seuls ses paiements « ancien élève » encaissés dans l'année comptent", () => {
    const line = studentLine({ schoolId: "s", schoolYearId: "y", studentId: "a", student: { ...student, status: "EXITED" }, feeTypes: [fee("f1", 50)],
      payments: [pay("p1", 12, { formerStudent: true, schoolYearId: "old", collectionSchoolYearId: "y" }), pay("p2", 99)] });
    expect(line.c).toEqual({ [key("fm", "USD", "minerval")]: 1200 });
  });

  it("un paiement en double, dans le désordre ou effacé ne fausse jamais le résumé", () => {
    const fees = [fee("f1", 100)];
    const at = (payments: ReturnType<typeof pay>[]) => studentLine({ schoolId: "s", schoolYearId: "y", studentId: "a", student, feeTypes: fees, payments });
    const final = at([pay("p1", 10), pay("p2", 20)]);
    // Ordres différents d'arrivée des recalculs (chaque recalcul relit toutes les fiches de l'élève).
    const orders = [
      [at([pay("p1", 10)]), at([pay("p1", 10), pay("p2", 20)]), final],
      [at([pay("p2", 20)]), final, final],
      [at([pay("p1", 10), pay("p2", 20), pay("p3", 5)]), at([pay("p1", 10)]), final],
    ];
    for (const updates of orders) expect(applyAll(updates)).toEqual(applyAll([final]));
    // Élève effacé : la ligne disparaît, le résumé revient à zéro.
    const removed = studentLine({ schoolId: "s", schoolYearId: "y", studentId: "a", feeTypes: fees, payments: [] });
    expect(applyAll([final, removed])).toEqual({});
  });

  it("dépense et autre entrée : par monnaie et par jour ; ailleurs, aucune contribution", () => {
    const expense = operationLine("expense", { id: "e", schoolId: "s", schoolYearId: "y", amount: 12.34, currency: "CDF", spentAt: "2026-10-02T08:00:00Z" }, "s", "y");
    expect(expense.d["2026-10-02"]?.[key("ex", "CDF")]).toBe(1234);
    expect(operationLine("cashInflow", { id: "i", schoolId: "s", schoolYearId: "autre", amount: 1, currency: "USD", entryDate: "2026-10-02" }, "s", "y")).toEqual({ c: {}, d: {}, names: {} });
  });

  it("aucun chiffre du résumé ne vient d'une date illisible : retour au calcul actuel", () => {
    const line = studentLine({ schoolId: "s", schoolYearId: "y", studentId: "a", student, feeTypes: [fee("f1", 10)], payments: [pay("p1", 1, { paidAt: "01/10/2026" })] });
    expect(summaryView([{ schoolId: "s", currency: "USD", year: line.c }], { sectionOf: () => "Primaire" }).needsFullCalculation).toBe(true);
  });
});

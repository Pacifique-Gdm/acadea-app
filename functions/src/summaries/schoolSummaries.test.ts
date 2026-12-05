import { describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/firestore", () => ({ FieldValue: { increment: (value: number) => ({ increment: value }) }, getFirestore: () => ({}) }));
vi.mock("firebase-functions", () => ({ logger: { info: () => undefined, warn: () => undefined } }));
vi.mock("firebase-functions/v2/firestore", () => ({ onDocumentWritten: (_options: unknown, handler: unknown) => handler }));

const { feeChangeScopes, lineWrites, operationScopes, paymentLineScopes, studentLineScopes } = await import("./schoolSummaries.js");
const { key } = await import("./summaryMath.js");

const payment = { schoolId: "s", studentId: "a", schoolYearId: "y", feeTypeId: "f", amount: 10, currency: "USD", paidAt: "2026-10-01" };

describe("Lot A — quelles lignes recalculer, et quelles écritures faire", () => {
  it("paiement : année du paiement et année d'encaissement ; rien si un champ sans effet change", () => {
    expect(paymentLineScopes(undefined, { ...payment, collectionSchoolYearId: "y2" })).toEqual([
      { schoolId: "s", schoolYearId: "y", studentId: "a" }, { schoolId: "s", schoolYearId: "y2", studentId: "a" }]);
    expect(paymentLineScopes(payment, { ...payment, note: "reçu imprimé" })).toEqual([]);
    expect(paymentLineScopes(payment, { ...payment, studentId: "b" })).toEqual([
      { schoolId: "s", schoolYearId: "y", studentId: "a" }, { schoolId: "s", schoolYearId: "y", studentId: "b" }]);
    expect(paymentLineScopes(undefined, { ...payment, schoolId: "../autre" })).toEqual([]);
  });

  it("élève : seulement si la classe, le statut, le sexe, le parent ou une réduction changent", () => {
    const student = { schoolId: "s", schoolYearId: "y", className: "3ème Primaire" };
    expect(studentLineScopes("a", student, { ...student, phone: "+243" })).toEqual([]);
    expect(studentLineScopes("a", student, { ...student, className: "4ème Primaire" })).toEqual([{ schoolId: "s", schoolYearId: "y", studentId: "a" }]);
  });

  it("frais : classes touchées avant et après ; un frais sans classe touche toute l'école", () => {
    const fee = { schoolId: "s", schoolYearId: "y", amount: 10, name: "Minerval", className: "3ème Primaire" };
    expect(feeChangeScopes(fee, { ...fee, className: "4ème Primaire" })).toEqual([{ schoolId: "s", schoolYearId: "y", classNames: ["3ème Primaire", "4ème Primaire"] }]);
    expect(feeChangeScopes(fee, { ...fee, className: undefined })).toEqual([{ schoolId: "s", schoolYearId: "y", classNames: [] }]);
    expect(feeChangeScopes(fee, { ...fee, updatedAt: "x" })).toEqual([]);
    expect(operationScopes("expense", undefined, { schoolId: "s", schoolYearId: "y", amount: 1, currency: "CDF", spentAt: "2026-10-01" })).toEqual([{ schoolId: "s", schoolYearId: "y" }]);
  });

  it("écritures : la ligne, la différence sur l'école et sur chaque jour ; rien si rien ne change", () => {
    const line = { c: { [key("fp", "c", "", "minerval", "USD")]: 500 }, d: { "2026-10-01": { [key("fp", "c", "", "minerval", "USD")]: 500 } }, names: { minerval: "Minerval" } };
    const writes = lineWrites("summaryStudentLines/s__y__a", { schoolId: "s", schoolYearId: "y" }, { studentId: "a" }, undefined, line, "now");
    expect(writes.map((write) => [write.kind, write.path])).toEqual([
      ["set", "summaryStudentLines/s__y__a"], ["increment", "schoolSummaries/s__y"], ["increment", "schoolDaySummaries/s__y__2026-10-01"]]);
    expect(lineWrites("l", { schoolId: "s", schoolYearId: "y" }, {}, line, line, "now")).toEqual([]);
    const removed = lineWrites("l", { schoolId: "s", schoolYearId: "y" }, {}, line, { c: {}, d: {}, names: {} }, "now");
    expect(removed[0]).toEqual({ kind: "delete", path: "l" });
    expect(removed[1]).toMatchObject({ kind: "increment", increments: { [key("fp", "c", "", "minerval", "USD")]: -500 } });
  });
});

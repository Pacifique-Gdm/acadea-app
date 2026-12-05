import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Accord de Pacifique (5/12/2026, « Oui, ajoute-le ») : avec la relance automatique, une erreur permanente serait relancée
 * jusqu'à 7 jours. Un événement de plus de 24 h n'est donc plus recalculé : erreur notée, sortie sans erreur, aucune écriture.
 * La base est remplacée par un piège : le moindre accès lève « base touchée ».
 */
const spy = vi.hoisted(() => ({ dbUsed: 0, errors: [] as unknown[][] }));
vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { increment: (value: number) => ({ increment: value }) },
  getFirestore: () => new Proxy({}, { get: () => { spy.dbUsed += 1; throw new Error("base touchée"); } }),
}));
vi.mock("firebase-functions", () => ({ logger: { info: () => undefined, warn: () => undefined, error: (...args: unknown[]) => spy.errors.push(args) } }));
vi.mock("firebase-functions/v2/firestore", () => ({ onDocumentWritten: (_options: unknown, handler: unknown) => handler }));

const summaries = await import("./schoolSummaries.js");
type Handler = (event: unknown) => Promise<void>;
const HOUR = 60 * 60 * 1000;
const base = { schoolId: "s", schoolYearId: "y" };
const cases = [
  { name: "onSummaryPaymentWritten", path: "payments/p1", data: { ...base, studentId: "a", feeTypeId: "f1", amount: 12.34, currency: "USD", paidAt: "2026-10-01T09:00:00Z" } },
  { name: "onSummaryStudentWritten", path: "students/a", data: { ...base, className: "3ème Primaire", sexe: "F", status: "ACTIVE" } },
  { name: "onSummaryFeeTypeWritten", path: "feeTypes/f1", data: { ...base, name: "Minerval", amount: 100, className: "3ème Primaire" } },
  { name: "onSummaryExpenseWritten", path: "expenses/e1", data: { ...base, amount: 5.5, currency: "USD", date: "2026-10-01" } },
  { name: "onSummaryCashInflowWritten", path: "cashInflows/c1", data: { ...base, amount: 7.25, currency: "CDF", date: "2026-10-01" } },
] as const;
const fire = (name: string, path: string, data: unknown, ageMs: number | undefined) =>
  ((summaries as unknown as Record<string, Handler>)[name]!)({
    ...(ageMs === undefined ? {} : { time: new Date(Date.now() - ageMs).toISOString() }),
    document: path,
    params: { id: path.split("/")[1] },
    data: { before: { data: () => undefined }, after: { data: () => data } },
  });

beforeEach(() => { spy.dbUsed = 0; spy.errors = []; });

describe("Lot A — un événement de plus de 24 h n'est plus relancé", () => {
  it.each(cases)("$name : événement de 25 h → rien n'est lu ni écrit, aucune erreur levée, erreur notée avec la fonction, le chemin et l'âge", async ({ name, path, data }) => {
    await expect(fire(name, path, data, 25 * HOUR)).resolves.toBeUndefined();
    expect(spy.dbUsed).toBe(0);
    expect(spy.errors).toHaveLength(1);
    expect(spy.errors[0]?.[1]).toEqual({ fonction: name, chemin: path, ageHeures: 25 });
  });

  it.each(cases)("$name : événement récent (1 h) → traité comme avant (la base est bien utilisée)", async ({ name, path, data }) => {
    await expect(fire(name, path, data, HOUR)).rejects.toThrow("base touchée");
    expect(spy.dbUsed).toBeGreaterThan(0);
    expect(spy.errors).toHaveLength(0);
  });

  it("limite : 24 h pile est encore traité ; heure absente ou illisible → traité comme avant", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    expect(summaries.staleEvent("f", { time: "2026-12-04T12:00:00Z" }, now)).toBe(false);
    expect(summaries.staleEvent("f", { time: "2026-12-04T11:59:59Z" }, now)).toBe(true);
    expect(summaries.staleEvent("f", {}, now)).toBe(false);
    expect(summaries.staleEvent("f", { time: "pas une date" }, now)).toBe(false);
  });
});

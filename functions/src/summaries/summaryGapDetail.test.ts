import { beforeEach, describe, expect, it, vi } from "vitest";

/** Contrôle de nuit (accord de Pacifique, 7/12/2026) : chaque écart est noté (école, chiffre, montant) dans les journaux
 * du serveur SEULEMENT ; jamais en notification ni dans la base (le Super admin ne voit jamais l'argent des écoles). */
type Row = Record<string, unknown>;
const base = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), attempts: 1 }));
const logs = vi.hoisted(() => ({ warn: [] as [string, Record<string, unknown>][] }));
const snap = (path: string) => { const data = base.docs.get(path); return { id: path.split("/")[1]!, exists: Boolean(data), data: () => data && structuredClone(data), get: (field: string) => data?.[field] }; };
const query = (collection: string, filters: [string, unknown][] = []): Row => ({
  where: (field: string, _op: string, value: unknown) => query(collection, [...filters, [field, value]]),
  get: async () => ({ docs: [...base.docs.keys()].filter((path) => path.startsWith(`${collection}/`) && filters.every(([field, value]) => base.docs.get(path)![field] === value)).map(snap) }),
});
const ref = (path: string) => ({ path, get: async () => snap(path) });
const merge = (old: Row, next: Row): Row => {
  const out = { ...old };
  for (const [name, value] of Object.entries(next)) {
    if (value && typeof value === "object" && "__inc" in value) out[name] = Number(out[name] ?? 0) + Number((value as { __inc: number }).__inc);
    else out[name] = value && typeof value === "object" && !Array.isArray(value) ? merge((out[name] ?? {}) as Row, value as Row) : value;
  }
  return out;
};
const db = {
  doc: ref, collection: (name: string) => query(name),
  // `attempts` : la transaction est rejouée, comme Firestore quand une fiche change pendant la correction.
  runTransaction: async (work: (tx: unknown) => Promise<unknown>) => {
    for (let attempt = 1; ; attempt += 1) {
      const writes: (() => void)[] = [];
      const result = await work({
        get: (target: { get: () => Promise<unknown> }) => target.get(),
        set: (target: { path: string }, data: Row, options?: { merge?: boolean }) => writes.push(() => base.docs.set(target.path, merge(options?.merge ? base.docs.get(target.path) ?? {} : {}, data))),
        delete: (target: { path: string }) => writes.push(() => base.docs.delete(target.path)),
      });
      if (attempt < base.attempts) continue;
      writes.forEach((apply) => apply());
      return result;
    }
  },
} as never;
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { increment: (value: number) => ({ __inc: value }) }, getFirestore: () => db }));
vi.mock("firebase-functions", () => ({ logger: { info: () => undefined, error: () => undefined, warn: (message: string, data: Record<string, unknown>) => logs.warn.push([message, data]) } }));
vi.mock("firebase-functions/v2/firestore", () => ({ onDocumentWritten: (_options: unknown, handler: unknown) => handler }));
vi.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (_options: unknown, handler: unknown) => handler }));

const { dailyCheck } = await import("./summaryDailyCheck.js");
const { gapDetails } = await import("./summaryGapDetail.js");
const { key } = await import("./summaryMath.js");
const DETAIL = "Contrôle des résumés : détail des écarts.";
const details = () => logs.warn.filter(([message]) => message === DETAIL).map(([, data]) => data);
const EX = key("ex", "USD");

beforeEach(async () => {
  base.docs.clear(); base.attempts = 1;
  base.docs.set("schools/s", { name: "École fictive", activeSchoolYearId: "y", currency: "CDF" });
  base.docs.set("schoolYears/y", { schoolId: "s", currency: "USD" });
  base.docs.set("users/super", { role: "super_admin", status: "active" });
  base.docs.set("expenses/e1", { schoolId: "s", schoolYearId: "y", amount: 7.05, currency: "USD", spentAt: "2026-10-02" });
  base.docs.set("summaryControl/dailyCheck", { corriger: true });
  await dailyCheck(db); // remplit le résumé de l'école
  base.docs.delete("summaryControl/dailyCheck");
  logs.warn = [];
});

describe("contrôle de nuit : détail de chaque écart", () => {
  it("aucun écart : aucun détail", async () => {
    await dailyCheck(db);
    expect(logs.warn).toEqual([]);
  });

  it("lecture seule : école, chiffre, monnaie et montant de l'écart au centime ; rien d'écrit, aucune notification", async () => {
    (base.docs.get("schoolSummaries/s__y")!.c as Row)[EX] = 1000;
    const before = JSON.stringify([...base.docs]);
    await dailyCheck(db);
    expect(details()).toEqual([{ ecole: "s", nom: "École fictive", annee: "y", origine: "totaux", action: "noté seulement", total: 1,
      details: [{ fiche: "schoolSummaries/s__y", chiffre: "Dépenses", periode: "année", monnaie: "USD", range: 10, juste: 7.05, ecart: 2.95 }] }]);
    expect(JSON.stringify([...base.docs])).toBe(before);
  });

  it("correction : chaque correction notée une seule fois même si la transaction recommence ; aucune notification créée", async () => {
    base.docs.set("summaryControl/dailyCheck", { corriger: true });
    base.docs.set("expenses/e2", { schoolId: "s", schoolYearId: "y", amount: 1.1, currency: "USD", spentAt: "2026-10-03" });
    (base.docs.get("schoolSummaries/s__y")!.c as Row)[EX] = 1000;
    base.docs.get("schoolSummaries/s__y")!.aVerifier = { chemin: "x" };
    base.attempts = 2;
    await dailyCheck(db);
    const [fiches, totaux, ...others] = details();
    expect(others).toEqual([]);
    expect(fiches).toMatchObject({ origine: "fiches", action: "correction" });
    expect(fiches!.details).toContainEqual({ fiche: "expenses/e2", chiffre: "Dépenses", periode: "année", monnaie: "USD", range: 0, juste: 1.1, ecart: -1.1 });
    expect(fiches!.details).toContainEqual({ fiche: "expenses/e2", chiffre: "Dépenses", periode: "2026-10-03", monnaie: "USD", range: 0, juste: 1.1, ecart: -1.1 });
    expect(totaux).toMatchObject({ origine: "totaux", action: "correction", details: [{ chiffre: "Dépenses", range: 11.1, juste: 8.15, ecart: 2.95 }] });
    expect(logs.warn.filter(([message]) => message.includes("marque « à vérifier » retirée"))).toHaveLength(1);
    expect((base.docs.get("schoolSummaries/s__y")!.c as Row)[EX]).toBe(815);
    expect([...base.docs.keys()].filter((path) => path.startsWith("notifications/"))).toEqual([]);
  });

  it("une longue liste n'est jamais coupée : écrite en plusieurs lignes de journal", async () => {
    for (let n = 0; n < 60; n += 1) (base.docs.get("schoolSummaries/s__y")!.c as Row)[key("pa", `Classe ${n}`, "", "USD")] = 100;
    await dailyCheck(db);
    expect(details().map((row) => (row.details as unknown[]).length)).toEqual([50, 10]);
    expect(details().every((row) => row.total === 60)).toBe(true);
  });

  it("chiffres en français ; frais dans la monnaie de l'année ; jamais l'identifiant d'un parent", () => {
    const c = { [key("fe", "3ème Primaire", "", "minerval")]: 15025, [key("fp", "3ème Primaire", "", "minerval", "CDF")]: 50, [key("fm", "USD", "minerval")]: 100,
      [key("par", "3ème Primaire", "", "parent-secret")]: 1, [key("n", "3ème Primaire", "", "F")]: 1 };
    const list = gapDetails("students/a", undefined, { c, d: {} }, "USD");
    const of = (label: string) => list.find((row) => row.chiffre.startsWith(label));
    expect(of("Frais à payer")).toMatchObject({ chiffre: "Frais à payer — 3ème Primaire, minerval", monnaie: "USD", juste: 150.25, ecart: -150.25 });
    expect(of("Payé par frais")).toMatchObject({ chiffre: "Payé par frais — 3ème Primaire, minerval", monnaie: "CDF", juste: 0.5 });
    expect(of("Payé par d'anciens élèves")).toMatchObject({ chiffre: "Payé par d'anciens élèves — minerval", monnaie: "USD", juste: 1 });
    expect(of("Nombre d'élèves")).toEqual({ fiche: "students/a", chiffre: "Nombre d'élèves — 3ème Primaire, F", periode: "année", range: 0, juste: 1, ecart: -1 });
    expect(JSON.stringify(list)).not.toContain("parent-secret");
  });
});

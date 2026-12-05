import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Consigne de Pacifique (5/12/2026) : réduire au maximum le risque d'erreur des 5 fonctions.
 * Fausse base en mémoire qui se comporte comme Firestore pour les transactions : une transaction dont une fiche lue
 * (ou le résultat d'une recherche) a changé avant l'enregistrement recommence (5 essais au plus).
 */
type Row = Record<string, unknown>;
const fake = vi.hoisted(() => {
  const state = {
    docs: new Map<string, { data: Row; version: number }>(), clock: 0,
    failCommit: [] as unknown[], beforeCommit: [] as (() => Promise<void>)[], retries: 0,
  };
  type Filter = [string, unknown];
  const isInc = (value: unknown): value is { __inc: number } => Boolean(value && typeof value === "object" && "__inc" in (value as Row));
  const merge = (current: Row, data: Row): Row => {
    const out: Row = { ...current };
    for (const [name, value] of Object.entries(data)) {
      if (isInc(value)) out[name] = Number(out[name] ?? 0) + value.__inc;
      else if (value && typeof value === "object" && !Array.isArray(value)) out[name] = merge((out[name] ?? {}) as Row, value as Row);
      else out[name] = value;
    }
    return out;
  };
  const write = (path: string, data: Row | null, options?: { merge?: boolean }) => {
    state.clock += 1;
    if (data === null) { state.docs.delete(path); return; }
    const current = state.docs.get(path)?.data ?? {};
    state.docs.set(path, { data: options?.merge ? merge(current, data) : merge({}, data), version: state.clock });
  };
  const snapshotOf = (path: string) => {
    const data = state.docs.get(path)?.data;
    return { id: path.split("/").at(-1)!, exists: data !== undefined, data: () => (data === undefined ? undefined : structuredClone(data)), get: (field: string) => data?.[field] };
  };
  const matching = (collection: string, filters: Filter[]) => [...state.docs.keys()]
    .filter((path) => path.startsWith(`${collection}/`) && path.split("/").length === 2)
    .filter((path) => filters.every(([field, value]) => state.docs.get(path)?.data[field] === value)).sort();
  const query = (collection: string, filters: Filter[] = []): Row => ({
    collection, filters,
    where: (field: string, _op: string, value: unknown) => query(collection, [...filters, [field, value]]),
    select: () => query(collection, filters),
    get: async () => { const docs = matching(collection, filters).map(snapshotOf); return { docs, empty: !docs.length }; },
  });
  const ref = (path: string) => ({
    path, id: path.split("/").at(-1)!,
    get: async () => snapshotOf(path),
    set: async (data: Row, options?: { merge?: boolean }) => write(path, data, options),
  });
  const db = {
    doc: ref,
    collection: (name: string) => query(name),
    runTransaction: async <T>(work: (tx: unknown) => Promise<T>) => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const reads = new Map<string, number>();
        const queries: { collection: string; filters: Filter[]; ids: string }[] = [];
        const writes: (() => void)[] = [];
        const tx = {
          get: async (target: { path?: string; collection?: string; filters?: Filter[] }) => {
            if (target.path) { reads.set(target.path, state.docs.get(target.path)?.version ?? 0); return snapshotOf(target.path); }
            const paths = matching(target.collection!, target.filters ?? []);
            for (const path of paths) reads.set(path, state.docs.get(path)!.version);
            queries.push({ collection: target.collection!, filters: target.filters ?? [], ids: paths.join() });
            const docs = paths.map(snapshotOf);
            return { docs, empty: !docs.length };
          },
          set: (target: { path: string }, data: Row, options?: { merge?: boolean }) => writes.push(() => write(target.path, data, options)),
          delete: (target: { path: string }) => writes.push(() => write(target.path, null)),
        };
        const result = await work(tx);
        const hook = state.beforeCommit.shift();
        if (hook) await hook();
        const failure = state.failCommit.shift();
        if (failure) throw failure;
        const stale = [...reads].some(([path, version]) => (state.docs.get(path)?.version ?? 0) !== version)
          || queries.some((item) => matching(item.collection, item.filters).join() !== item.ids);
        if (stale) { state.retries += 1; continue; }
        writes.forEach((apply) => apply());
        return result;
      }
      throw Object.assign(new Error("Transaction abandonnée (trop de conflits)."), { code: 10 });
    },
  };
  return { state, db, write };
});
const logs = vi.hoisted(() => ({ warn: [] as unknown[][], error: [] as unknown[][] }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { increment: (value: number) => ({ __inc: value }) }, getFirestore: () => fake.db }));
vi.mock("firebase-functions", () => ({ logger: { info: () => undefined, warn: (...args: unknown[]) => logs.warn.push(args), error: (...args: unknown[]) => logs.error.push(args) } }));
vi.mock("firebase-functions/v2/firestore", () => ({ onDocumentWritten: (_options: unknown, handler: unknown) => handler }));
vi.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (_options: unknown, handler: unknown) => handler }));

const summaries = await import("./schoolSummaries.js");
const { dailyCheck } = await import("./summaryDailyCheck.js");
const { key } = await import("./summaryMath.js");
type Handler = (event: unknown) => Promise<void>;
const HANDLER: Record<string, string> = { payments: "onSummaryPaymentWritten", students: "onSummaryStudentWritten", feeTypes: "onSummaryFeeTypeWritten", expenses: "onSummaryExpenseWritten", cashInflows: "onSummaryCashInflowWritten" };
const data = (path: string) => (fake.state.docs.has(path) ? structuredClone(fake.state.docs.get(path)!.data) : undefined);
/** Écrit (ou efface) une vraie fiche, puis lance la fonction comme Google : avant / après. */
async function save(path: string, next: Row | null) {
  const before = data(path);
  fake.write(path, next);
  await fire(path, before);
}
const fire = (path: string, before: Row | undefined) => ((summaries as unknown as Record<string, Handler>)[HANDLER[path.split("/")[0]!]!]!)({
  time: new Date().toISOString(), document: path, params: { id: path.split("/")[1] },
  data: { before: { data: () => before }, after: { data: () => data(path) } },
});
const counters = (path = "schoolSummaries/s__y") => (data(path)?.c ?? {}) as Record<string, number>;
const FP = key("fp", "3ème Primaire", "", "minerval", "USD");
const N = key("n", "3ème Primaire", "", "F");
const ERR = key("err");
const student = { schoolId: "s", schoolYearId: "y", className: "3ème Primaire", sexe: "F", status: "ACTIVE" };
const payment = (amount: unknown, extra: Row = {}) => ({ schoolId: "s", studentId: "a", schoolYearId: "y", feeTypeId: "f1", amount, currency: "USD", paidAt: "2026-10-01T09:00:00Z", ...extra });

beforeEach(() => {
  fake.state.docs.clear();
  fake.state.failCommit = [];
  fake.state.beforeCommit = [];
  fake.state.retries = 0;
  logs.warn = [];
  logs.error = [];
  fake.write("schools/s", { name: "École", activeSchoolYearId: "y", currency: "USD" });
  fake.write("schoolYears/y", { schoolId: "s", name: "2026-2027" });
  fake.write("feeTypes/f1", { schoolId: "s", schoolYearId: "y", name: "Minerval", amount: 100, className: "3ème Primaire" });
  fake.write("students/a", student);
});

describe("Lot A — consigne 1 : une fiche ancienne ou mal écrite ne fait jamais planter une fonction", () => {
  it("montant manquant : fiche mise de côté, « fiche à vérifier » + identifiant dans les journaux, école à vérifier, pas de relance", async () => {
    await save("students/a", { ...student, sexe: "F" });
    await expect(save("payments/p1", payment(undefined))).resolves.toBeUndefined();
    expect(counters()[ERR]).toBe(1);
    expect(counters()[FP]).toBeUndefined();
    expect(logs.warn.some(([message, detail]) => String(message).includes("fiche à vérifier") && (detail as Row).fiche === "payments/p1")).toBe(true);
    // Fiche corrigée : la ligne redevient juste, la marque disparaît.
    await save("payments/p1", payment(12.34));
    expect(counters()[ERR] ?? 0).toBe(0);
    expect(counters()[FP]).toBe(1234);
  });

  it("vieux formats : montant en texte, date Firestore, monnaie absente → aucun plantage, rien de deviné", async () => {
    await expect(save("payments/p1", payment("12.50"))).resolves.toBeUndefined();
    await expect(save("payments/p2", payment(5, { paidAt: { seconds: 1790000000, nanoseconds: 0 } }))).resolves.toBeUndefined();
    await expect(save("payments/p3", payment(5, { currency: undefined }))).resolves.toBeUndefined();
    expect(counters()[ERR]).toBe(1); // une seule ligne d'élève, en erreur : l'école est « à vérifier »
    expect(counters()[FP]).toBeUndefined();
    await expect(save("expenses/e1", { schoolId: "s", schoolYearId: "y", amount: "abc", currency: "USD", spentAt: "2026-10-02" })).resolves.toBeUndefined();
    expect(counters()[ERR]).toBe(2);
    expect(logs.warn.some(([, detail]) => (detail as Row).fiche === "expenses/e1")).toBe(true);
    await expect(save("payments/p9", { amount: 3 })).resolves.toBeUndefined(); // sans école ni année
    expect(logs.warn.some(([message, detail]) => String(message).includes("illisible") && (detail as Row).fiche === "payments/p9")).toBe(true);
  });

  it("montant à 0 : compté comme un paiement de 0, sans erreur", async () => {
    await save("payments/p1", payment(0));
    expect(counters()[ERR] ?? 0).toBe(0);
    expect(counters()[key("pn", "3ème Primaire", "", "USD")]).toBe(1);
    expect(counters()[FP] ?? 0).toBe(0);
  });
});

describe("Lot A — consigne 2 : seule une panne passagère est relancée", () => {
  it("coupure réseau (code 14) ou surcharge (code 8) : erreur levée → Google relance ; la relance donne le bon total", async () => {
    fake.write("payments/p1", payment(12.34));
    fake.state.failCommit = [Object.assign(new Error("UNAVAILABLE"), { code: 14 })];
    await expect(fire("payments/p1", undefined)).rejects.toThrow("UNAVAILABLE");
    fake.state.failCommit = [Object.assign(new Error("RESOURCE_EXHAUSTED"), { code: 8 })];
    await expect(fire("payments/p1", undefined)).rejects.toThrow();
    expect(data("schoolSummaries/s__y")).toBeUndefined();
    await fire("payments/p1", undefined);
    expect(counters()[FP]).toBe(1234);
  });

  it("erreur permanente (index manquant, accès refusé, erreur de programme) : notée, école « à vérifier », PAS de relance", async () => {
    for (const failure of [Object.assign(new Error("FAILED_PRECONDITION: index"), { code: 9 }), Object.assign(new Error("PERMISSION_DENIED"), { code: 7 }), new TypeError("x is undefined")]) {
      fake.write("payments/p1", payment(12.34));
      fake.state.failCommit = [failure];
      logs.error = [];
      await expect(fire("payments/p1", undefined)).resolves.toBeUndefined();
      expect(logs.error[0]?.[0]).toMatch(/erreur permanente/);
      expect((data("schoolSummaries/s__y")?.aVerifier as Row).chemin).toBe("payments/p1");
    }
    expect(data("payments/p1")).toEqual(payment(12.34)); // la fiche du paiement n'est jamais touchée
  });
});

describe("Lot A — consigne 4 : cas rares", () => {
  it("paiement corrigé puis annulé (effacé) : le total suit, au centime", async () => {
    await save("payments/p1", payment(10));
    await save("payments/p1", payment(12.34));
    expect(counters()[FP]).toBe(1234);
    await save("payments/p1", null);
    expect(counters()[FP] ?? 0).toBe(0);
    expect(Object.values((data("schoolDaySummaries/s__y__2026-10-01")?.c ?? {}) as Record<string, number>).every((value) => value === 0)).toBe(true);
  });

  it("double clic sur « payer » : le même événement reçu deux fois en même temps ne compte qu'une fois", async () => {
    fake.write("payments/p1", payment(12.34));
    await Promise.all([fire("payments/p1", undefined), fire("payments/p1", undefined)]);
    expect(counters()[FP]).toBe(1234);
    // Deux paiements vraiment enregistrés : comptés deux fois, comme dans le calcul actuel (la fiche fait foi).
    await save("payments/p2", payment(12.34));
    expect(counters()[FP]).toBe(2468);
  });

  it("élève changé d'école : retiré de l'ancienne, compté dans la nouvelle ; fiche d'élève effacée : retirée", async () => {
    await save("students/a", { ...student, parentId: "par1" });
    expect(counters()[N]).toBe(1);
    await save("students/a", { ...student, schoolId: "t", schoolYearId: "y2" });
    expect(counters()[N] ?? 0).toBe(0);
    expect(counters("schoolSummaries/t__y2")[N]).toBe(1);
    await save("students/a", null);
    expect(counters("schoolSummaries/t__y2")[N] ?? 0).toBe(0);
  });

  it("école supprimée : aucune fonction ne plante ; dépense effacée : retirée du total", async () => {
    fake.write("schools/s", null);
    await expect(save("payments/p1", payment(5))).resolves.toBeUndefined();
    await save("expenses/e1", { schoolId: "s", schoolYearId: "y", amount: 7.05, currency: "USD", spentAt: "2026-10-02" });
    expect(counters()[key("ex", "USD")]).toBe(705);
    await save("expenses/e1", null);
    expect(counters()[key("ex", "USD")] ?? 0).toBe(0);
  });
});

describe("Lot A — remplissage et fonctions en même temps : un paiement n'est ni perdu ni compté deux fois", () => {
  it("un paiement arrive PENDANT le recalcul du remplissage, et sa fonction finit avant : le remplissage recommence", async () => {
    await save("payments/p1", payment(10));
    // Le remplissage lit l'élève (p1 seulement) ; avant qu'il enregistre, p2 est payé et sa fonction passe en entier.
    fake.state.beforeCommit = [async () => { await save("payments/p2", payment(2.5)); }];
    await summaries.recomputeStudentLine(fake.db as never, { schoolId: "s", schoolYearId: "y", studentId: "a" });
    expect(fake.state.retries).toBeGreaterThan(0);
    expect(counters()[FP]).toBe(1250);
    expect(counters()[key("pn", "3ème Primaire", "", "USD")]).toBe(2);
  });

  it("un paiement enregistré pendant le remplissage, dont la fonction passe APRÈS : compté une fois", async () => {
    await save("payments/p1", payment(10));
    fake.state.beforeCommit = [async () => { fake.write("payments/p2", payment(2.5)); }];
    await summaries.recomputeStudentLine(fake.db as never, { schoolId: "s", schoolYearId: "y", studentId: "a" });
    await fire("payments/p2", undefined);
    await fire("payments/p2", undefined); // relance en double
    expect(counters()[FP]).toBe(1250);
  });

  it("un frais changé pendant le recalcul : la ligne n'est jamais écrite avec l'ancien frais", async () => {
    await save("payments/p1", payment(150));
    fake.state.beforeCommit = [async () => { fake.write("feeTypes/f1", { schoolId: "s", schoolYearId: "y", name: "Minerval", amount: 200, className: "3ème Primaire" }); }];
    await summaries.recomputeStudentLine(fake.db as never, { schoolId: "s", schoolYearId: "y", studentId: "a" });
    expect(counters()[key("fe", "3ème Primaire", "", "minerval")]).toBe(20000);
    expect(counters()[key("ov", "3ème Primaire", "", "USD")] ?? 0).toBe(0);
  });
});

describe("Lot A — consigne 6 : contrôle quotidien de chaque cahier", () => {
  async function filled() {
    await save("students/a", { ...student, parentId: "par1" });
    await save("payments/p1", payment(12.34));
    await save("expenses/e1", { schoolId: "s", schoolYearId: "y", amount: 7.05, currency: "USD", spentAt: "2026-10-02" });
  }

  it("cahier juste : 0 écart, rien n'est écrit", async () => {
    await filled();
    const before = JSON.stringify([...fake.state.docs]);
    const { report } = await dailyCheck(fake.db as never);
    expect(report).toMatchObject({ mode: "lecture seule", ecoles: 1, controlees: 1, ecartsLignes: 0, ecartsCompteurs: 0, fichesAVerifier: 0 });
    expect(JSON.stringify([...fake.state.docs])).toBe(before);
  });

  it("écarts trouvés en lecture seule (rien écrit), puis corrigés quand la correction est activée ; ensuite 0 écart", async () => {
    await filled();
    // Écarts simulés : un compteur faussé, une ligne d'élève faussée, un paiement écrit sans que la fonction passe.
    fake.write("schoolSummaries/s__y", { c: { [FP]: 999 } }, { merge: true });
    fake.write("summaryStudentLines/s__y__a", { c: { [N]: 5 } }, { merge: true });
    fake.write("payments/p2", payment(1));
    const before = JSON.stringify([...fake.state.docs]);
    const check = await dailyCheck(fake.db as never);
    expect(check.report.ecartsLignes).toBe(1);
    expect(check.report.ecartsCompteurs).toBeGreaterThan(0);
    expect(JSON.stringify([...fake.state.docs])).toBe(before);

    fake.write("summaryControl/dailyCheck", { corriger: true });
    fake.write("schoolSummaries/s__y", { aVerifier: { chemin: "payments/x" } }, { merge: true });
    const fixed = await dailyCheck(fake.db as never);
    expect(fixed.report.mode).toBe("correction");
    expect(counters()[FP]).toBe(1334);
    expect(counters()[N]).toBe(1);
    expect(data("schoolSummaries/s__y")?.aVerifier).toBeUndefined();
    expect(data("payments/p2")).toEqual(payment(1)); // les vraies fiches ne sont jamais touchées
    const again = await dailyCheck(fake.db as never);
    expect(again.report).toMatchObject({ ecartsLignes: 0, ecartsCompteurs: 0, fichesAVerifier: 0 });
  });
});

describe("Lot A — consigne 5 : les règles de sécurité ne peuvent pas bloquer les fonctions", () => {
  it("les fonctions écrivent avec le droit serveur (Admin SDK), jamais avec le SDK des écrans soumis aux règles", () => {
    for (const file of ["schoolSummaries.ts", "summaryDailyCheck.ts"]) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      expect(source).toMatch(/from "firebase-admin\/firestore"/);
      expect(source).not.toMatch(/from "firebase\/firestore"/);
    }
  });
});

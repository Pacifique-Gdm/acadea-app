import { beforeEach, describe, expect, it } from "vitest";
import { clearControlArrearsTotals, loadControlArrearsTotals, peekControlArrearsTotals, type ControlArrearsLoader } from "./controlArrearsTotals";
import { FinancialRequestError } from "./financialTransactions";

// Correction A (16/12/2026) : « Les arriérés n'ont pas pu être chargés » en boucle sur le filtre « Arriérés ≥ ».
const students = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `e${String(i).padStart(4, "0")}`, schoolId: "a", schoolYearId: "now" }));
const totalFor = (id: string) => ({ USD: Number(id.slice(1)) / 100 + 0.05, CDF: 0 });

/** Serveur fictif : même règle que le vrai limiteur (N demandes par fenêtre d'une minute). */
function server(limit: number) {
  let clock = 0, windowStart = 0, count = 0;
  const calls: string[][] = [];
  const loader: ControlArrearsLoader = async (_year, ids) => {
    if (clock - windowStart >= 60_000) { windowStart = clock; count = 0; }
    if (count >= limit) throw new FinancialRequestError(429, "resource-exhausted", "Trop de tentatives.", Math.ceil((windowStart + 60_000 - clock) / 1000));
    count += 1;
    calls.push(ids);
    return Object.fromEntries(ids.map((id) => [id, totalFor(id)]));
  };
  const sleep = async (ms: number) => { clock += ms; };
  return { loader, sleep, calls };
}

/** L'ancienne boucle du Contrôle, recopiée telle quelle (paquets de 50, aucune attente, aucun souvenir). */
async function oldLoop(list: { id: string }[], loader: ControlArrearsLoader) {
  const totals: Record<string, { USD: number; CDF: number }> = {};
  for (let offset = 0; offset < list.length; offset += 50) Object.assign(totals, await loader("now", list.slice(offset, offset + 50).map((s) => s.id)));
  return totals;
}

beforeEach(() => clearControlArrearsTotals());

describe("chargement des arriérés du filtre du Contrôle", () => {
  it("AVANT : 800 élèves (16 paquets) avec 15 demandes par minute → toujours refusé, à chaque relance", async () => {
    const fake = server(15);
    await expect(oldLoop(students(800), fake.loader)).rejects.toMatchObject({ status: 429 });
    // La relance repart de zéro et retombe sur le même refus : d'où la boucle.
    await expect(oldLoop(students(800), fake.loader)).rejects.toMatchObject({ status: 429 });
  });

  it("APRÈS : 800 élèves, même avec l'ancienne limite de 15, le calcul finit (attente du délai demandé par le serveur)", async () => {
    const fake = server(15);
    const list = students(800);
    const totals = await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], loader: fake.loader, sleep: fake.sleep });
    expect(Object.keys(totals!)).toHaveLength(800);
    for (const student of list) expect(totals![student.id]).toEqual(totalFor(student.id));
    expect(fake.calls).toHaveLength(16); // chaque paquet demandé une seule fois avec succès
  });

  it("APRÈS : avec la nouvelle limite de 60, 800 élèves passent sans aucune attente", async () => {
    const fake = server(60);
    let waited = 0;
    await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: students(800), payments: [], loader: fake.loader, sleep: async (ms) => { waited += ms; } });
    expect(waited).toBe(0);
    expect(fake.calls).toHaveLength(16);
  });

  it("un nouveau calcul ne redemande rien si rien n'a changé, et seulement l'élève dont un paiement a changé", async () => {
    const fake = server(60);
    const list = students(120);
    const payments = [{ id: "p1", amount: 10, studentId: "e0007", schoolYearId: "old" }];
    await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments, loader: fake.loader });
    expect(fake.calls).toHaveLength(3);
    expect(peekControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments })).toBeDefined();
    await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments, loader: fake.loader });
    expect(fake.calls).toHaveLength(3);
    const changed = [...payments, { id: "p2", amount: 5.25, studentId: "e0007", schoolYearId: "old" }];
    expect(peekControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: changed })).toBeUndefined();
    await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: changed, loader: fake.loader });
    expect(fake.calls).toHaveLength(4);
    expect(fake.calls[3]).toEqual(["e0007"]);
  });

  it("un autre utilisateur, une autre école ou d'autres frais (autre « scope ») ne réutilisent jamais ces totaux", async () => {
    const fake = server(60);
    await loadControlArrearsTotals({ scope: "admin|a|frais-v1", schoolYearId: "now", students: students(10), payments: [], loader: fake.loader });
    expect(peekControlArrearsTotals({ scope: "admin|a|frais-v2", schoolYearId: "now", students: students(10), payments: [] })).toBeUndefined();
    expect(peekControlArrearsTotals({ scope: "admin|a|frais-v1", schoolYearId: "autre", students: students(10), payments: [] })).toBeUndefined();
  });

  it("un total gardé plus d'une minute est redemandé (paiement d'arriéré fait ailleurs, hors des paiements connus)", async () => {
    const fake = server(60);
    let clock = 1_000_000;
    const now = () => clock;
    const list = students(10);
    await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], loader: fake.loader, now });
    clock += 60_000;
    expect(peekControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], now })).toBeDefined();
    await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], loader: fake.loader, now });
    expect(fake.calls).toHaveLength(1);
    clock += 1;
    expect(peekControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], now })).toBeUndefined();
    await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], loader: fake.loader, now });
    expect(fake.calls).toHaveLength(2);
  });

  it("une panne au 3e paquet : la relance reprend au 3e paquet, sans redemander les deux premiers", async () => {
    const fake = server(60);
    let fail = true;
    const loader: ControlArrearsLoader = async (year, ids) => {
      if (fail && fake.calls.length === 2) throw new FinancialRequestError(503, "unavailable", "Service indisponible.");
      return fake.loader(year, ids);
    };
    const list = students(150);
    await expect(loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], loader })).rejects.toMatchObject({ status: 503 });
    fail = false;
    const totals = await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: list, payments: [], loader });
    expect(fake.calls).toHaveLength(3);
    expect(Object.keys(totals!)).toHaveLength(150);
  });

  it("une erreur qui n'est pas « trop de demandes » remonte telle quelle (pas de total inventé)", async () => {
    const loader: ControlArrearsLoader = async () => { throw new FinancialRequestError(409, "conflict", "Plusieurs fiches historiques correspondent à cet élève pour la même année."); };
    await expect(loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: students(3), payments: [], loader }))
      .rejects.toThrow("Plusieurs fiches historiques correspondent à cet élève pour la même année.");
  });

  it("une réponse sans le total d'un élève est refusée", async () => {
    const loader: ControlArrearsLoader = async (_year, ids) => Object.fromEntries(ids.slice(1).map((id) => [id, totalFor(id)]));
    await expect(loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: students(3), payments: [], loader })).rejects.toThrow("Réponse des arriérés incomplète.");
  });

  it("trois refus « trop de demandes » de suite pour le même paquet : l'erreur est montrée, sans boucle sans fin", async () => {
    let calls = 0;
    const loader: ControlArrearsLoader = async () => { calls += 1; throw new FinancialRequestError(429, "resource-exhausted", "Trop de tentatives.", 5); };
    await expect(loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: students(3), payments: [], loader, sleep: async () => undefined })).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(4);
  });

  it("un calcul annulé (filtre changé) s'arrête et ne rend rien", async () => {
    const fake = server(60);
    let cancelled = false;
    const loader: ControlArrearsLoader = async (year, ids) => { cancelled = true; return fake.loader(year, ids); };
    expect(await loadControlArrearsTotals({ scope: "s", schoolYearId: "now", students: students(120), payments: [], loader, isCancelled: () => cancelled })).toBeUndefined();
    expect(fake.calls).toHaveLength(1);
  });
});

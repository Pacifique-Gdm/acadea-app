import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { armLoadRetry } from "../hooks/useLoadRetry";
import { clearControlArrearsTotals, loadControlArrearsTotals, type ControlArrearsLoader } from "./controlArrearsTotals";
import { FinancialRequestError } from "./financialTransactions";

// Correction A (16/12/2026), question de Pacifique : l'écran S'ARRÊTE-t-il si le serveur refuse toujours ?
// On assemble exactement ce que fait le Contrôle : chargement (loadControlArrearsTotals) + relances automatiques
// de useLoadRetry (armLoadRetry : 15 s, 30 s, 60 s, et aussitôt au retour du réseau), réarmées à chaque échec.
const students = Array.from({ length: 195 }, (_, i) => ({ id: `e${i}`, schoolId: "a", schoolYearId: "now" })); // 4 paquets

function screen(loader: ControlArrearsLoader) {
  const network = new EventTarget();
  const attempt = { current: 0 };
  const times: number[] = [];
  const start = Date.now();
  let disarm: (() => void) | undefined;
  const counted: ControlArrearsLoader = (year, ids) => { times.push(Date.now() - start); return loader(year, ids); };
  const run = async () => {
    disarm?.(); disarm = undefined; // le message est effacé au départ de la relance (failed = false)
    try {
      await loadControlArrearsTotals({ scope: "essai", schoolYearId: "now", students, payments: [], loader: counted });
    } catch {
      disarm = armLoadRetry({ target: network, retry: () => { void run(); }, attempt });
    }
  };
  return { run, times, goOnline: () => network.dispatchEvent(new Event("online")) };
}
const within = (times: number[], ms: number) => times.filter((time) => time < ms).length;

beforeEach(() => { clearControlArrearsTotals(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe("le Contrôle s'arrête quand le serveur refuse toujours", () => {
  it("refus « trop de demandes » permanent : 6 demandes au plus en 5 minutes, 16 en tout, puis plus rien", async () => {
    const s = screen(async () => { throw new FinancialRequestError(429, "resource-exhausted", "Trop de tentatives.", 60); });
    void s.run();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(within(s.times, 5 * 60_000)).toBe(6);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    // 4 essais de l'écran (1 + 3 relances) × 4 demandes (1 + 3 attentes du délai de 60 s), puis arrêt.
    expect(s.times).toHaveLength(16);
    const total = s.times.length;
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(s.times).toHaveLength(total);
  });

  it("autre refus permanent (ex. fiche ambiguë, 409) : 4 demandes (0 s, 15 s, 45 s, 1 min 45), puis plus rien", async () => {
    const s = screen(async () => { throw new FinancialRequestError(409, "conflict", "Plusieurs fiches historiques correspondent à cet élève pour la même année."); });
    void s.run();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(s.times).toEqual([0, 15_000, 45_000, 105_000]);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(s.times).toHaveLength(4);
  });

  it("le retour du réseau relance une seule série (pas de boucle) : 4 demandes de plus par retour du réseau", async () => {
    const s = screen(async () => { throw new FinancialRequestError(409, "conflict", "Refus."); });
    void s.run();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(s.times).toHaveLength(4);
    s.goOnline();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(s.times).toHaveLength(8);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(s.times).toHaveLength(8);
  });
});

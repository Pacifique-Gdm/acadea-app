// Lot « lectures du Dashboard », solution 3 : la première réponse des écoutes ne relance plus
// le chargement ; le chargement attend ces premières réponses pour ne perdre aucun changement.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Firestore } from "@firebase/firestore";
const mocks = vi.hoisted(() => ({ listeners: [] as Array<{ next: (s: unknown) => void; error: () => void }> }));
vi.mock("@firebase/firestore", () => ({ collection: (_db: unknown, name: string) => name, where: (field: string, op: string, value: unknown) => ({ field, op, value }), query: (...args: unknown[]) => args,
  onSnapshot: (_q: unknown, _options: unknown, next: (s: unknown) => void, error: () => void) => { mocks.listeners.push({ next, error }); return vi.fn(); } }));
import { subscribeCoordinationDashboardUpdates } from "./coordinationDashboardUpdates";
const snapshot = (fromCache = false, hasPendingWrites = false) => ({ metadata: { fromCache, hasPendingWrites }, docChanges: () => [{}] });
const answerAll = () => mocks.listeners.forEach((listener) => listener.next(snapshot()));

describe("solution 3 : premières réponses des écoutes", () => {
  beforeEach(() => { vi.useFakeTimers(); mocks.listeners.length = 0; });
  afterEach(() => vi.useRealTimers());

  it("prévient une seule fois quand chaque écoute a répondu, sans aucun vrai changement", async () => {
    const reload = vi.fn().mockResolvedValue(undefined), onReady = vi.fn();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, ["a", "b"], false, reload, vi.fn(), { a: "ya", b: "yb" }, onReady);
    expect(mocks.listeners).toHaveLength(14);
    mocks.listeners.slice(0, 13).forEach((listener) => listener.next(snapshot()));
    mocks.listeners[13].next(snapshot(true)); // cache local : ne compte pas
    expect(onReady).not.toHaveBeenCalled();
    mocks.listeners[13].next(snapshot());
    expect(onReady).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(400);
    expect(reload.mock.calls.every(([real]) => real === false)).toBe(true);
    mocks.listeners[3].next(snapshot()); // un paiement après l'ouverture
    await vi.advanceTimersByTimeAsync(400);
    expect(reload).toHaveBeenLastCalledWith(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(onReady).toHaveBeenCalledOnce();
    stop();
  });

  it("au moindre doute (écoute en erreur) : prêt quand même, et une première réponse tardive compte comme un changement", async () => {
    const reload = vi.fn().mockResolvedValue(undefined), onReady = vi.fn(), onError = vi.fn();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, ["a"], false, reload, onError, { a: "ya" }, onReady);
    mocks.listeners[0].error();
    expect(onReady).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    mocks.listeners[1].next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload).toHaveBeenLastCalledWith(true);
    stop();
  });

  it("au moindre doute (pas de réponse après 15 s) : prêt quand même, la réponse tardive relit", async () => {
    const reload = vi.fn().mockResolvedValue(undefined), onReady = vi.fn();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, ["a"], false, reload, vi.fn(), { a: "ya" }, onReady);
    mocks.listeners.slice(1).forEach((listener) => listener.next(snapshot()));
    await vi.advanceTimersByTimeAsync(14_000);
    expect(onReady).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(onReady).toHaveBeenCalledOnce();
    mocks.listeners[0].next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload).toHaveBeenLastCalledWith(true);
    stop();
  });

  it("arrêtée avant les réponses : ne prévient jamais", async () => {
    const onReady = vi.fn();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, ["a"], false, vi.fn().mockResolvedValue(undefined), vi.fn(), { a: "ya" }, onReady);
    stop(); answerAll();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("le portail lit une seule fois, après les premières réponses, et relit si l'écoute repart sur un modèle déjà affiché", () => {
    const portal = readFileSync("src/modules/coordination/CoordinationPortal.tsx", "utf8");
    expect(portal).toContain("if (!hadRealChange) return;");
    expect(portal).toContain("if (db && listenersReadyKey !== supervisionKey) return;");
    expect(portal).toContain("if (loadedSupervisionKeyRef.current === listenKey) void onChange(true)");
    expect(portal).toContain("activeYears, onReady);");
    // Le chargement ne dépend plus de la fiche des écoles : une fiche modifiée ne relance ni l'écoute ni la lecture.
    expect(portal).toContain("}, [activeYears, supervisionScope, user.role]);");
  });
});

// Lot lectures 3, étape 5 : Répartition des frais (Coordination), recharger seulement l'école changée.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const tokens: Record<string, string> = {};
// Montants calculés « par le serveur » : ici, une fonction fixe de l'école et de sa version.
const versions: Record<string, number> = {};
const workspaceOf = (schoolId: string) => ({ school: { id: schoolId }, year: { id: `y-${schoolId}` }, totals: { USD: Math.round(versions[schoolId] * 1234.56 * 100) / 100, CDF: versions[schoolId] * 2500 } });
vi.mock("./feeAllocation", () => ({
  allocationRequest: vi.fn(async (action: string, body: { schoolId: string }) => { calls.push(`${action}:${body.schoolId}`); return { schoolId: body.schoolId, token: tokens[body.schoolId] }; }),
  loadAllocationWorkspace: vi.fn(async (schoolId: string) => { calls.push(`get-workspace:${schoolId}`); return workspaceOf(schoolId); }),
}));
const store = await import("./feeAllocationStore");
const { counterScopeOf } = await import("./feeAllocationChangeCounter");
const schools = Array.from({ length: 20 }, (_, index) => `s${index + 1}`);

beforeEach(() => {
  calls.length = 0; store.forgetAllocationSnapshots();
  for (const id of schools) { tokens[id] = `t-${id}-1`; versions[id] = 1; }
});

describe("Répartition : seulement l'école dont le compteur a bougé", () => {
  it("compteur de l'école 2 : empreinte puis données de l'école 2 seulement ; l'école 1 n'est pas relue", async () => {
    await store.loadAllocationSnapshot("u", ["s1", "s2"]);
    calls.length = 0;
    versions.s2 = 2; tokens.s2 = "t-s2-2";
    const snapshot = await store.reloadAllocationSchool("u", ["s1", "s2"], "s2");
    expect(calls).toEqual(["get-forecast-revision:s2", "get-workspace:s2"]);
    expect(snapshot.workspaces).toEqual([workspaceOf("s1"), workspaceOf("s2")]);
    expect(snapshot.tokens).toEqual({ s1: "t-s1-1", s2: "t-s2-2" });
    expect(store.peekAllocationSnapshot("u", ["s2", "s1"])).toBe(snapshot);
  });

  it("totaux identiques au centime à ceux d'un rechargement complet (20 écoles), pour bien moins de lectures", async () => {
    await store.loadAllocationSnapshot("u", schools);
    versions.s7 = 3; tokens.s7 = "t-s7-3";
    calls.length = 0;
    const partial = await store.reloadAllocationSchool("u", schools, "s7");
    const partialCalls = calls.length;
    calls.length = 0;
    const full = await store.loadAllocationSnapshot("u", schools, true);
    expect(partial.workspaces).toEqual(full.workspaces);
    expect(partial.tokens).toEqual(full.tokens);
    expect(partialCalls).toBe(2);
    expect(calls.length).toBe(40);
    expect(await store.allocationSnapshotIsCurrent(partial)).toBe(true);
  });

  it("au moindre doute, rechargement complet comme avant (rien de gardé, école inconnue, chargement en cours)", async () => {
    await store.reloadAllocationSchool("u", ["s1", "s2"], "s2");
    expect(calls.filter((call) => call.startsWith("get-workspace"))).toHaveLength(2);
    calls.length = 0;
    await store.reloadAllocationSchool("u", ["s1", "s2"], "s9");
    expect(calls.filter((call) => call.startsWith("get-workspace"))).toHaveLength(2);
    calls.length = 0;
    const pending = store.loadAllocationSnapshot("u", ["s1", "s2"], true);
    await store.reloadAllocationSchool("u", ["s1", "s2"], "s1");
    await pending;
    expect(calls.filter((call) => call.startsWith("get-workspace")).length).toBeGreaterThanOrEqual(4);
  });

  it("un chargement complet commencé après la recharge d'une école l'emporte (jamais de donnée plus ancienne)", async () => {
    await store.loadAllocationSnapshot("u", ["s1", "s2"]);
    versions.s2 = 2;
    const one = store.reloadAllocationSchool("u", ["s1", "s2"], "s2");
    versions.s1 = 5; versions.s2 = 5;
    const full = store.loadAllocationSnapshot("u", ["s1", "s2"], true);
    await Promise.all([one, full]);
    expect(store.peekAllocationSnapshot("u", ["s1", "s2"])!.workspaces).toEqual([workspaceOf("s1"), workspaceOf("s2")]);
  });

  it("le compteur transmet l'école et l'année (identifiant école__année)", () => {
    expect(counterScopeOf("s2__2026-2027")).toEqual({ schoolId: "s2", schoolYearId: "2026-2027" });
    expect(counterScopeOf("sans-separateur")).toBeUndefined();
    expect(counterScopeOf("__y")).toBeUndefined();
  });

  it("le tiroir recharge l'école du compteur ; l'évènement local recharge son école, ou toutes si elle est inconnue", () => {
    const drawer = readFileSync(new URL("../modules/menu/FeeAllocationDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain('useAllocationChangeCounters(counterScopes, (scope) => void refresh(scope ? { schoolId: scope.schoolId } : "reload"));');
    expect(drawer).toContain('void refresh(schoolId ? { schoolId } : "reload");');
    expect(drawer).toContain("if (typeof mode === \"object\") snapshot = await reloadAllocationSchool(user.id, schoolIds, mode.schoolId);");
  });
});

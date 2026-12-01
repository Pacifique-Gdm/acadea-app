import { beforeEach, describe, expect, it, vi } from "vitest";

// Lot lectures 3, étape 2 : chaque tiroir du Menu Coordination lit seulement ce qu'il affiche,
// avec les MÊMES requêtes qu'avant pour les montants (chiffres identiques au centime).
type Filter = { field: string; op: string; value: unknown };
const mocks = vi.hoisted(() => ({
  reads: [] as Array<{ name: string; filters: Filter[] }>,
  rows: new Map<string, Array<Record<string, unknown>>>(),
}));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  limit: (count: number) => ({ limit: count }),
  startAfter: (cursor: unknown) => ({ startAfter: cursor }),
  query: (...args: unknown[]) => args,
  getDocs: async (q: unknown[]) => {
    const name = (q[0] as { name: string }).name;
    const filters = q.slice(1).filter((part): part is Filter => typeof part === "object" && part !== null && "field" in part);
    mocks.reads.push({ name, filters });
    const docs = (mocks.rows.get(name) ?? []).filter((row) => filters.every((filter) => filter.op === "in" ? (filter.value as unknown[]).includes(row[filter.field]) : row[filter.field] === filter.value));
    return { docs: docs.map((row) => ({ id: String(row.id), data: () => row })) };
  },
}));

import { ALL_COORDINATION_READ_PARTS, coordinationDrawerReadParts, loadCoordinationReadModel, type CoordinationReadModel } from "./coordinationReadModel";
import { coordinationMenuMissingParts, emptyCoordinationMenuModelCache, mergeCoordinationMenuParts } from "../modules/coordination/coordinationMenuModelCache";

const schools = ["s1", "s2"];
const fixture: Record<string, Array<Record<string, unknown>>> = {
  students: [{ id: "e1", schoolId: "s1", schoolYearId: "y1", status: "ACTIVE" }, { id: "e2", schoolId: "s2", schoolYearId: "y2", status: "ACTIVE" }, { id: "e3", schoolId: "s1", schoolYearId: "y0", status: "ACTIVE" }],
  feeTypes: [{ id: "f1", schoolId: "s1", schoolYearId: "y1", amount: 150000, currency: "CDF" }, { id: "f2", schoolId: "s2", schoolYearId: "y2", amount: 120.5, currency: "USD" }],
  payments: [
    { id: "p1", schoolId: "s1", schoolYearId: "y1", amount: 40000.25, currency: "CDF" },
    { id: "p2", schoolId: "s1", schoolYearId: "y0", collectionSchoolYearId: "y1", amount: 10000, currency: "CDF" },
    { id: "p3", schoolId: "s2", schoolYearId: "y2", amount: 63.2, currency: "USD" },
    { id: "p4", schoolId: "s2", schoolYearId: "y2", amount: 5, currency: "XYZ" },
  ],
  expenses: [{ id: "x1", schoolId: "s1", schoolYearId: "y1", amount: 2500.75, currency: "CDF" }],
  cashInflows: [{ id: "c1", schoolId: "s2", schoolYearId: "y2", amount: 15.55, currency: "USD" }],
  users: [{ id: "u1", schoolId: "s1", role: "cashier" }, { id: "u2", schoolId: "s1", role: "parent" }],
  schoolYears: [{ id: "y1", schoolId: "s1" }, { id: "y2", schoolId: "s2" }],
  auditLogs: [{ id: "a1", schoolId: "s1", action: "x" }, { id: "a2", coordinationId: "coord", action: "y" }],
};
const collections = () => [...new Set(mocks.reads.map((read) => read.name))].sort();
const MONEY = ["cashInflows", "expenses", "feeTypes", "payments", "students"] as const;

beforeEach(() => { mocks.reads.length = 0; mocks.rows.clear(); Object.entries(fixture).forEach(([name, rows]) => mocks.rows.set(name, rows)); });

describe("Menu Coordination : chaque tiroir lit seulement ce qu'il affiche", () => {
  it("sans liste de parties, la lecture reste exactement celle d'avant (9 requêtes pour une école)", async () => {
    await loadCoordinationReadModel("coord", ["s1"]);
    expect(mocks.reads).toHaveLength(9);
  });

  it("Types de frais et Rapport financier : 5 collections de montants, ni comptes, ni années, ni journaux", async () => {
    for (const drawer of ["fees", "finance"]) {
      mocks.reads.length = 0;
      await loadCoordinationReadModel("coord", schools, undefined, coordinationDrawerReadParts(drawer));
      expect(collections()).toEqual([...MONEY]);
    }
  });

  it("Personnels : seulement les comptes du personnel ; Historique : seulement les journaux ; Cas sociaux : 4 collections", async () => {
    await loadCoordinationReadModel("coord", schools, undefined, coordinationDrawerReadParts("personnel"));
    expect(collections()).toEqual(["users"]);
    mocks.reads.length = 0;
    const history = await loadCoordinationReadModel("coord", schools, undefined, coordinationDrawerReadParts("history"));
    expect(collections()).toEqual(["auditLogs"]);
    expect(history.auditLogs.map((item) => item.id).sort()).toEqual(["a1", "a2"]);
    mocks.reads.length = 0;
    await loadCoordinationReadModel("coord", schools, undefined, coordinationDrawerReadParts("socialSupport"));
    expect(collections()).toEqual(["feeTypes", "payments", "schoolYears", "students"]);
  });

  it("montants identiques au centime : mêmes lignes, même ordre que le chargement complet (2 devises, devise inconnue, arriérés encaissés)", async () => {
    const full = await loadCoordinationReadModel("coord", schools);
    const fullReads = mocks.reads.filter((read) => (MONEY as readonly string[]).includes(read.name));
    mocks.reads.length = 0;
    const parts = await loadCoordinationReadModel("coord", schools, undefined, coordinationDrawerReadParts("finance"));
    for (const name of MONEY) expect(parts[name]).toEqual(full[name]);
    // Mêmes requêtes (mêmes filtres) qu'avant pour chaque collection de montants.
    expect(mocks.reads).toEqual(fullReads);
    const total = (model: CoordinationReadModel, currency: string) => Math.round(model.payments.filter((item) => item.currency === currency).reduce((sum, item) => sum + Number(item.amount), 0) * 100);
    expect(total(parts, "CDF")).toBe(total(full, "CDF"));
    expect(total(parts, "USD")).toBe(total(full, "USD"));
  });

  it("tiroir inconnu : tout est lu, comme avant", () => {
    expect(coordinationDrawerReadParts("autre")).toEqual(ALL_COORDINATION_READ_PARTS);
  });
});

describe("Menu Coordination : rouvrir un tiroir avec la même actualisation ne relit rien", () => {
  const empty = (): CoordinationReadModel => ({ students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [], personnel: [], schoolYears: [], auditLogs: [] });

  it("Cas sociaux puis Types de frais : seules les dépenses et autres entrées sont lues en plus ; rouvrir ne lit rien", async () => {
    let cache = emptyCoordinationMenuModelCache(empty());
    const open = async (drawer: string, scope = "k1") => {
      const { base, missing } = coordinationMenuMissingParts(cache, scope, coordinationDrawerReadParts(drawer), empty());
      if (missing.length) cache = mergeCoordinationMenuParts(base, await loadCoordinationReadModel("coord", schools, undefined, missing), missing);
      else cache = base;
      return missing;
    };
    expect(await open("socialSupport")).toEqual(["students", "feeTypes", "payments", "schoolYears"]);
    expect(await open("fees")).toEqual(["expenses", "cashInflows"]);
    mocks.reads.length = 0;
    expect(await open("fees")).toEqual([]);
    expect(await open("socialSupport")).toEqual([]);
    expect(mocks.reads).toHaveLength(0);
    // Le modèle gardé a les mêmes montants qu'un chargement complet.
    const full = await loadCoordinationReadModel("coord", schools);
    for (const name of MONEY) expect(cache.model[name]).toEqual(full[name]);
    // Nouvelle actualisation (autre clé) : tout ce que le tiroir affiche est relu.
    expect(await open("fees", "k2")).toEqual(["students", "feeTypes", "payments", "expenses", "cashInflows"]);
  });
});

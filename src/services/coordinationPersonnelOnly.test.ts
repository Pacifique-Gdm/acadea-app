import { beforeEach, describe, expect, it, vi } from "vitest";

// Solution 4 (lot « lectures du Dashboard ») : la Coordination ne lit plus les comptes parents.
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

import { loadCoordinationDashboardReadModel, loadCoordinationReadModel } from "./coordinationReadModel";
import { INTERNAL_PERSONNEL_ROLES } from "./personnel";

const schools = Array.from({ length: 20 }, (_, index) => `school-${index + 1}`);
const users = [
  { id: "admin", schoolId: "school-1", role: "school_admin" },
  { id: "cashier", schoolId: "school-2", role: "cashier" },
  { id: "teacher", schoolId: "school-20", role: "teacher" },
  { id: "parent", schoolId: "school-1", role: "parent" },
  { id: "advisor", schoolId: "school-1", role: "pedagogical_advisor" },
  { id: "outside", schoolId: "school-99", role: "cashier" },
];

describe("Coordination : seulement le personnel, jamais les comptes parents", () => {
  beforeEach(() => { mocks.reads.length = 0; mocks.rows.clear(); mocks.rows.set("users", users); });

  for (const [name, load] of [
    ["Dashboard", () => loadCoordinationDashboardReadModel(schools, false, Object.fromEntries(schools.map((id) => [id, `${id}-year`])))],
    ["Dashboard d'une Sous-coordination", () => loadCoordinationDashboardReadModel(schools, true)],
    ["Menu", () => loadCoordinationReadModel("coord", schools)],
  ] as const) {
    it(`${name} : une requête par école, filtrée sur les 6 rôles du personnel, jamais plus de 30 combinaisons`, async () => {
      const model = await load();
      const reads = mocks.reads.filter((read) => read.name === "users");
      expect(reads).toHaveLength(schools.length);
      for (const read of reads) {
        expect(read.filters.find((filter) => filter.field === "schoolId")).toMatchObject({ op: "==" });
        expect(read.filters.find((filter) => filter.field === "role")).toEqual({ field: "role", op: "in", value: [...INTERNAL_PERSONNEL_ROLES] });
        const combinations = read.filters.reduce((total, filter) => total * (filter.op === "in" ? (filter.value as unknown[]).length : 1), 1);
        expect(combinations).toBeLessThanOrEqual(30);
        expect((read.filters.find((filter) => filter.field === "role")?.value as string[])).not.toContain("parent");
      }
      expect(new Set(reads.map((read) => read.filters.find((filter) => filter.field === "schoolId")?.value))).toEqual(new Set(schools));
      // Même personnel qu'avant : les parents, conseillers et écoles extérieures restent exclus.
      expect(model.personnel.map((user) => user.id).sort()).toEqual(["admin", "cashier", "teacher"]);
    });
  }

  it("aucune école : aucune lecture des comptes", async () => {
    await loadCoordinationDashboardReadModel([], false);
    expect(mocks.reads.filter((read) => read.name === "users")).toHaveLength(0);
  });
});

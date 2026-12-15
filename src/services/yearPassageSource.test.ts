import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ filled: new Set<string>(), fromCache: false, fail: false, reads: 0 }));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: () => "students", limit: (value: number) => ({ limit: value }),
  where: (field: string, _operator: string, value: string) => ({ field, value }),
  query: (_source: unknown, ...parts: Array<{ field?: string; value?: string; limit?: number }>) => parts,
  getDocs: async (parts: Array<{ field?: string; value?: string; limit?: number }>) => {
    store.reads += 1;
    if (store.fail) throw new Error("réseau");
    expect(parts.some((part) => part.limit === 1)).toBe(true);
    const year = parts.find((part) => part.field === "schoolYearId")?.value ?? "";
    return { empty: !store.filled.has(year), metadata: { fromCache: store.fromCache } };
  },
}));
import { hasStudentsToPass } from "./yearPassageSource";

describe("carte « Passage d'année » : seulement si une ancienne année a des élèves", () => {
  beforeEach(() => { store.filled = new Set(); store.fromCache = false; store.fail = false; store.reads = 0; });
  it("ancienne année vide : pas de carte ; une seule fiche lue par année", async () => {
    expect(await hasStudentsToPass("s", ["2026"])).toBe(false);
    expect(store.reads).toBe(1);
  });
  it("une ancienne année avec des élèves suffit", async () => {
    store.filled.add("2025");
    expect(await hasStudentsToPass("s", ["2025", "2026"])).toBe(true);
  });
  it("dans le doute (réseau coupé ou réponse gardée sur l'appareil), la carte reste", async () => {
    store.fail = true;
    expect(await hasStudentsToPass("s", ["2026"])).toBe(true);
    store.fail = false; store.fromCache = true;
    expect(await hasStudentsToPass("s", ["2026"])).toBe(true);
  });
});

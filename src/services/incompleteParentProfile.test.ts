import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, ParentProfile } from "../types";

// Deux fiches Parent incomplètes, telles que la base peut les renvoyer : liste d'élèves absente, puis vide.
const fiches = vi.hoisted(() => [
  { id: "parent-sans-liste", schoolId: "school-a", schoolYearId: "year-a", status: "active" },
  { id: "parent-liste-vide", schoolId: "school-a", schoolYearId: "year-a", status: "active", studentIds: [] },
]);
const snapshot = vi.hoisted(() => (path: unknown) => ({
  docs: path === "parents" ? fiches.map(({ id, ...data }) => ({ id, data: () => data })) : [],
  metadata: { fromCache: false, hasPendingWrites: false },
}));
const listeners = vi.hoisted(() => new Map<unknown, (value: unknown) => void>());
const effects = vi.hoisted(() => [] as Array<() => void>);

vi.mock("../firebase", () => ({ db: {}, firebaseReady: true }));
vi.mock("react", () => ({ useEffect: (effect: () => void) => effects.push(effect) }));
vi.mock("firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<typeof import("firebase/firestore")>(),
  collection: vi.fn((_db: unknown, path: string) => path),
  query: vi.fn((path: unknown) => path),
  where: vi.fn(),
  getDocs: vi.fn(async (path: unknown) => snapshot(path)),
  onSnapshot: vi.fn((path: unknown, ...rest: unknown[]) => {
    listeners.set(path, rest.find((value) => typeof value === "function") as (value: unknown) => void);
    return () => undefined;
  }),
}));

import { useRealtimeSchoolRecords } from "../hooks/useRealtimeSchoolRecords";
import { disciplineParentScope } from "../utils/disciplineSectionScope";
import { parentEmailExists } from "../utils/parents";
import { buildParentsDirectory, noChildrenMessage } from "../utils/parentsDirectory";
import { startSchoolRefresh } from "./firestoreData";

const admin = { id: "user-a", name: "E2E", role: "school_admin", schoolId: "school-a", status: "active" } as AppUser;

function verifieEcran(parents: ParentProfile[]) {
  expect(parents.map((parent) => parent.studentIds)).toEqual([[], []]);
  const entries = buildParentsDirectory(parents, [], { schoolId: "school-a", schoolYearId: "year-a" });
  expect(entries).toHaveLength(2);
  expect(entries.map((entry) => noChildrenMessage(entry.parent))).toEqual(["Aucun enfant rattaché", "Aucun enfant rattaché"]);
  expect(() => disciplineParentScope(admin, parents, [])).not.toThrow();
  expect(parentEmailExists("parent0001@ecole.test", [], parents)).toBe(false);
}

describe("fiche Parent incomplète : jamais d'écran blanc", () => {
  beforeEach(() => { listeners.clear(); effects.length = 0; });

  it("au chargement de l'école, liste absente ou vide", async () => {
    let parents: ParentProfile[] = [];
    const task = startSchoolRefresh(admin, "year-a", (result) => { if (result.data?.parents) parents = result.data.parents; });
    await task.done;
    task.stop();
    verifieEcran(parents);
  });

  it("à la mise à jour en direct, liste absente ou vide", () => {
    const onData = vi.fn();
    useRealtimeSchoolRecords({ user: admin, schoolId: "school-a", schoolYearId: "year-a", onData });
    effects[0]();
    listeners.get("parents")?.(snapshot("parents"));
    verifieEcran(onData.mock.calls.at(-1)?.[0].parents);
  });

  it("garde le message de l'année quand des élèves sont rattachés ailleurs", () => {
    expect(noChildrenMessage({ studentIds: ["eleve-1"] })).toBe("Aucun enfant lié dans cette année scolaire.");
  });
});

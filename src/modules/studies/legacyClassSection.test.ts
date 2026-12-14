import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "../../types";

const mocks = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), runTransaction: vi.fn() }));
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), onSnapshot: vi.fn(), setDoc: vi.fn(),
  doc: vi.fn((_db: unknown, ...parts: string[]) => parts.join("/")), runTransaction: mocks.runTransaction,
}));

import { savePedagogicalAssignments } from "./studyService";

// Étape 2 « section obligatoire à la création d'une classe » (oui de Pacifique, 14/12/2026).
const user = { id: "director", name: "Direction", email: "direction@test", role: "study_director", schoolId: "s" } as AppUser;
const save = (id: string, name: string) => savePedagogicalAssignments({
  user, schoolId: "s", schoolYearId: "y", teacherId: "t", subjectIds: ["m"], classIds: [id],
  legacyClasses: [{ id, name, schoolId: "s", schoolYearId: "y", section: "Primaire" }], weeklyPeriods: 2, active: true,
});

describe("affectation directe qui crée une ancienne classe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runTransaction.mockImplementation(async (_db: unknown, run: (transaction: unknown) => unknown) => run({ get: mocks.get, set: mocks.set, update: vi.fn(), delete: vi.fn() }));
    mocks.get.mockImplementation(async (path: string) => {
      const missing = path.startsWith("pedagogicalAssignmentLocks/") || path.startsWith("classTitulars/");
      return { exists: () => !missing, data: () => missing ? undefined : { schoolId: "s", schoolYearId: "y", status: "active" } };
    });
  });
  it("enregistre la section certaine", async () => {
    await save("s__y__2eme-humanite", "2ème Humanité");
    expect(mocks.set).toHaveBeenCalledWith("classes/s__y__2eme-humanite", expect.objectContaining({ section: "Secondaire" }));
  });
  it("refuse une section inconnue avant toute écriture", async () => {
    await expect(save("s__y__passerelle", "Classe passerelle")).rejects.toThrow("La section de la classe « Classe passerelle » est inconnue");
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });
});

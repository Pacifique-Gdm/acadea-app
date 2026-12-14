import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, School } from "../types";

// 14/12/2026 : écrans du Directeur et du Préfet : comptes enseignants lus section par section.
type Listener = { source: { filters: Array<{ field: string; operator: string; value: unknown }> }; next: (snapshot: { docs: Array<{ id: string; data: () => unknown }> }) => void; error: (cause: Error) => void };
const firestore = vi.hoisted(() => {
  const listeners: Listener[] = [];
  return {
    listeners,
    collection: vi.fn((_db: unknown, name: string) => ({ name })),
    where: vi.fn((field: string, operator: string, value: unknown) => ({ field, operator, value })),
    query: vi.fn((source: unknown, ...filters: unknown[]) => ({ source, filters })),
    onSnapshot: vi.fn((source: Listener["source"], next: Listener["next"], error: Listener["error"]) => {
      listeners.push({ source, next, error });
      return vi.fn();
    }),
    doc: vi.fn(),
  };
});
vi.mock("../firebase", () => ({ db: {}, firebaseReady: true }));
vi.mock("@firebase/firestore", () => firestore);

import { subscribeToSchoolTeacherAccounts, teacherReadScope, teacherReadScopeFromKey, teacherReadScopeKey } from "./teacherAccounts";
import { subscribeToSchoolPersonnel } from "./personnel";

const school = { id: "school-a", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] } as unknown as School;
const director = (sectionIds: string[]) => ({ id: "dir", role: "study_director", schoolId: "school-a", status: "active", sectionIds }) as unknown as AppUser;
const admin = { id: "admin", role: "school_admin", schoolId: "school-a", status: "active" } as AppUser;
const snap = (...items: Array<Record<string, unknown>>) => ({ docs: items.map((item) => ({ id: String(item.id), data: () => item })) });
const teacher = (id: string, extra: Record<string, unknown>) => ({ id, schoolId: "school-a", role: "teacher", ...extra });

describe("périmètre de lecture des comptes enseignants", () => {
  it("Directeur à 1 ou 2 sections : ses sections ; Préfet de toutes les sections : toute l'école ; sans section : aucun", () => {
    expect(teacherReadScope(director(["Primaire"]), school)).toEqual({ kind: "sections", sections: ["Primaire"] });
    expect(teacherReadScope(director(["Maternelle", "Primaire"]), school)).toEqual({ kind: "sections", sections: ["Maternelle", "Primaire"] });
    expect(teacherReadScope(director(["Maternelle", "Primaire", "CTEB", "Secondaire"]), school)).toEqual({ kind: "school" });
    expect(teacherReadScope(director([]), school)).toEqual({ kind: "none" });
  });

  it("le périmètre se retrouve à l'identique depuis sa clé (écoutes stables)", () => {
    for (const user of [director(["Primaire"]), director(["Maternelle", "Primaire"]), director([]), admin]) {
      const scope = teacherReadScope(user, school);
      expect(teacherReadScopeFromKey(teacherReadScopeKey(scope))).toEqual(scope);
    }
  });

  it("Administrateur et autres rôles : inchangé (toute l'école)", () => {
    expect(teacherReadScope(admin, school)).toEqual({ kind: "school" });
    expect(teacherReadScope({ ...admin, role: "secretary" } as AppUser, school)).toEqual({ kind: "school" });
  });
});

describe("écoute des comptes enseignants par section", () => {
  beforeEach(() => { firestore.listeners.length = 0; vi.clearAllMocks(); });

  it("Directeur limité : deux lectures par section, jamais toute l'école, et seulement ses enseignants", () => {
    const onData = vi.fn();
    subscribeToSchoolTeacherAccounts({ user: director(["Maternelle", "Primaire"]), schoolId: "school-a", teacherScope: teacherReadScope(director(["Maternelle", "Primaire"]), school), onData, onError: vi.fn() });
    expect(firestore.listeners).toHaveLength(2);
    expect(firestore.listeners.map((item) => item.source.filters)).toEqual([
      [{ field: "schoolId", operator: "==", value: "school-a" }, { field: "role", operator: "==", value: "teacher" }, { field: "section", operator: "in", value: ["Maternelle", "Primaire"] }],
      [{ field: "schoolId", operator: "==", value: "school-a" }, { field: "role", operator: "==", value: "teacher" }, { field: "sectionIds", operator: "array-contains-any", value: ["Maternelle", "Primaire"] }],
    ]);
    firestore.listeners[0].next(snap(teacher("t-mat", { section: "Maternelle" }), teacher("t-deux", { section: "Primaire", sectionIds: ["Primaire", "Secondaire"] }), teacher("t-faux", { section: "Primaire", sectionIds: ["Secondaire"] })));
    expect(onData).not.toHaveBeenCalled();
    firestore.listeners[1].next(snap(teacher("t-deux", { section: "Primaire", sectionIds: ["Primaire", "Secondaire"] }), teacher("t-sec-prim", { section: "Secondaire", sectionIds: ["Secondaire", "Primaire"] })));
    expect(onData.mock.lastCall?.[0].map((item: AppUser) => item.id)).toEqual(["t-mat", "t-deux", "t-sec-prim"]);
  });

  it("si la base refuse la lecture par liste de sections, la liste s'affiche quand même (sans erreur)", () => {
    const onData = vi.fn();
    const onError = vi.fn();
    subscribeToSchoolTeacherAccounts({ user: director(["Primaire"]), schoolId: "school-a", teacherScope: teacherReadScope(director(["Primaire"]), school), onData, onError });
    firestore.listeners[1].error(new Error("permission-denied"));
    firestore.listeners[0].next(snap(teacher("t-prim", { section: "Primaire", sectionIds: ["Primaire"] })));
    expect(onError).not.toHaveBeenCalled();
    expect(onData).toHaveBeenLastCalledWith([expect.objectContaining({ id: "t-prim" })]);
    firestore.listeners[0].error(new Error("permission-denied"));
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("compte de Direction sans section : aucune lecture, liste vide", () => {
    const onData = vi.fn();
    subscribeToSchoolTeacherAccounts({ user: director([]), schoolId: "school-a", teacherScope: teacherReadScope(director([]), school), onData, onError: vi.fn() });
    expect(firestore.onSnapshot).not.toHaveBeenCalled();
    expect(onData).toHaveBeenCalledWith([]);
  });

  it("Préfet de toutes les sections et Administrateur : une seule lecture de toute l'école, comme avant", () => {
    subscribeToSchoolTeacherAccounts({ user: director(["Maternelle", "Primaire", "CTEB", "Secondaire"]), schoolId: "school-a", teacherScope: teacherReadScope(director(["Maternelle", "Primaire", "CTEB", "Secondaire"]), school), onData: vi.fn(), onError: vi.fn() });
    subscribeToSchoolTeacherAccounts({ user: admin, schoolId: "school-a", teacherScope: teacherReadScope(admin, school), onData: vi.fn(), onError: vi.fn() });
    expect(firestore.listeners.map((item) => item.source.filters)).toEqual([
      [{ field: "schoolId", operator: "==", value: "school-a" }, { field: "role", operator: "==", value: "teacher" }],
      [{ field: "schoolId", operator: "==", value: "school-a" }, { field: "role", operator: "==", value: "teacher" }],
    ]);
  });

  it("Personnels enseignants : même règle pour le Directeur, Administrateur inchangé", () => {
    const onData = vi.fn();
    subscribeToSchoolPersonnel({ user: director(["Primaire"]), schoolId: "school-a", teacherScope: teacherReadScope(director(["Primaire"]), school), onData, onError: vi.fn() });
    expect(firestore.listeners.map((item) => item.source.filters.at(-1))).toEqual([
      { field: "section", operator: "in", value: ["Primaire"] },
      { field: "sectionIds", operator: "array-contains-any", value: ["Primaire"] },
    ]);
    firestore.listeners[0].next(snap(teacher("t-prim", { section: "Primaire", sectionIds: ["Primaire"], name: "Prof Primaire" })));
    firestore.listeners[1].next(snap());
    expect(onData).toHaveBeenLastCalledWith([expect.objectContaining({ id: "t-prim" })]);
    firestore.listeners.length = 0;
    subscribeToSchoolPersonnel({ user: admin, schoolId: "school-a", teacherScope: teacherReadScope(admin, school), onData: vi.fn(), onError: vi.fn() });
    expect(firestore.listeners[0].source.filters.at(-1)).toMatchObject({ field: "role", operator: "in" });
  });
});

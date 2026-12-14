import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, School } from "../../types";

// 14/12/2026 : portail du Directeur (Accueil, Enseignants, Horaires) : comptes enseignants lus section par section.
type Listener = { source: { source: { name: string }; filters: Array<{ field: string; operator: string; value: unknown }> }; next: (snapshot: { docs: Array<{ id: string; data: () => unknown }> }) => void };
const firestore = vi.hoisted(() => {
  const listeners: Listener[] = [];
  return {
    listeners,
    collection: vi.fn((_db: unknown, name: string) => ({ name })),
    where: vi.fn((field: string, operator: string, value: unknown) => ({ field, operator, value })),
    query: vi.fn((source: unknown, ...filters: unknown[]) => ({ source, filters })),
    onSnapshot: vi.fn((source: Listener["source"], next: Listener["next"]) => { listeners.push({ source, next }); return vi.fn(); }),
  };
});
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({ ...firestore, doc: vi.fn(), runTransaction: vi.fn(), setDoc: vi.fn(), writeBatch: vi.fn() }));

import { subscribeToStudyData } from "./studyService";
import { teacherReadScope } from "../../services/teacherAccounts";

const school = { id: "school-1", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] } as unknown as School;
const director = (sectionIds: string[]) => ({ id: "dir", name: "Direction", email: "d@example.test", role: "study_director", schoolId: "school-1", sectionIds }) as AppUser;
const noop = () => undefined;
function subscribe(user: AppUser, onTeachers = vi.fn()) {
  subscribeToStudyData({ user, teacherScope: teacherReadScope(user, school), schoolId: "school-1", schoolYearId: "year-1", includeStudents: false, onTeachers, onSubjects: noop, onClasses: noop, onStudents: noop,
    onAssignments: noop, onTitulars: noop, onAvailabilities: noop, onPeriods: noop, onTimetables: noop, onTimetableEntries: noop, onRooms: noop, onError: noop });
  return onTeachers;
}
const users = () => firestore.listeners.filter((item) => item.source.source.name === "users");

describe("portail du Directeur : enseignants par section", () => {
  beforeEach(() => { firestore.listeners.length = 0; vi.clearAllMocks(); });

  it("Directeur à 1 section : les comptes enseignants sont lus dans sa section seulement", () => {
    const onTeachers = subscribe(director(["Primaire"]));
    expect(users().map((item) => item.source.filters.at(-1))).toEqual([
      { field: "section", operator: "in", value: ["Primaire"] },
      { field: "sectionIds", operator: "array-contains-any", value: ["Primaire"] },
    ]);
    firestore.listeners.find((item) => item.source.source.name === "teachers")!.next({ docs: [
      { id: "p1", data: () => ({ userId: "t1", schoolId: "school-1", schoolYearId: "year-1", status: "active" }) },
      { id: "p2", data: () => ({ userId: "t2", schoolId: "school-1", schoolYearId: "year-1", status: "active" }) },
    ] });
    users()[0].next({ docs: [{ id: "t1", data: () => ({ name: "Prof Primaire", role: "teacher", schoolId: "school-1", section: "Primaire", sectionIds: ["Primaire"] }) }] });
    users()[1].next({ docs: [] });
    expect(onTeachers).toHaveBeenLastCalledWith([expect.objectContaining({ id: "p1", fullName: "Prof Primaire" })]);
  });

  it("Directeur à 2 sections : ses deux sections ; Préfet de toutes les sections : toute l'école", () => {
    subscribe(director(["Maternelle", "Primaire"]));
    expect(users()[0].source.filters.at(-1)).toEqual({ field: "section", operator: "in", value: ["Maternelle", "Primaire"] });
    firestore.listeners.length = 0;
    subscribe(director(["Maternelle", "Primaire", "CTEB", "Secondaire"]));
    expect(users()).toHaveLength(1);
    expect(users()[0].source.filters).toEqual([{ field: "schoolId", operator: "==", value: "school-1" }, { field: "role", operator: "==", value: "teacher" }]);
  });

  it("compte de Direction sans section : aucun compte enseignant lu", () => {
    const onTeachers = subscribe(director([]));
    expect(users()).toHaveLength(0);
    firestore.listeners.find((item) => item.source.source.name === "teachers")!.next({ docs: [{ id: "p1", data: () => ({ userId: "t1", schoolId: "school-1", schoolYearId: "year-1" }) }] });
    expect(onTeachers).toHaveBeenLastCalledWith([]);
  });
});

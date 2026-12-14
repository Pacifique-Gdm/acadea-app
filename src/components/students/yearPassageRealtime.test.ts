// Passage d'année 1.74.0 : la relecture de fin de passage n'efface jamais les élèves livrés en temps réel.
// Avant la correction, « Élèves à placer » affichait 2 (attente de l'Examen d'État) au lieu de 4.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AppData, AppUser, Student } from "../../types";
import { emptyStudent } from "../../utils/studentUtils";
import { withoutRealtimeCollections } from "../../utils/realtimeManagedCollections";
import { studentsToPlace } from "../../utils/studentPlacement.js";

const drawer = readFileSync(new URL("./ArchivedStudentsImportDrawer.tsx", import.meta.url), "utf8");
const pupil = (id: string, value: Partial<Student>): Student => ({ ...emptyStudent("s", "y"), id, nom: id, prenom: "Un", status: "ACTIVE", ...value });
const classes = [
  { id: "h1", schoolId: "s", schoolYearId: "y", name: "1ère Humanité", active: true },
  { id: "h4", schoolId: "s", schoolYearId: "y", name: "4ème Humanité", active: true },
  { id: "h4-A", schoolId: "s", schoolYearId: "y", name: "4ème Humanité - Sciences - A", parentClassId: "h4", classOptionKey: "h4::sciences", subClassLabel: "A", active: true },
];
const live = [pupil("CTEB8", { className: "1ère Humanité", classId: "h1" }), pupil("PASSE", { className: "4ème Humanité", classId: "h4", option: "Sciences", classOptionKey: "h4::sciences" })];
const count = (students: Student[]) => studentsToPlace(classes as never, students, "s", "y").reduce((sum, group) => sum + group.students.length, 0);

describe("passage d'année : relecture en retard", () => {
  it.each(["school_admin", "secretary"] as AppUser["role"][])("garde les élèves du temps réel (%s)", (role) => {
    const late = { students: [], parents: [], messages: [] } as Partial<AppData>;
    const screen = { students: live, ...withoutRealtimeCollections(late, role) };
    expect(count(screen.students!)).toBe(2);
    expect(withoutRealtimeCollections(late, role)).toEqual({ messages: [] });
  });

  it("garde aussi les frais, paiements et dépenses du temps réel (Administrateur)", () => {
    const late = { feeTypes: [], payments: [], expenses: [], cashInflows: [], valves: [], attendance: [] } as Partial<AppData>;
    expect(withoutRealtimeCollections(late, "school_admin")).toEqual({ attendance: [] });
    expect(withoutRealtimeCollections(late, "secretary")).toEqual({ feeTypes: [], payments: [], expenses: [], cashInflows: [], attendance: [] });
  });

  it("le tiroir passe toujours par ce filtre", () => {
    expect(drawer).toContain("updateData(withoutRealtimeCollections(refreshed, user.role), { persist: false })");
    expect(drawer).not.toContain("updateData(refreshed,");
  });
});

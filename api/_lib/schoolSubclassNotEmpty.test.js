// Décision du 12/12/2026 : une sous-classe qui contient encore des élèves actifs ne se supprime pas (aucun renvoi au parent).
import { describe, expect, it, vi } from "vitest";
import { deleteSchoolSubclass, SUBCLASS_NOT_EMPTY_MESSAGE } from "./schoolSubclassDeletion.js";

function fixture(students) {
  const docs = students.map((student) => ({ id: student.id, ref: { path: `students/${student.id}` }, data: () => ({ schoolId: "school-a", schoolYearId: "year-a", className: "7ème CTEB", ...student }) }));
  const transaction = { get: vi.fn(async (ref) => {
    if (ref.path === "users/actor") return { exists: true, data: () => ({ role: "school_admin", schoolId: "school-a", active: true }) };
    if (ref.path === "classes/sub-a") return { exists: true, data: () => ({ schoolId: "school-a", schoolYearId: "year-a", parentClassId: "parent", subClassLabel: "A", active: true }) };
    if (ref.path === "classes/parent") return { exists: true, data: () => ({ schoolId: "school-a", schoolYearId: "year-a", name: "7ème CTEB" }) };
    const filtered = docs.filter((item) => item.data()[ref.field] === "sub-a");
    return { docs: filtered, size: filtered.length };
  }), update: vi.fn() };
  const db = {
    doc: (path) => ({ path, get: async () => ({ exists: true, data: () => ({ schoolId: "school-a", status: "active" }) }) }),
    collection: () => ({ where: (field) => ({ limit: () => ({ field }) }) }),
    runTransaction: (callback) => callback(transaction),
  };
  return { db, transaction, caller: { uid: "actor", role: "school_admin", schoolId: "school-a" },
    body: { schoolId: "school-a", schoolYearId: "year-a", subclassId: "sub-a", confirmation: "SUPPRIMER CETTE SOUS-CLASSE" } };
}

describe("suppression d'une sous-classe non vide", () => {
  it("refuse tant qu'un élève actif y est, sans rien écrire", async () => {
    const { db, transaction, caller, body } = fixture([{ id: "s1", classId: "parent", subClassId: "sub-a", status: "ACTIVE" }]);
    await expect(deleteSchoolSubclass({ db, caller, body })).rejects.toMatchObject({ code: "subclass-not-empty", message: SUBCLASS_NOT_EMPTY_MESSAGE });
    expect(SUBCLASS_NOT_EMPTY_MESSAGE).toBe("Cette sous-classe contient encore des élèves. Placez d'abord ses élèves dans une autre classe.");
    expect(transaction.update).not.toHaveBeenCalled();
  });
  it("accepte une sous-classe vide (ou avec seulement des élèves archivés)", async () => {
    const { db, transaction, caller, body } = fixture([{ id: "s2", classId: "parent", subClassId: "sub-a", status: "ARCHIVED" }]);
    await expect(deleteSchoolSubclass({ db, caller, body })).resolves.toMatchObject({ status: "deactivated" });
    expect(transaction.update).toHaveBeenCalledWith(expect.objectContaining({ path: "classes/sub-a" }), expect.objectContaining({ active: false }));
  });
});

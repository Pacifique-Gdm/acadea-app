// Retrait d'une option par le serveur (13/12/2026) : retire une option non utilisée, refuse une option
// suivie par un élève actif (message combiné) et refuse tout rôle non autorisé, sans rien écrire.
import { describe, expect, it, vi } from "vitest";
import { OPTION_IN_USE_MESSAGE, removeSchoolOption } from "./schoolOptionRemoval.js";

function fixture(students, role = "school_admin") {
  const school = { schoolOptions: ["Sciences", "Commerciale et Gestion", "Coupe et Couture"] };
  const transaction = {
    get: vi.fn(async (ref) => {
      if (ref.path === "users/actor") return { exists: true, data: () => ({ role, schoolId: "school-a", status: "active" }) };
      if (ref.path === "schools/school-a") return { exists: true, data: () => school };
      return { docs: students.map((student) => ({ data: () => student })) };
    }),
    update: vi.fn(),
  };
  const db = {
    doc: (path) => ({ path }),
    collection: () => ({ where: () => ({ select: () => ({ path: "students?school-a" }) }) }),
    runTransaction: (callback) => callback(transaction),
  };
  return { db, transaction, caller: { uid: "actor", role, schoolId: "school-a" } };
}
const body = (option) => ({ schoolId: "school-a", option, confirmation: "SUPPRIMER CETTE OPTION" });

describe("remove-school-option", () => {
  it("retire de la fiche de l'école une option qu'aucun élève actif ne suit (élève archivé : non bloquant)", async () => {
    const { db, transaction, caller } = fixture([{ option: "Coupe et Couture", status: "ARCHIVED", archivedAt: "2026-07-01" }]);
    await expect(removeSchoolOption({ db, caller, body: body("Coupe et Couture") })).resolves.toMatchObject({ status: "removed", schoolOptions: ["Sciences", "Commerciale et Gestion"] });
    expect(transaction.update).toHaveBeenCalledWith({ path: "schools/school-a" }, expect.objectContaining({ schoolOptions: ["Sciences", "Commerciale et Gestion"] }));
  });
  it("refuse une option encore utilisée, avec le message combiné, sans rien écrire", async () => {
    const { db, transaction, caller } = fixture([{ option: "commerciale  et gestion", status: "ACTIVE" }]);
    await expect(removeSchoolOption({ db, caller, body: body("Commerciale et Gestion") })).rejects.toMatchObject({ code: "option-in-use", statusCode: 409, message: OPTION_IN_USE_MESSAGE });
    expect(OPTION_IN_USE_MESSAGE).toBe("Cette option est encore utilisée par des élèves. Placez d'abord ses élèves dans une autre classe.");
    expect(transaction.update).not.toHaveBeenCalled();
  });
  it("refuse un rôle non autorisé, une autre école et une confirmation fausse, sans rien écrire", async () => {
    for (const role of ["cashier", "teacher", "parent", "super_admin"]) {
      const { db, transaction, caller } = fixture([], role);
      await expect(removeSchoolOption({ db, caller, body: body("Coupe et Couture") })).rejects.toMatchObject({ code: "permission-denied", statusCode: 403 });
      expect(transaction.update).not.toHaveBeenCalled();
    }
    const { db, transaction, caller } = fixture([]);
    await expect(removeSchoolOption({ db, caller: { ...caller, schoolId: "school-b" }, body: body("Coupe et Couture") })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(removeSchoolOption({ db, caller, body: { ...body("Coupe et Couture"), confirmation: "oui" } })).rejects.toMatchObject({ code: "invalid-confirmation" });
    expect(transaction.update).not.toHaveBeenCalled();
  });
});

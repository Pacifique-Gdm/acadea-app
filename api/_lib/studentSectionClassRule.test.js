import { describe, expect, it } from "vitest";
import { InvalidStudentSection, UNKNOWN_CLASS_SECTION_MESSAGE, requiredStudentSection, resolvedStudentSection, studentClassSection } from "./studentSection.js";

// 14/12/2026 (oui de Pacifique, « Oui, code (b) ») : section de l'élève par la règle unique des classes ;
// classe de section inconnue = refus (400), jamais « Primaire » par défaut. CTEB toujours CTEB.
const fakeDb = (classes) => {
  const reads = [];
  const db = { doc: (path) => ({ path }) };
  const reader = { get: async (ref) => { reads.push(ref.path); const id = ref.path.split("/")[1]; return { exists: id in classes, data: () => classes[id] }; } };
  return { db, reader, reads };
};
const base = { schoolId: "s1", schoolYearId: "y1" };

describe("section de l'élève — règle unique des classes", () => {
  it("classe au nom ambigu sans section enregistrée : refus clair (plus de « Primaire » par défaut)", async () => {
    expect(() => requiredStudentSection({ className: "2ème" })).toThrow(UNKNOWN_CLASS_SECTION_MESSAGE);
    expect(() => requiredStudentSection({ className: "1ère A", section: "" })).toThrow(InvalidStudentSection);
    const { db, reader } = fakeDb({ c1: { ...base, name: "2ème" } });
    await expect(resolvedStudentSection(reader, db, { ...base, classId: "c1", className: "2ème" })).rejects.toMatchObject({ statusCode: 400, message: UNKNOWN_CLASS_SECTION_MESSAGE });
  });

  it("classe avec section enregistrée : cette section, même si le nom est ambigu", async () => {
    const { db, reader } = fakeDb({ c1: { ...base, name: "2ème", section: "Maternelle" } });
    expect(await resolvedStudentSection(reader, db, { ...base, classId: "c1", className: "2ème" })).toBe("Maternelle");
  });

  it("sous-classe : la section enregistrée de la classe parente", async () => {
    const { db, reader } = fakeDb({ c1: { ...base, name: "1ère", section: "Secondaire" }, "c1-a": { ...base, name: "1ère - A", parentClassId: "c1" } });
    expect(await resolvedStudentSection(reader, db, { ...base, classId: "c1", subClassId: "c1-a", className: "1ère" })).toBe("Secondaire");
  });

  it("option des Humanités (identifiant « parent::option ») : section de la classe parente", async () => {
    const { db, reader } = fakeDb({ h4: { ...base, name: "4ème", section: "Secondaire" } });
    expect(await studentClassSection(reader, db, { ...base, classId: "h4", classOptionKey: "h4::litteraire", className: "4ème" })).toBe("Secondaire");
  });

  it("école sans document « classes » : le nom certain suffit, sinon refus", async () => {
    const { db, reader } = fakeDb({});
    expect(await resolvedStudentSection(reader, db, { ...base, className: "3ème Primaire" })).toBe("Primaire");
    expect(await resolvedStudentSection(reader, db, { ...base, className: "4ème Humanité" })).toBe("Secondaire");
    await expect(resolvedStudentSection(reader, db, { ...base, className: "3ème" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("CTEB toujours CTEB (nom ou section enregistrée), même si une autre section est envoyée", async () => {
    expect(requiredStudentSection({ className: "7ème CTEB" })).toBe("CTEB");
    expect(requiredStudentSection({ className: "8ème CTEB", section: "Primaire" })).toBe("CTEB");
    const { db, reader } = fakeDb({ c8: { ...base, name: "8ème", section: "CTEB" } });
    expect(await resolvedStudentSection(reader, db, { ...base, classId: "c8", className: "8ème", section: "Secondaire" })).toBe("CTEB");
  });

  it("section envoyée et valide : gardée, même pour une classe ambiguë", async () => {
    const { db, reader } = fakeDb({ c1: { ...base, name: "2ème" } });
    expect(await resolvedStudentSection(reader, db, { ...base, classId: "c1", className: "2ème", section: "Primaire" })).toBe("Primaire");
  });

  it("jamais la classe d'une autre école ou d'une autre année", async () => {
    const { db, reader } = fakeDb({ c1: { schoolId: "autre", schoolYearId: "y1", name: "2ème", section: "Maternelle" }, c2: { schoolId: "s1", schoolYearId: "y0", name: "2ème", section: "Maternelle" } });
    await expect(resolvedStudentSection(reader, db, { ...base, classId: "c1", className: "2ème" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(resolvedStudentSection(reader, db, { ...base, classId: "c2", className: "2ème" })).rejects.toMatchObject({ statusCode: 400 });
  });
});

import { describe, expect, it, vi } from "vitest";
import { exportStudentsPdf, formatStudentPdfClassName, formatStudentPdfOptionName, sortStudentsAlphabeticallyForPdf } from "./studentPdf";
import type { School, SchoolClassRecord, SchoolYear, Student } from "../types";
import { renderAcadPdfPreview } from "./pdf";

vi.mock("./pdf", async (importOriginal) => {
  const original = await importOriginal<typeof import("./pdf")>();
  return { ...original, renderAcadPdfPreview: vi.fn() };
});

describe("ordre des élèves dans les PDF", () => {
  it("utilise le même ordre nom, postnom, prénom que la pagination UI", () => {
    const students = [
      { id: "3", nom: "Zulu", postnom: "", prenom: "A" },
      { id: "2", nom: "Alpha", postnom: "B", prenom: "A" },
      { id: "1", nom: "Alpha", postnom: "A", prenom: "B" },
    ];
    expect(sortStudentsAlphabeticallyForPdf(students).map((student) => student.id)).toEqual(["1", "2", "3"]);
  });
});

describe("compteur de la liste PDF Élèves", () => {
  it("exporte les dates de naissance de la sélection sans colonne téléphone", async () => {
    const students = [{ id: "a", nom: "Alpha", postnom: "", prenom: "", className: "1ère Primaire", birthDate: "2012-09-25", phone: "0999000000" }, { id: "b", nom: "Beta", postnom: "", prenom: "", className: "1ère Primaire" }] as Student[];
    await exportStudentsPdf({ id: "school" } as School, { id: "year", name: "2027-2028" } as SchoolYear, students, ["Classe filtrée"]);
    const html = vi.mocked(renderAcadPdfPreview).mock.calls.at(-1)?.[0].sections.join("") ?? "";
    expect(html).toContain("Date de naissance");
    expect(html).toContain("25/09/2012");
    // Petit lot d'affichage n° 3 (23/12/2026) : date absente écrite « — » dans le tableau PDF, plus « Non renseignée ».
    expect(html).not.toContain("Non renseignée");
    expect(html).toContain(">—<");
    expect(html).not.toContain("Téléphone");
    expect(html).not.toContain("0999000000");
    expect(students[0].phone).toBe("0999000000");
  });
  it("affiche le nouveau nom d'option sans modifier la référence stockée sur l'élève", async () => {
    const student = { id: "a", nom: "Alpha", postnom: "", prenom: "", className: "1ère Humanité", option: "Sciences", birthDate: "2012-09-25" } as Student;
    const school: School = { id: "school", name: "École fictive", address: "", phone: "", email: "", activeSchoolYearId: "year", status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0, schoolOptionDisplayNames: { Sciences: "Technologies" } };
    await exportStudentsPdf(school, { id: "year", name: "2027-2028" } as SchoolYear, [student], []);
    const html = vi.mocked(renderAcadPdfPreview).mock.calls.at(-1)?.[0].sections.join("") ?? "";
    // Décision de Pacifique (22/12/2026) : une seule colonne « Classe » comme à l'écran, sans colonne « Option ».
    expect(html).toContain(">1ère Technologies<");
    expect(html).not.toContain(">1ère Humanité<");
    expect(html).not.toContain(">Option<");
    expect(student.option).toBe("Sciences");
  });
  it("affiche près de l'en-tête le nombre de lignes réellement exportées, y compris au-delà d'une page", async () => {
    const students = Array.from({ length: 58 }, (_, index) => ({
      id: `student-${index}`, nom: `Nom ${index}`, postnom: "", prenom: "", className: "1ère Primaire",
    })) as Student[];
    await exportStudentsPdf({ id: "school" } as School, { id: "year", name: "2027-2028" } as SchoolYear, students, ["Toutes les classes"]);
    const options = vi.mocked(renderAcadPdfPreview).mock.calls.at(-1)?.[0];
    expect(options?.studentCount).toBe(58);
    expect(options?.sections).toHaveLength(1);
    expect(options?.sections[0].match(/<tr>/g)).toHaveLength(60);
    expect(options?.sections.join("")).not.toContain("Nombre d'élèves");
  });
});

describe("identité opérationnelle dans les PDF élèves", () => {
  const classes: SchoolClassRecord[] = [
    { id: "cteb", schoolId: "school-a", schoolYearId: "year-a", name: "7ème CTEB", active: true },
    { id: "cteb-a", schoolId: "school-a", schoolYearId: "year-a", name: "7ème CTEB - A", parentClassId: "cteb", subClassLabel: "A", active: true },
    { id: "humanity", schoolId: "school-a", schoolYearId: "year-a", name: "1ère Humanité", section: "Secondaire", active: true },
    { id: "literary-a", schoolId: "school-a", schoolYearId: "year-a", name: "1ère Humanité - Littéraire - A", parentClassId: "humanity", classOptionKey: "humanity::litteraire", subClassLabel: "A", active: true },
  ];

  it("affiche CTEB A dans la colonne Classe", () => {
    const student = { schoolId: "school-a", schoolYearId: "year-a", classId: "cteb", subClassId: "cteb-a", className: "7ème CTEB" } as Student;
    expect(formatStudentPdfClassName(student, classes)).toBe("7ème CTEB A");
  });

  it("affiche Littéraire A une seule fois dans la colonne Option", () => {
    const student = { schoolId: "school-a", schoolYearId: "year-a", classId: "humanity", subClassId: "literary-a", classOptionKey: "humanity::litteraire", className: "1ère Humanité", option: "Littéraire" } as Student;
    expect(formatStudentPdfClassName(student, classes)).toBe("1ère Humanité");
    expect(formatStudentPdfOptionName(student, classes)).toBe("Littéraire A");
  });
  it("revient au parent et à l'option après désactivation d'une sous-classe sans référence fantôme", () => {
    const inactive = classes.map((item) => item.id === "literary-a" ? { ...item, active: false } : item);
    const student = { schoolId: "school-a", schoolYearId: "year-a", classId: "humanity", className: "1ère Humanité", option: "Littéraire" } as Student;
    expect(formatStudentPdfClassName(student, inactive)).toBe("1ère Humanité");
    expect(formatStudentPdfOptionName(student, inactive)).toBe("Littéraire");
  });
});

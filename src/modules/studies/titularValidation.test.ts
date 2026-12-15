import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../services/auth", () => ({ getCurrentFirebaseIdToken: async () => "jeton" }));
vi.mock("../../config/apiUrl", () => ({ resolveApiUrl: (path: string) => path }));

import { designateTitular, loadClassesStatus, loadTitularClasses, missingCoursesText } from "./gradeValidation";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const answer = (body: object, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const bodyOf = (mock: ReturnType<typeof vi.fn>) => JSON.parse(String(((mock.mock.calls[0] as unknown[])[1] as RequestInit).body));

describe("écrans « Validation des cotes » et « Publication des cotes » (accord du 15/12/2026)", () => {
  it("phrase des cours manquants", () => {
    expect(missingCoursesText(["Anglais"])).toBe("Il manque 1 cours : Anglais.");
    expect(missingCoursesText(["Anglais", "Chimie"])).toBe("Il manque 2 cours : Anglais et Chimie.");
    expect(missingCoursesText(["Anglais", "Chimie", "Physique"])).toBe("Il manque 3 cours : Anglais, Chimie et Physique.");
  });

  it("appels du serveur, et message clair en cas de refus", async () => {
    const classes = answer({ classes: [] });
    await loadTitularClasses({ schoolId: "s", schoolYearId: "y" }, classes as unknown as typeof fetch);
    expect(bodyOf(classes)).toEqual({ action: "grades-validation-classes", schoolId: "s", schoolYearId: "y" });
    const status = answer({ classes: [] });
    await loadClassesStatus({ schoolId: "s", schoolYearId: "y", slot: "period_1", classIds: ["c"] }, status as unknown as typeof fetch);
    expect(bodyOf(status)).toEqual({ action: "grades-classes-status", schoolId: "s", schoolYearId: "y", slot: "period_1", classIds: ["c"] });
    const refused = answer({ error: "Choisissez un enseignant actif qui a un cours dans cette classe." }, 409);
    await expect(designateTitular({ schoolId: "s", schoolYearId: "y", classId: "c", teacherId: "t" }, refused as unknown as typeof fetch)).rejects.toThrow("Choisissez un enseignant actif");
  });

  it("l'outil est dans le Menu de l'enseignant, dans la famille Pédagogie", () => {
    const teacher = read("../teacher/TeacherPortal.tsx");
    const tool = teacher.indexOf('{ key: "gradeValidation", title: "Validation des cotes"');
    expect(tool).toBeGreaterThan(teacher.indexOf('roleFamily("pedagogie"'));
    expect(tool).toBeLessThan(teacher.indexOf('roleFamily("communication"'));
  });

  it("la classe s'affiche en entier : liste commune, pas la liste du téléphone", () => {
    expect(read("./GradeValidationContent.tsx")).toContain('<ChoiceList label="Classe"');
    const list = read("../../components/ui/ChoiceList.tsx");
    expect(list).toContain("break-words");
    expect(list).not.toContain("truncate");
  });
});

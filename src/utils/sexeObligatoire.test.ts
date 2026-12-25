// 23/12/2026 (Pacifique, « Sexe obligatoire ») : écran des élèves, règle commune du personnel.
// 24/12/2026 (Pacifique) : plus aucun avertissement « sexe à vérifier » ; les fiches restent comme elles sont.
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyStudent, validateStudentForSave } from "./studentUtils";
import { personnelGenderProblem, SEX_REQUIRED_MESSAGE } from "../../api/_lib/personName.js";
import { PersonnelProfileReadOnly } from "../components/personnel/PersonnelProfileReadOnly";
import type { Student } from "../types";

const read = (path: string) => readFileSync(path, "utf8");
const valid = () => ({ ...emptyStudent("school-a", "year-a"), nom: "Kabuya", prenom: "Aline" });

describe("élèves : sexe obligatoire à l'écran", () => {
  it("sans sexe ou avec un sexe inconnu : enregistrement refusé avec un message clair", () => {
    expect(validateStudentForSave(valid(), "school-a", "year-a")).toBe("");
    for (const sexe of ["", undefined, "X"]) {
      expect(validateStudentForSave({ ...valid(), sexe: sexe as Student["sexe"] }, "school-a", "year-a")).toBe("Le sexe de l’élève est obligatoire : choisissez Masculin ou Féminin.");
    }
  });

  it("fiche déjà « Masculin » par défaut : affichée et enregistrée telle quelle, sans avertissement", () => {
    expect(validateStudentForSave({ ...valid(), sexToVerify: true }, "school-a", "year-a")).toBe("");
    const form = read("src/components/students/StudentForm.tsx");
    expect(form).toContain("value={form.sexe} required");
    expect(form).toContain("sexToVerify: undefined })");
  });

  it("le serveur refuse aussi (création et modification) et garde la marque seulement si l'écran la renvoie", () => {
    const server = read("api/_lib/manualStudentSave.js");
    expect(server).toContain('if (!["M", "F"].includes(result.sexe)) reject("Le sexe de l’élève est obligatoire');
    expect(server).toContain("if (input.sexToVerify === true) next.sexToVerify = true;");
  });
});

describe("24/12/2026 : plus aucun avertissement « sexe à vérifier »", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((item) => item.isDirectory() ? files(`${dir}/${item.name}`)
    : /\.tsx?$/.test(item.name) && !/\.test\./.test(item.name) ? [`${dir}/${item.name}`] : []);
  it("aucun écran, PDF ni export ne montre l'avertissement", () => {
    for (const path of files("src")) {
      const code = read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "");
      expect(code, path).not.toMatch(/sexe à vérifier|SexToVerifyNotice|SexToVerifyMark|pas de sexe et/i);
    }
  });
  it("l'ancienne alerte « élèves actifs sans sexe » ne revient pas", () => {
    expect(read("src/modules/students/StudentsModule.tsx")).not.toContain("missingSexNotice");
    expect(read("src/modules/coordination/CoordinationStudents.tsx")).not.toContain("missingSexNotice");
    expect(read("src/hooks/useStudentStatusCounts.ts")).not.toContain("sans sexe renseigné :");
  });
});

describe("personnel : sexe obligatoire (règle commune du serveur)", () => {
  it("Masculin ou Féminin obligatoire ; un ancien « Autre » déjà enregistré reste accepté s'il ne change pas", () => {
    expect(personnelGenderProblem("M")).toBe("");
    expect(personnelGenderProblem("F")).toBe("");
    expect(personnelGenderProblem("")).toBe(SEX_REQUIRED_MESSAGE);
    expect(personnelGenderProblem(undefined)).toBe(SEX_REQUIRED_MESSAGE);
    expect(personnelGenderProblem("Autre")).toBe(SEX_REQUIRED_MESSAGE);
    expect(personnelGenderProblem("Autre", "Autre")).toBe("");
  });

  it("création et modification contrôlées au serveur ; la marque disparaît à l'enregistrement", () => {
    const api = read("api/provision-school-account.js");
    expect(api.match(/personnelGenderProblem\(/g)?.length).toBeGreaterThanOrEqual(4);
    expect(api).toContain("sexToVerify: FieldValue.delete()");
    const admin = read("api/_lib/userAccountAdmin.js");
    expect(admin).toContain("personnel && gender !== null ? personnelGenderProblem(gender, previousGender)");
    expect(admin).toContain("sexToVerify: FieldValue.delete()");
  });

  it("ancienne fiche d'élève sans sexe : liste vide à choisir, jamais « Masculin » affiché sans être choisi", () => {
    expect(read("src/components/students/StudentForm.tsx")).toContain('{!form.sexe && <option value="" disabled>Choisissez le sexe</option>}');
  });

  it("fiche du personnel (écran) : sans fiche administrative, le sexe gardé sur le compte est affiché", () => {
    const account = { id: "u1", role: "teacher", name: "Kabeya Jean", email: "k@example.invalid", schoolId: "s", gender: "M", sexToVerify: true } as unknown as Parameters<typeof PersonnelProfileReadOnly>[0]["personnel"];
    expect(renderToStaticMarkup(createElement(PersonnelProfileReadOnly, { personnel: account }))).toContain("Masculin");
    expect(renderToStaticMarkup(createElement(PersonnelProfileReadOnly, { personnel: account, profile: { gender: "F" } as never }))).toContain("Féminin");
    expect(read("src/utils/personnelPdf.ts")).toContain("genderLabel(profile?.gender || personnel.gender)");
  });

  it("« Modifier l'utilisateur » : liste du sexe vide = pas une saisie ; choisir, même Masculin déjà enregistré, s'enregistre", () => {
    expect(readFileSync("src/components/account/UserAccountDrawer.tsx", "utf8")).toContain("sexPendingOf(detail) ? Boolean(parts.gender) : parts.gender !== (detail?.gender || DEFAULT_PERSON_GENDER)");
  });
});

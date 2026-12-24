// 23/12/2026 (Pacifique, « Sexe obligatoire ») : écran des élèves, marque « sexe à vérifier », message de
// l'Administrateur et du Secrétaire, règle commune du personnel.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyStudent, validateStudentForSave } from "./studentUtils";
import { personnelGenderProblem, SEX_REQUIRED_MESSAGE } from "../../api/_lib/personName.js";
import { SexToVerifyMark, SexToVerifyNotice, sexToVerifyMessage } from "../components/ui/SexToVerifyMark";
import { PersonnelProfileReadOnly } from "../components/personnel/PersonnelProfileReadOnly";
import { studentsWithSexToVerifyLocally } from "../services/studentSexToVerify";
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

  it("fiche « sexe à vérifier » : il faut choisir le sexe avant d'enregistrer ; le choix retire la marque", () => {
    expect(validateStudentForSave({ ...valid(), sexToVerify: true }, "school-a", "year-a")).toContain("Sexe à vérifier");
    const form = read("src/components/students/StudentForm.tsx");
    expect(form).toContain('value={form.sexToVerify ? "" : form.sexe}');
    expect(form).toContain("sexToVerify: undefined })");
  });

  it("le serveur refuse aussi (création et modification) et garde la marque seulement si l'écran la renvoie", () => {
    const server = read("api/_lib/manualStudentSave.js");
    expect(server).toContain('if (!["M", "F"].includes(result.sexe)) reject("Le sexe de l’élève est obligatoire');
    expect(server).toContain("if (input.sexToVerify === true) next.sexToVerify = true;");
  });
});

describe("marque et message « sexe à vérifier »", () => {
  it("marque visible dans la fiche de l'élève et dans la fiche du personnel", () => {
    expect(renderToStaticMarkup(createElement(SexToVerifyMark, { who: "student" }))).toContain("Sexe à vérifier");
    expect(read("src/components/students/StudentDetailPage.tsx")).toContain('{student.sexToVerify && <SexToVerifyMark who="student" />}');
    expect(read("src/modules/menu/PersonnelDrawerContent.tsx")).toContain('{hasSexToVerify(selected, profile) && <SexToVerifyMark who="personnel" />}');
  });

  it("message demandé, au singulier et au pluriel, élèves et personnel", () => {
    expect(sexToVerifyMessage("student", 3)).toBe("3 élèves n'avaient pas de sexe et ont été mis «\u00a0Masculin\u00a0» par défaut\u00a0: vérifiez et corrigez.");
    expect(sexToVerifyMessage("personnel", 1)).toBe("1 membre du personnel n'avait pas de sexe et a été mis «\u00a0Masculin\u00a0» par défaut\u00a0: vérifiez et corrigez.");
  });

  it("le message montre la liste et disparaît quand il n'y a plus de fiche à vérifier", () => {
    const html = renderToStaticMarkup(createElement(SexToVerifyNotice, { kind: "student", items: [{ id: "a", label: "Kabuya Aline" }, { id: "b", label: "Mbala Joseph" }] }));
    expect(html).toContain("2 élèves");
    expect(html).toContain("Kabuya Aline");
    expect(html).toContain("Mbala Joseph");
    expect(renderToStaticMarkup(createElement(SexToVerifyNotice, { kind: "student", items: [] }))).toBe("");
  });

  it("élèves à vérifier : école et année seulement, élèves actifs seulement", () => {
    const s = (id: string, extra: Partial<Student>) => ({ ...valid(), id, nom: id, ...extra }) as Student;
    const list = studentsWithSexToVerifyLocally([
      s("b", { sexToVerify: true }), s("a", { sexToVerify: true }), s("c", {}), s("d", { sexToVerify: true, schoolId: "autre" }),
      s("e", { sexToVerify: true, schoolYearId: "autre" }), s("f", { sexToVerify: true, status: "ARCHIVED" as Student["status"] }),
    ], "school-a", "year-a");
    expect(list.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("Administrateur et Secrétaire seulement ; l'ancienne alerte « élèves actifs sans sexe » a disparu", () => {
    const module = read("src/modules/students/StudentsModule.tsx");
    expect(module).toContain('const showSexToVerify = ["school_admin", "secretary"].includes(user.role) && year.status === "active";');
    expect(module).toContain('<SexToVerifyNotice kind="student"');
    expect(module).not.toContain("missingSexNotice");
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
    expect(read("src/components/students/StudentForm.tsx")).toContain('{(form.sexToVerify || !form.sexe) && <option value="" disabled>Sexe à vérifier : choisissez</option>}');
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

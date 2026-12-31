import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ParentProfile, School, SchoolClassRecord, Student } from "../types";
import { CLASSES } from "../types";
import { disciplineClassName } from "./discipline";
import { buildParentsDirectoryClassChoices, filterParentsDirectory, type ParentsDirectoryEntry } from "./parentsDirectory";
import { classGroupKey, savedClassLabel, studentClassLabel } from "./studentClassLabel";
import { getClassSection } from "./studentClasses";

// Pacifique, 30/12/2026 : le nouveau nom de classe (« 1ère Sciences A ») sert SEULEMENT à l'affichage.
const fichiers = (dossier: string) => !existsSync(dossier) ? [] : readdirSync(dossier, { recursive: true, encoding: "utf8" })
  .map((file) => join(dossier, file).replace(/\\/g, "/"))
  .filter((file) => /\.(?:tsx?|jsx?|mjs|cjs)$/.test(file) && !/\.test\.|\.d\.ts$|node_modules|__fixtures__/.test(file));
const NOM = /studentClassLabel|savedClassLabel|sortByStudentClass/;
const sansCommentaire = (code: string) => code.split("\n").filter((line) => !/^\s*(?:\/\/|\/?\*)/.test(line)).join("\n");
const utilise = (file: string) => { const code = file === "src/utils/studentClassLabel.ts" ? "" : readFileSync(file, "utf8"); return NOM.test(code) && NOM.test(sansCommentaire(code)); };

describe("le nom de classe affiché n'est jamais enregistré", () => {
  it("serveur, services, import, passage d'année, horaires et présences ne l'utilisent pas", () => {
    const serveur = ["api", "functions", "server", "scripts", "src/services"].flatMap(fichiers);
    expect(serveur.length).toBeGreaterThan(100);
    expect(serveur.filter(utilise)).toEqual([]);
    const calculs = fichiers("src").filter((file) => /studentExcel|yearPassage|YearPassage|studentYearTransition|[tT]imetable|[sS]chedule|[aA]ttendance|[pP]resence/.test(file));
    expect(calculs.length).toBeGreaterThan(25);
    expect(calculs.filter(utilise)).toEqual([]);
  }, 60_000);

  it("aucun fichier qui l'utilise n'écrit lui-même dans la base", () => {
    const ecrans = fichiers("src").filter(utilise);
    expect(ecrans.length).toBeGreaterThan(15);
    expect(ecrans.filter((file) => /\b(?:setDoc|addDoc|updateDoc|writeBatch|runTransaction)\b/.test(readFileSync(file, "utf8")))).toEqual([]);
    // Import d'élèves : une seule fois, dans l'aperçu à l'écran.
    const apercu = readFileSync("src/components/students/ImportStudentsDrawer.tsx", "utf8");
    expect(apercu.match(/studentClassLabel\(/g)).toHaveLength(1);
    expect(apercu).toMatch(/<span className=[^\n]*studentClassLabel\(student, school\)/);
  }, 60_000);

  it("sanction neuve : la classe enregistrée reste « 3ème Humanité Sciences »", () => {
    expect(disciplineClassName({ className: "3ème Humanité", option: "Sciences" })).toBe("3ème Humanité Sciences");
    expect(readFileSync("src/modules/discipline/DisciplinePortal.tsx", "utf8")).toContain("className: disciplineClassName(student),");
    expect(savedClassLabel("3ème Humanité Sciences")).toBe("3ème Sciences");
  });
});

const app = readFileSync("src/App.tsx", "utf8");
const OPTIONS = [...app.slice(app.indexOf("const defaultSchoolOptions = ["), app.indexOf("];", app.indexOf("const defaultSchoolOptions = ["))).matchAll(/"([^"]+)"/g)].map(([, option]) => option);

describe("deux classes différentes n'ont jamais le même nom", () => {
  it("toutes les classes, les options officielles et les lettres A à D", () => {
    expect(OPTIONS).toHaveLength(8);
    const noms = new Map<string, string>();
    for (const className of CLASSES) for (const option of getClassSection(className) === "Secondaire" ? ["", ...OPTIONS] : [""]) for (const lettre of ["", "A", "B", "C", "D"]) {
      const parentClassId = `p-${className}`, id = `${parentClassId}-${option}-${lettre}`, base = { schoolId: "s", schoolYearId: "y" };
      const records = [{ ...base, id: parentClassId, name: className, active: true }, ...(lettre ? [{ ...base, id, name: id, parentClassId, subClassLabel: lettre, active: true }] : [])] as SchoolClassRecord[];
      const nom = studentClassLabel({ ...base, className, option, classId: parentClassId, ...(lettre ? { subClassId: id } : {}) }, {}, records);
      if (lettre) expect(nom.endsWith(` ${lettre}`), nom).toBe(true);
      expect(noms.get(nom.toLocaleLowerCase("fr")), nom).toBeUndefined();
      noms.set(nom.toLocaleLowerCase("fr"), id);
    }
    expect(noms.size).toBe((CLASSES.length - 4 + 4 * 9) * 5);
  });

  it("regrouper et filtrer se fait par classe et option, même si deux options portaient le même nom", () => {
    const school = { schoolOptionDisplayNames: { Littéraire: "Sciences" } } as unknown as School;
    const a = { className: "1ère Humanité", option: "Sciences" } as Student, b = { className: "1ère Humanité", option: "Littéraire" } as Student;
    expect(studentClassLabel(a, school)).toBe(studentClassLabel(b, school));
    expect(classGroupKey(a)).not.toBe(classGroupKey(b));
    expect(classGroupKey({ className: "7ème CTEB", option: "Sciences" })).toBe("7ème CTEB");
    const entree = (id: string, student: Student) => ({ parent: { id } as ParentProfile, searchableText: "", children: [{ ...student, classChoice: classGroupKey(student), classChoiceLabel: studentClassLabel(student, school) }] }) as unknown as ParentsDirectoryEntry;
    const entrees = [entree("p1", a), entree("p2", b)];
    const choix = buildParentsDirectoryClassChoices(entrees);
    expect(choix).toHaveLength(2);
    expect(filterParentsDirectory(entrees, "", classGroupKey(a)).map((item) => item.parent.id)).toEqual(["p1"]);
    const bilan = readFileSync("src/utils/studentPdf.ts", "utf8");
    expect(bilan).toContain("detailRows.map((row) => classGroupKey(row.student))");
    expect(bilan).toContain("classGroupKey(row.student) === classKey");
  });
});

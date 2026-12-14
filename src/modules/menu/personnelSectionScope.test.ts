import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AppUser, School } from "../../types";
import { personnelInSectionScope } from "./personnelSectionScope";

// 14/12/2026 (oui de Pacifique) : Menu > Personnels enseignants filtré par les sections des Directeurs et du Préfet.
const school = { schoolType: "Mixte" } as Pick<School, "educationLevels" | "schoolType">;
const account = (role: AppUser["role"], sectionIds: string[]) => ({ role, sectionIds } as Pick<AppUser, "role" | "section" | "sectionIds">);
const teacher = (sectionIds: string[], section?: string) => ({ sectionIds, section } as Pick<AppUser, "section" | "sectionIds">);
const visibleFor = (user: ReturnType<typeof account>, teachers: Array<ReturnType<typeof teacher>>) => teachers.filter((item) => personnelInSectionScope(user, school, item)).length;

const primaire = teacher(["Primaire"]), secondaire = teacher(["Secondaire"]), maternelle = teacher([], "Maternelle"), deux = teacher(["Primaire", "Secondaire"]), sansSection = teacher([]);
const all = [primaire, secondaire, maternelle, deux, sansSection];

describe("Personnels enseignants — sections des Directeurs et du Préfet", () => {
  it("Directeur à 1 section : seulement les enseignants de sa section", () => {
    const director = account("study_director", ["Primaire"]);
    expect(personnelInSectionScope(director, school, primaire)).toBe(true);
    expect(personnelInSectionScope(director, school, deux)).toBe(true);
    expect(personnelInSectionScope(director, school, secondaire)).toBe(false);
    expect(personnelInSectionScope(director, school, maternelle)).toBe(false);
    expect(personnelInSectionScope(director, school, sansSection)).toBe(false);
  });

  it("Directrice à 2 sections : les enseignants de ses 2 sections (ancien champ « section » compris)", () => {
    const director = account("study_director", ["Maternelle", "Primaire"]);
    expect(visibleFor(director, all)).toBe(3);
    expect(personnelInSectionScope(director, school, maternelle)).toBe(true);
    expect(personnelInSectionScope(director, school, secondaire)).toBe(false);
  });

  it("Préfet qui couvre toutes les sections : toute l'école, même sans section", () => {
    expect(visibleFor(account("study_director", ["Maternelle", "Primaire", "CTEB", "Secondaire"]), all)).toBe(all.length);
  });

  it("compte de Direction sans section : personne", () => {
    expect(visibleFor(account("study_director", []), all)).toBe(0);
  });

  it("Administrateur de l'école : inchangé, tout le personnel", () => {
    expect(visibleFor(account("school_admin", []), all)).toBe(all.length);
  });

  it("le filtre est bien branché sur la liste de Personnels enseignants", () => {
    const source = readFileSync("src/modules/menu/PersonnelDrawerContent.tsx", "utf8");
    expect(source).toContain(".filter((item) => personnelInSectionScope(user, school, item))");
  });
});

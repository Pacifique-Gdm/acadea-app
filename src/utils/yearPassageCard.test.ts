import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AppUser, School, SchoolYear, Student } from "../types";
import { YearPassageCard } from "../components/students/YearPassageCard";
import { yearPassageCard, yearWithPassageProgress } from "./yearPassageCard";

const annee = (debut: number, status: SchoolYear["status"], extra: Partial<SchoolYear> = {}): SchoolYear => ({
  id: `y${debut}`, schoolId: "e1", name: `${debut}-${debut + 1}`, startsAt: `${debut}-09-01`, endsAt: `${debut + 1}-07-31`, status, ...extra,
});
function situation({ debut = 2027, role = "school_admin", neuve = {}, vieille = {}, ecole = {}, compte = {}, students = [] }: {
  debut?: number; role?: string; neuve?: Partial<SchoolYear>; vieille?: Partial<SchoolYear>; ecole?: Partial<School>; compte?: Partial<AppUser>; students?: Student[];
} = {}) {
  const year = annee(debut, "active", neuve);
  return yearPassageCard({
    user: { id: "u", schoolId: "e1", role: role as AppUser["role"], status: "active", ...compte } as AppUser,
    school: { id: "e1", status: "active", activeSchoolYearId: `y${debut}`, ...ecole } as School,
    year, schoolYears: [year, annee(debut - 1, "archived", vieille)], students,
  });
}

describe("carte « Passage d'année » : seulement à partir de 2027-2028 (décision de Pacifique)", () => {
  it.each([2027, 2028, 2035])("année %i : la carte s'affiche, pour l'Administrateur et le Secrétaire", (debut) => {
    for (const role of ["school_admin", "secretary"]) expect(situation({ debut, role })).toMatchObject({ state: "todo", yearName: `${debut}-${debut + 1}` });
  });
  it.each([2024, 2025, 2026])("année %i : jamais de carte, même commencée ou confirmée", (debut) => {
    for (const role of ["school_admin", "secretary"]) for (const neuve of [{}, { yearPassageStartedAt: "2026-12-14" }, { annualImportStatus: "IN_PROGRESS" as const }]) {
      expect(situation({ debut, role, neuve })).toBeNull();
    }
  });
  it("le nom décide, pas la date ; un nom illisible ne montre rien", () => {
    expect(situation({ debut: 2027, neuve: { name: "2026-2027" } })).toBeNull();
    expect(situation({ debut: 2027, neuve: { name: "Année", startsAt: "" } })).toBeNull();
  });
});

describe("carte « Passage d'année » : qui la voit, et quand", () => {
  it.each(["cashier", "teacher", "parent", "study_director", "discipline_director", "pedagogical_advisor", "orientation_advisor", "coordination_admin", "sub_coordination_admin", "super_admin"])("%s ne la voit jamais", (role) => {
    expect(situation({ role })).toBeNull();
  });
  it("jamais pour une autre école ni un compte inactif", () => {
    expect(situation({ compte: { schoolId: "e2" } })).toBeNull();
    expect(situation({ compte: { status: "inactive" } })).toBeNull();
    expect(situation({ compte: { active: false } })).toBeNull();
    expect(situation({ vieille: { schoolId: "e2" } })).toBeNull();
  });
  it("mêmes conditions que le serveur : ancienne année archivée et avant, nouvelle année active de l'école", () => {
    expect(situation({ vieille: { status: "active" } })).toBeNull();
    expect(situation({ vieille: { status: "draft" } })).toBeNull();
    expect(situation({ vieille: { name: "2028-2029", startsAt: "2028-09-01", endsAt: "2029-07-31" } })).toBeNull();
    expect(situation({ vieille: { name: "2026-2027 (ne pas utiliser)" } })).toBeNull();
    expect(situation({ neuve: { status: "archived" } })).toBeNull();
    expect(situation({ ecole: { activeSchoolYearId: "autre" } })).toBeNull();
    expect(situation({ ecole: { status: "suspended" } })).toBeNull();
  });
  it("jaune une fois commencé, disparue une fois terminé", () => {
    expect(situation({ neuve: { yearPassageStartedAt: "2027-09-02T08:00:00.000Z" } })?.state).toBe("started");
    expect(situation({ neuve: { yearPassageStartedAt: "2027-09-02T08:00:00.000Z", studentsImportedFromArchivedYear: true } })).toBeNull();
  });
  it("coupé après la confirmation : des élèves de l'ancienne année sont déjà là", () => {
    const eleve = (schoolYearId: string, importedFromSchoolYearId?: string) => ({ id: "x", schoolId: "e1", schoolYearId, importedFromSchoolYearId }) as Student;
    expect(situation({ students: [eleve("y2027", "y2026")] })?.state).toBe("confirmed");
    expect(situation({ students: [eleve("y2027"), eleve("y2026", "y2025")] })?.state).toBe("todo");
  });
});

describe("carte « Passage d'année » : textes", () => {
  const html = (carte: ReturnType<typeof situation>) => renderToStaticMarkup(createElement(YearPassageCard, { card: carte!, onOpen: () => undefined })).replaceAll("&#x27;", "'").replaceAll(" ", " ");
  it("dit qui a ouvert l'année", () => {
    expect(situation()?.openedBy).toBe("l'Administrateur de l'école");
    expect(situation({ ecole: { activeCoordinationId: "co1" } })?.openedBy).toBe("l'Administrateur de l'école");
    expect(situation({ neuve: { createdBy: "coord", openedByCoordinationName: "Les Baobabs" } })?.openedBy).toBe("la Coordination Les Baobabs");
    expect(situation({ neuve: { openedByCoordinationName: "Coordination des Écoles" } })?.openedBy).toBe("la Coordination des Écoles");
    expect(situation({ neuve: { createdBy: "coord" }, ecole: { activeCoordinationId: "co1" } })?.openedBy).toBe("votre Coordination");
  });
  it("bleue à faire, jaune commencée", () => {
    const bleue = html(situation()), jaune = html(situation({ neuve: { yearPassageStartedAt: "x" } }));
    expect(bleue).toContain("Nouvelle année 2027-2028 ouverte : faites le passage d'année de vos élèves");
    expect(bleue).toContain("Année 2027-2028 ouverte par l'Administrateur de l'école.");
    expect(bleue).toContain("Faire le passage d'année");
    expect(bleue).toContain("bg-blue-50");
    expect(jaune).toContain("Passage d'année commencé, pas encore confirmé");
    expect(jaune).toContain("Continuer");
    expect(jaune).toContain("bg-amber-50");
  });
});

describe("la carte suit l'outil sans rien relire", () => {
  const year = annee(2027, "active");
  it("commencé, confirmé, terminé ; même objet quand rien ne change", () => {
    expect(yearWithPassageProgress(year, {})).toBe(year);
    const started = yearWithPassageProgress(year, { startedBy: { at: "2027-09-02" } });
    expect(started.yearPassageStartedAt).toBe("2027-09-02");
    expect(yearWithPassageProgress(started, { startedBy: { at: "2027-09-03" } })).toBe(started);
    const confirmed = yearWithPassageProgress(started, { decisionsLocked: true });
    expect(confirmed.annualImportStatus).toBe("IN_PROGRESS");
    expect(yearWithPassageProgress(confirmed, { decisionsLocked: true })).toBe(confirmed);
    const done = yearWithPassageProgress(confirmed, { complete: true, sourceYearId: "y2026" });
    expect(done).toMatchObject({ studentsImportedFromArchivedYear: true, studentsImportedFromYearId: "y2026" });
    expect(yearWithPassageProgress(done, { complete: true })).toBe(done);
  });
  it("l'outil met à jour l'écran seulement, sans écrire dans la base", () => {
    const outil = readFileSync("src/components/students/ArchivedStudentsImportDrawer.tsx", "utf8");
    expect(outil).toMatch(/item\.id === next\.id \? next : item\) \}, \{ persist: false \}\)/);
  });
  it("calcul sans lecture ; seule lecture : « l'ancienne année a-t-elle un élève ? » ; la carte passe avant « Élèves à placer »", () => {
    // 15/12/2026 (demande de Pacifique) : pas de carte pour une ancienne année sans aucun élève.
    expect(readFileSync("src/utils/yearPassageCard.ts", "utf8")).not.toMatch(/firebase|services\//);
    const carte = readFileSync("src/components/students/YearPassageCard.tsx", "utf8");
    expect(carte).not.toMatch(/firebase/);
    expect(carte.match(/services\/\w+/g)).toEqual(["services/yearPassageSource"]);
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app.match(/<YearPassageCardEntry/g)).toHaveLength(2);
    expect(app).toMatch(/<YearPassageCardEntry[^\n]*\/>\}?\s*\{studentsToPlace\.enabled/);
  });
});

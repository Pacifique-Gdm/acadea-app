import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { AppUser, School, SchoolYear, Student } from "../types";

// Petit lot d'affichage n° 3 (23/12/2026). Vrais tableaux (pdfTable) : seul l'affichage du PDF est remplacé.
const renderAcadPdfPreview = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("./pdf", async (importOriginal) => ({ ...(await importOriginal<typeof import("./pdf")>()), renderAcadPdfPreview }));

import { exportAgeHomogeneityPdf, pdfStudentBirthDate } from "./studentPdf";
import { printPersonnelListPdf } from "./personnelPdf";
import { printParentsDirectoryPdf } from "./parentsDirectoryPdf";

const lastHtml = () => JSON.stringify(renderAcadPdfPreview.mock.calls.at(-1)?.[0].sections ?? []);
const school = { id: "s", name: "École A", email: "ecole@exemple.test", address: "", phone: "" } as School;
const year = { id: "y", name: "2026-2027" } as SchoolYear;

describe("dates de naissance des tableaux PDF", () => {
  it("toujours jj/mm/aaaa, et « — » si la date manque ou ne se lit pas", () => {
    expect(pdfStudentBirthDate("2012-09-25")).toBe("25/09/2012");
    expect(pdfStudentBirthDate("2012-09-25T00:00:00.000Z")).toBe("25/09/2012");
    expect(pdfStudentBirthDate("25/09/2012")).toBe("25/09/2012");
    expect(pdfStudentBirthDate("")).toBe("—");
    expect(pdfStudentBirthDate(undefined)).toBe("—");
    expect(pdfStudentBirthDate("2012-02-30")).toBe("—");
  });

  it("tableau d'homogénéité d'âge : plus de « 2012-09-25 »", async () => {
    const students = [
      { id: "a", nom: "Alpha", postnom: "", prenom: "Ana", sexe: "F", className: "1ère Primaire", birthDate: "2012-09-25", matricule: "M1" },
      { id: "b", nom: "Beta", postnom: "", prenom: "Ben", sexe: "M", className: "1ère Primaire", matricule: "M2" },
    ] as Student[];
    await exportAgeHomogeneityPdf(school, year, students, {});
    const html = lastHtml();
    expect(html).toContain("25/09/2012");
    expect(html).not.toContain("2012-09-25");
    expect(html).not.toContain("Non renseign");
  });
});

describe("« — » au lieu de « Non renseigné » dans les tableaux PDF", () => {
  it("liste du personnel : téléphone, matricule et n° terminal vides", async () => {
    const person = { id: "t-1", name: "Kabeya Ilunga Alice", email: "alice@exemple.test", phone: "", role: "teacher", schoolId: "s", sectionIds: [] } as unknown as AppUser;
    await printPersonnelListPdf(school, [person], "active", new Date("2026-12-23T10:00:00Z"));
    const html = lastHtml();
    expect(html).not.toContain("Non renseign");
    // Matricule et n° terminal vides : le même « — » que les autres colonnes (plus de « - » court).
    expect(html).not.toContain(">-<");
    expect(html).toContain(">—<");
  });

  it("liste des parents : nom, téléphone, enfants et classes vides", async () => {
    const entry = { parent: { id: "p1", fullName: " ", phone: "", email: "" }, children: [] };
    await printParentsDirectoryPdf({ school, year, entries: [entry] as never, classFilterLabel: "", printedAt: new Date("2026-12-23T10:00:00Z") });
    const html = lastHtml();
    expect(html).not.toContain("Non renseign");
    expect(html.match(/>—</g)?.length ?? 0).toBeGreaterThanOrEqual(4);
  });
});

describe("mots entiers à 320 px", () => {
  it("« Administrateurs » : cartes plus serrées et titre à 10 px sous 360 px", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/@media \(max-width: 359px\) \{\s*\.sphere-block--icones \.sphere-grid \{ gap: 4px; \}[\s\S]*?\.sphere-block--icones \.sphere-label \{ font-size: 10px;/);
  });
  it("« Rechercher » chez les Élèves : loupe et texte plus petits sous 400 px", () => {
    const css = readFileSync("src/modules/students/elevesTelephone.css", "utf8");
    expect(css).toMatch(/@media screen and \(max-width: 399\.98px\) \{\s*div\[data-page-line="eleves"\]\[data-eleves-trois\] > label \{ gap: 0\.1875rem; padding: 0 0\.25rem; \}[\s\S]*?> label > input \{ font-size: 0\.75rem; \}/);
  });
});

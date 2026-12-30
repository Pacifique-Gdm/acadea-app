// 24/12/2026 (Pacifique) : une carte déjà titrée par la classe ne répète plus « Classe » ni « Option » ; « Sexe » est à
// côté du nom, écrit comme dans l'onglet Élèves ; « Sous-classe » seulement si la carte mélange des sous-classes.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AttendanceConnection } from "../../../api/_lib/attendanceConnection.js";
import type { AttendanceRecord, School, SchoolClassRecord, SchoolYear, Student } from "../../types";
import { weeklyAttendancePdfSections } from "../../utils/attendancePdf";
import { mixedSubclassLabels } from "../../utils/classCardColumns";
import { DisciplineAttendanceDrawer } from "./DisciplineAttendanceDrawer";

const scope = { schoolId: "s", schoolYearId: "y" };
const pupil = (id: string, extra: Partial<Student>) => ({ ...scope, id, nom: `Nom${id}`, postnom: "Fictif", prenom: "", matricule: id, className: "1ère Humanité", section: "Secondaire", status: "ACTIVE", sexe: "F", birthDate: "2010-01-01", address: "", phone: "", ...extra }) as Student;
const ecran = (students: Student[], classRecords: SchoolClassRecord[] = [], attendance: AttendanceRecord[] = [], initialConnection?: AttendanceConnection) => renderToStaticMarkup(createElement(DisciplineAttendanceDrawer, {
  students, classRecords, attendance, initialConnection, school: { id: "s", name: "Test", educationLevels: ["Primaire", "Secondaire"] } as unknown as School,
  year: { id: "y", schoolId: "s", name: "Test" } as SchoolYear, onSaveManualAttendance: async () => ({ created: 0, existing: 0, failed: 0 }),
}));
const titres = (html: string) => [...html.matchAll(/<th\b[^>]*>(?:<span class="cell-inner">)?([^<]*)/g)].map((match) => match[1]);
// 30/12/2026 (accord de la session mère) : les trois lignes de totaux, reconnues par leur repère, sont lues à part.
const estTotal = (row: string) => row.includes("data-presence-total=") || row.includes('class="presence-pdf-total"');
const rangees = (html: string) => html.split("<tbody")[1].split("<tr").slice(1);
const totaux = (html: string) => rangees(html).filter(estTotal).map((row) => [...row.matchAll(/<(?:td|th)\b[^>]*>(.*?)<\/(?:td|th)>/g)].map((match) => match[1].replace(/<[^>]*>/g, "")).filter(Boolean));
const lignes = (html: string) => rangees(html).filter((row) => !estTotal(row)).map((row) => [...row.matchAll(/<td\b[^>]*>(?:<span class="cell-inner">)?([^<]*)/g)].map((match) => match[1]));

describe("écran Présence", () => {
  it("« Sexe » juste après le nom ; plus de colonnes « Classe » ni « Option » ; le titre garde la classe et l'option", () => {
    const html = ecran([pupil("1", { option: "Mécanique", sexe: "M" }), pupil("2", { option: "Mécanique" })]);
    expect(titres(html).slice(0, 4)).toEqual(["N°", "Nom et post-nom", "Sexe", "Lundi"]);
    expect(titres(html)).not.toContain("Classe");
    expect(titres(html)).not.toContain("Option");
    expect(html).toContain(">1ère Mécanique</h2>");
    expect(lignes(html).map((cells) => cells[2])).toEqual(["Masculin", "Féminin"]);
  });

  it("« Sous-classe » seulement dans la carte qui mélange des sous-classes", () => {
    const primaire = { className: "1ère Primaire", section: "Primaire", classId: "p" } as Partial<Student>;
    const records = [
      { ...scope, id: "p", name: "1ère Primaire", section: "Primaire", active: true },
      { ...scope, id: "a", name: "1ère Primaire", section: "Primaire", parentClassId: "p", subClassLabel: "A", active: false },
      { ...scope, id: "b", name: "1ère Primaire", section: "Primaire", parentClassId: "p", subClassLabel: "B", active: false },
    ] as SchoolClassRecord[];
    const melange = ecran([pupil("1", { ...primaire, subClassId: "a" }), pupil("2", { ...primaire, subClassId: "b" })], records);
    const carte = melange.split("data-attendance-class").find((part) => part.includes("Nom1"))!;
    expect(titres(carte).slice(0, 4)).toEqual(["N°", "Nom et post-nom", "Sexe", "Sous-classe"]);
    expect(lignes(carte).map((cells) => cells[3])).toEqual(["A", "B"]);
    const separe = ecran([pupil("1", { ...primaire, subClassId: "a" }), pupil("2", { ...primaire, subClassId: "b" })], records.map((item) => ({ ...item, active: true })));
    expect(separe).toContain("1ère Primaire A");
    expect(titres(separe)).not.toContain("Sous-classe");
  });
});

describe("PDF « Fiche hebdomadaire de présence »", () => {
  const pdf = (subclasses?: Map<string, string>) => weeklyAttendancePdfSections({
    groups: [{ className: "1ère Mécanique", option: "—", students: [pupil("1", { sexe: "M" }), pupil("2", {})], subclasses }],
    days: [{ key: "2026-12-21", label: "Lundi 21/12" }], studentName: (student) => student.nom, records: new Map(), passages: new Map(),
  })[0];
  it("mêmes colonnes que l'écran", () => {
    expect(titres(pdf())).toEqual(["N°", "Nom et post-nom", "Sexe", "Lundi 21/12"]);
    expect(lignes(pdf()).map((cells) => cells[2])).toEqual(["Masculin", "Féminin"]);
    expect(titres(pdf(new Map([["1", "A"], ["2", "B"]])))).toEqual(["N°", "Nom et post-nom", "Sexe", "Sous-classe", "Lundi 21/12"]);
  });
});

describe("Trois lignes de totaux (« Absence justifiée », 30/12/2026)", () => {
  const eleves = ["1", "2", "3", "4"].map((id) => pupil(id, {}));
  const statuts = { 1: "present", 2: "late", 3: "absent", 4: "excused" } as Record<string, string>;
  const attendus = (jour: number, jours: number) => [["Présences", 2], ["Absences", 1], ["Absences justifiées", 1]].map(([label, nombre]) => [label, ...Array.from({ length: jours }, (_, index) => (index === jour ? String(nombre) : "—"))]);
  it("à l'écran : libellés et nombres exacts, « — » pour un jour sans fiche", () => {
    // Le lundi de la semaine affichée ; samedi compris : six jours. École connectée au terminal : ses absences sont comptées.
    const lundi = new Date(); lundi.setDate(lundi.getDate() - ((lundi.getDay() + 6) % 7));
    const jour = `${lundi.getFullYear()}-${String(lundi.getMonth() + 1).padStart(2, "0")}-${String(lundi.getDate()).padStart(2, "0")}`;
    const html = ecran(eleves, [], eleves.map(({ id }) => ({ ...scope, id: `f${id}`, studentId: id, attendanceDate: jour, status: statuts[id], source: "manual" }) as unknown as AttendanceRecord), { connected: true, since: "2020-01-01" });
    expect(totaux(html)).toEqual(attendus(0, 6));
    expect([...html.split("data-presence-totaux")[1].split("</dl>")[0].matchAll(/<dd[^>]*>(\d+)</g)].map((match) => match[1])).toEqual(["2", "1", "1"]);
  });
  it("dans le PDF : mêmes libellés, mêmes nombres", () => {
    const html = weeklyAttendancePdfSections({ groups: [{ className: "1ère Humanité", option: "—", students: eleves }], days: [{ key: "2026-12-21", label: "Lundi 21/12" }, { key: "2026-12-22", label: "Mardi 22/12" }], studentName: (student) => student.nom,
      records: new Map(eleves.map(({ id }) => [`${id}__2026-12-21`, { status: statuts[id], source: "manual" } as AttendanceRecord])), passages: new Map() })[0];
    expect(totaux(html)).toEqual(attendus(0, 2));
    expect(lignes(html)).toHaveLength(4);
  });
});

describe("mixedSubclassLabels", () => {
  const records = [{ ...scope, id: "a", subClassLabel: "A" }, { ...scope, id: "x", schoolId: "autre", subClassLabel: "X" }] as SchoolClassRecord[];
  it("rien si la carte n'a qu'une sous-classe ou aucune ; « — » pour un élève sans sous-classe ; jamais une autre école", () => {
    expect(mixedSubclassLabels([], records)).toBeUndefined();
    expect(mixedSubclassLabels([pupil("1", {}), pupil("2", {})], records)).toBeUndefined();
    expect(mixedSubclassLabels([pupil("1", { subClassId: "a" })], records)).toBeUndefined();
    expect([...mixedSubclassLabels([pupil("1", { subClassId: "a" }), pupil("2", {})], records)!.values()]).toEqual(["A", "—"]);
    expect(mixedSubclassLabels([pupil("1", { subClassId: "x" }), pupil("2", {})], records)).toBeUndefined();
  });
});

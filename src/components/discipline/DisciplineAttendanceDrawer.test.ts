import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DisciplineAttendanceDrawer } from "./DisciplineAttendanceDrawer";
import { NOT_CONNECTED_MESSAGE, type AttendanceConnection } from "../../../api/_lib/attendanceConnection.js";
import type { AttendanceRecord, AttendanceSettings, School, SchoolYear, SchoolClassRecord, Student } from "../../types";

describe("présences par classe opérationnelle", () => {
  it("sépare les subdivisions, conserve la classe vide et exclut l'autre établissement", () => {
    const base = { schoolId: "s", schoolYearId: "y", section: "Primaire" as const, active: true };
    const classRecords = [
      { ...base, id: "parent", name: "1ère Primaire" },
      { ...base, id: "a", name: "1ère Primaire", parentClassId: "parent", subClassLabel: "A" },
      { ...base, id: "b", name: "1ère Primaire", parentClassId: "parent", subClassLabel: "B" },
      { ...base, id: "empty", name: "2ème Primaire" },
      { ...base, id: "foreign", schoolId: "other", name: "Étranger" },
    ] as SchoolClassRecord[];
    const students: Student[] = ["a", "b"].map((id) => ({ ...base, id: `p-${id}`, nom: `Élève ${id}`, postnom:"Test", prenom:"", matricule:id, className: "1ère Primaire", classId:"parent", subClassId:id, status:"ACTIVE", sexe:"F",birthDate:"2016-01-01",address:"",phone:"" }));
    const html = renderToStaticMarkup(createElement(DisciplineAttendanceDrawer, {
      students, classRecords, attendance: [], allowedSections: ["Primaire"],
      school: { id:"s", name:"Test", schoolType:"Primaire uniquement" } as School,
      year: { id:"y", schoolId:"s", name:"Test" } as SchoolYear,
      onSaveManualAttendance: async () => ({created:0,existing:0,failed:0}),
    }));
    expect(html).toContain("1ère Primaire A"); expect(html).toContain("1ère Primaire B");
    expect(html).toContain("2ème Primaire"); expect(html).not.toContain("Étranger");
    expect((html.match(/<table/g) ?? []).length).toBe(3);
    expect((html.match(/Élève a/g) ?? []).length).toBe(1);
    expect((html.match(/Élève b/g) ?? []).length).toBe(1);
  });
});

describe("écran Présence : « Absent » en rouge pour un jour de cours passé, comme le PDF (22/12/2026)", () => {
  afterEach(() => { vi.useRealTimers(); });
  const base = { schoolId: "s", schoolYearId: "y", section: "Primaire" as const, active: true };
  const student = { ...base, id: "e1", nom: "Élève", postnom: "Fictif", prenom: "", matricule: "m1", className: "1ère Primaire", status: "ACTIVE", sexe: "F", birthDate: "2016-01-01", address: "", phone: "" } as Student;
  const render = (attendance: AttendanceRecord[], settings?: AttendanceSettings, initialConnection: AttendanceConnection | undefined = { connected: true, since: "2026-12-01" }) => renderToStaticMarkup(createElement(DisciplineAttendanceDrawer, {
    students: [student], attendance, settings, initialConnection, allowedSections: ["Primaire"],
    school: { id: "s", name: "Test", schoolType: "Primaire uniquement" } as School,
    year: { id: "y", schoolId: "s", name: "Test" } as SchoolYear,
    onSaveManualAttendance: async () => ({ created: 0, existing: 0, failed: 0 }),
  }));
  const monday = { id: "a1", schoolId: "s", schoolYearId: "y", studentId: "e1", attendanceDate: "2026-12-21", status: "present", source: "biometric" } as AttendanceRecord;

  it("mercredi 23/12 : lundi présent, mardi « Absent » en rouge ; aujourd'hui et les jours à venir gardent « — »", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T10:00:00"));
    const html = render([monday]);
    expect(html.match(/data-absent-jour-passe/g)).toHaveLength(1);
    expect(html).toContain('class="inline-flex items-center justify-center rounded bg-red-50 px-2 py-1 text-center text-xs font-bold text-red-700" data-absent-jour-passe="true">Absent</span>');
    expect(html.match(/text-slate-300">—</g)).toHaveLength(4);
  });

  it("jour sans cours (mardi hors des jours de cours réglés) : « — », jamais « Absent »", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T10:00:00"));
    const html = render([monday], { id: "r", schoolId: "s", schoolYearId: "y", schoolDays: ["monday", "wednesday", "thursday", "friday"] } as AttendanceSettings);
    expect(html).not.toContain("data-absent-jour-passe");
  });

  // 24/12/2026 (Pacifique) : pas de terminal connecté = aucune absence.
  it("école sans terminal connecté : aucun « Absent », même saisi à la main ; message simple ; la présence manuelle reste", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T10:00:00"));
    const typed = { ...monday, id: "a2", attendanceDate: "2026-12-22", status: "absent", source: "manual" } as AttendanceRecord;
    const html = render([{ ...monday, source: "manual" }, typed], undefined, { connected: false, since: null });
    expect(html).not.toMatch(/>Absent</);
    expect(html).not.toContain("data-absent-jour-passe");
    expect(html).toContain(NOT_CONNECTED_MESSAGE.replaceAll("'", "&#x27;"));
    expect(html).toContain(">Présent<");
    expect(html).toContain("data-presence-manuelle-choix-classe");
  });

  it("école connectée : rien avant le jour du premier envoi, puis les absences comptent", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-24T10:00:00"));
    const html = render([], undefined, { connected: true, since: "2026-12-22" });
    expect(html.match(/data-absent-jour-passe/g)).toHaveLength(2); // mardi 22 et mercredi 23, jamais lundi 21
    expect(html).toContain("Absences comptées à partir du 22/12/2026");
  });

  it("connexion pas encore connue (chargement ou erreur) : aucun « Absent »", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T10:00:00"));
    const html = renderToStaticMarkup(createElement(DisciplineAttendanceDrawer, { students: [student], attendance: [], allowedSections: ["Primaire"],
      school: { id: "s", name: "Test", schoolType: "Primaire uniquement" } as School, year: { id: "y", schoolId: "s", name: "Test" } as SchoolYear,
      onSaveManualAttendance: async () => ({ created: 0, existing: 0, failed: 0 }) }));
    expect(html).not.toMatch(/>Absent</);
  });
});

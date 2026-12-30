// « Absence justifiée » (Pacifique, 29/12/2026) : textes, listes, étiquettes, totaux et PDF. Noms fictifs.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StudentAbsence } from "../../services/provisioning";
import type { AttendanceRecord } from "../../types";
import { dayTotals, emptyDayLabel, isJustified, plainCellText, weeklyAttendancePdfSections, weeklyCellText, type StudentDayState } from "../../utils/attendancePdf";
import { notificationCategory } from "../../components/messages/notificationCategory";
import { AbsenceCard } from "./AbsenceCard";
import { alreadyText, datesLine, daysList, filterAbsences, traceLines, weekRange } from "./absenceView";
import { JustifiedToday } from "./JustifiedToday";

const timeZone = "Africa/Kinshasa";
const absence = (extra: Partial<StudentAbsence> = {}): StudentAbsence => ({ id: "1", studentId: "e", studentName: "Fictif Aline", className: "8ème CTEB", sex: "F", from: "2027-01-12", to: "2027-01-13", days: 2, status: "pending", reason: "Autre", detail: "voyage", inPerson: false,
  requestedBy: { name: "Fictif Odette", function: "parent" }, requestedAt: "2027-01-12T05:40:00Z", decidedBy: null, decidedAt: null, refusal: null, cancelledBy: null, cancelledAt: null, mine: false, ...extra });
const plain = (text: string) => text.replace(/\u00a0/g, " ");

describe("Textes", () => {
  it("dates, lignes d'information et première réponse", () => {
    expect(datesLine(absence())).toBe("Du 12/01/2027 au 13/01/2027 · 2 jours");
    expect(datesLine(absence({ to: "2027-01-12", days: 1 }))).toBe("Le 12/01/2027 · 1 jour");
    expect(daysList(["2027-01-11", "2027-01-12"])).toBe("les 11/01/2027 et 12/01/2027");
    expect(traceLines(absence(), { parent: false, timeZone }).map(plain)).toEqual(["Demandé par Fictif Odette, parent, le 12/01/2027 à 06 h 40"]);
    expect(plain(traceLines(absence(), { parent: true, timeZone })[0])).toBe("Envoyée le 12/01/2027 à 06 h 40");
    expect(alreadyText("Fictif Aline", { status: "validated", by: { name: "Fictif Benoît", function: "Directeur de discipline" } })).toBe("La demande de Fictif Aline a déjà été validée par Fictif Benoît, Directeur de discipline. Votre réponse n'a rien changé.");
  });
  it("listes du Directeur des études : état, classe et semaine", () => {
    expect(weekRange("2027-01-13", "current")).toEqual({ from: "2027-01-11", to: "2027-01-17" }); expect(weekRange("2027-01-17", "previous")).toEqual({ from: "2027-01-04", to: "2027-01-10" });
    const items = [absence(), absence({ id: "2", status: "refused", from: "2027-01-05", to: "2027-01-06" })], base = { status: "", className: "", week: "", today: "2027-01-13" } as const;
    const ids = (extra: object) => filterAbsences(items, { ...base, ...extra }).map(({ id }) => id);
    expect([ids({}), ids({ status: "refused" }), ids({ week: "current" }), ids({ week: "previous" }), ids({ week: "year" }), ids({ className: "autre" })]).toEqual([["1", "2"], ["2"], ["1"], ["2"], ["1", "2"], []]);
  });
  it("carte sans bouton : lignes d'information à gauche ; élève pointé dit présent", () => {
    const html = renderToStaticMarkup(createElement(AbsenceCard, { item: absence({ status: "validated", presentDays: ["2027-01-13"] }), timeZone }));
    expect(html).not.toContain("<button"); expect(html).toContain("L&#x27;élève a pointé le 13/01/2027"); expect(html).toMatch(/data-texte-non="true"[^>]*text-left/);
  });
  it("enseignant : étiquette et dernier jour, seulement pour l'élève concerné", () => {
    const absences = { today: "2027-01-12", justified: [{ studentId: "e", to: "2027-01-13" }] };
    expect(renderToStaticMarkup(createElement(JustifiedToday, { absences, studentId: "e" }))).toContain("jusqu&#x27;au 13/01/2027");
    expect(renderToStaticMarkup(createElement(JustifiedToday, { absences, studentId: "autre" }))).toBe("");
  });
  it("le message de la réponse est ordinaire : ni terminal, ni argent", () => { expect(notificationCategory({ type: "student_absence" })).toBe("ordinaire"); });
});

describe("Fiche de présence", () => {
  const record = (status: string, source = "manual") => ({ status, source }) as AttendanceRecord;
  it("remplace « Absent », même noté à la main ; jamais une présence, un retard ou une pause", () => {
    expect(emptyDayLabel("justified")).toBe("Absence justifiée"); expect(weeklyCellText(record("absent"), [], "justified", "F")).toBe("Absence justifiée");
    expect(isJustified(record("present"), "justified")).toBe(false); expect(plainCellText(weeklyCellText(record("late"), [], "justified"))).toBe("Retard (M)");
    expect(weeklyCellText(record("absent"), [], "paused")).toBe("Vacances");
  });
  const students = ["a", "b", "c", "d"].map((id) => ({ id })), day = "2027-01-12";
  const records = new Map([[`a__${day}`, record("present")], [`b__${day}`, record("excused")], [`c__${day}`, record("absent")]]), states: Record<string, StudentDayState> = { c: "absent", d: "justified" };
  it("trois totaux ; un jour sans fiche reste vide", () => {
    expect(dayTotals(students, day, (id, date) => records.get(`${id}__${date}`), (id) => states[id])).toEqual({ present: 1, absent: 1, justified: 2 });
    expect(dayTotals(students, "2027-01-14", () => undefined)).toBeNull();
  });
  it("PDF : totaux par jour et de la semaine, sans aucun motif", () => {
    const html = weeklyAttendancePdfSections({ groups: [{ className: "8ème CTEB", option: "—", students }], days: [{ key: day, label: "Mardi 12/01" }, { key: "2027-01-14", label: "Jeudi 14/01" }], studentName: ({ id }) => `Élève ${id}`, records, passages: new Map(), stateOf: (id, date) => (date === day ? states[id] : undefined) }).join("");
    expect(html).toContain("Total de la semaine : présences 1 · absences 1 · absences justifiées 2. Une absence justifiée est comptée à part");
    expect(html).toContain("<strong class=\"presence-pdf-total\">Absences justifiées</strong>"); expect(html).toContain("<strong class=\"presence-pdf-total\">2</strong>"); expect(html).toContain("<strong class=\"presence-pdf-total\">—</strong>");
    expect(html).not.toMatch(/[\uE000-\uE003]|Motif|Maladie/);
  });
});

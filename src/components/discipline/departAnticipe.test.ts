// Départ anticipé à l'écran et dans les PDF (Pacifique, 26/12/2026) : un essai par détail. Données inventées.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttendanceRecord, School, SchoolYear, Student } from "../../types";
import type { BiometricDeskPerson, BiometricOverview, BiometricPassageRow, DeparturesByDay } from "../../services/provisioning";
import { buildStaffDaySheet } from "../../modules/biometrics/presenceDesk";
import { StaffManualAttendance } from "../../modules/biometrics/StaffManualAttendance";
import { staffAttendancePdfSection, weeklyAttendancePdfSections } from "../../utils/attendancePdf";
import { DepartureFields, isFutureDeparture } from "./DepartureFields";
import { nowTime } from "../ui/HourMinuteSelect";
import { markedStatuses } from "./manualAttendance";
import { DisciplineAttendanceDrawer } from "./DisciplineAttendanceDrawer";
import { ManualAttendanceClassDrawer } from "./ManualAttendanceClassDrawer";
import { savedDepartureMessage } from "./manualAttendance";

const JOUR = "2026-12-21", NB = "\u00a0", TEXTE = `Départ anticipé à 10${NB}h${NB}40`;
const mireille = { id: "e1", schoolId: "s", schoolYearId: "y", nom: "Fictif", prenom: "Mireille", sexe: "F", className: "1ère année primaire" } as unknown as Student;
const fiche = (status: string, source = "biometric") => ({ id: "a1", schoolId: "s", schoolYearId: "y", studentId: "e1", attendanceDate: JOUR, status, source }) as AttendanceRecord;
const connection = { connected: true, since: "2026-12-01" };
const parti = (reason: string | null = null) => [{ time: "10:40", source: reason ? "manual" as const : "terminal" as const, reason }];
const texteDe = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'");
const semaine = (record: AttendanceRecord, initialDepartures?: DeparturesByDay) => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T10:00:00"));
  return renderToStaticMarkup(createElement(DisciplineAttendanceDrawer, { students: [mireille], attendance: [record], initialConnection: connection, initialDepartures,
    initialPresence: { connection, timeZone: "Africa/Kinshasa", today: "2026-12-23", lastSyncAt: "2026-12-23T09:00:00.000Z", groups: [{ students: ["e1"], days: { [JOUR]: "waiting" } }] },
    school: { id: "s", name: "École Fictive", schoolType: "Primaire uniquement" } as School, year: { id: "y", schoolId: "s", name: "2026-2027" } as SchoolYear,
    onSaveManualAttendance: async () => ({ created: 0, existing: 0, failed: 0 }) }));
};
afterEach(() => vi.useRealTimers());

describe("semaine des élèves", () => {
  it("D3.6, D6.1, D6.2, D8.1, D8.2 : « Présente » reste, « Départ anticipé à 10 h 40 (Malade) » s'ajoute", () => {
    const html = semaine(fiche("present"), { [JOUR]: { e1: parti("Malade") } });
    expect(html).toContain(">Présente</span>");
    expect(html).toMatch(new RegExp(`data-depart-anticipe="true">${TEXTE} \\(Malade\\)</span>`));
  });
  it("D6.3 : le retard du matin ne change pas", () => {
    const html = semaine(fiche("late"), { [JOUR]: { e1: parti() } });
    expect(html).toContain(">Retard</span>");
    expect(html).toContain(TEXTE);
  });
  it("D5.5 : la liste du Directeur de discipline donne le nom, la classe, le jour, l'heure et le motif", () => {
    const html = semaine(fiche("present"), { [JOUR]: { e1: parti("Renvoyé pour frais") } });
    const liste = texteDe(html.slice(html.indexOf("data-departs-anticipes"), html.indexOf("</section>", html.indexOf("data-departs-anticipes"))));
    for (const attendu of ["Départs anticipés de la semaine (1)", "Fictif Mireille", "1ère année primaire · 21/12/2026", `${TEXTE} (Renvoyée pour frais)`]) expect(liste).toContain(attendu);
  });
  it("sans départ : ni liste ni mention, l'écran d'avant", () => {
    expect(semaine(fiche("present"), {})).not.toMatch(/départ/i);
    // Départ d'un élève que ce compte ne voit pas : jamais montré.
    expect(semaine(fiche("present"), { [JOUR]: { autre: parti() } })).not.toMatch(/départ/i);
  });
});

describe("PDF", () => {
  const pdf = (left?: ReturnType<typeof parti>) => weeklyAttendancePdfSections({ groups: [{ className: "1ère année primaire", option: "—", students: [mireille] }], days: [{ key: JOUR, label: "Lundi 21/12" }],
    studentName: (student) => student.nom, records: new Map([[`e1__${JOUR}`, fiche("present")]]), passages: new Map(), departuresOf: left ? () => left : undefined }).join("");
  it("D8.3 : la semaine des élèves écrit le départ sous la présence, l'heure sans le motif", () => {
    expect(pdf(parti("Parent venu le chercher"))).toContain(`Présente<span class="presence-pdf-depart">${TEXTE}</span>`);
    expect(pdf()).toBe(pdf([]));
    expect(pdf()).not.toMatch(/départ/i);
  });
  const personne = { personId: "p1", personType: "staff", name: "Caissier Fictif", role: "cashier", gender: "M" } as BiometricDeskPerson;
  const etat = { states: [{ personId: "p1", state: "manual_present", time: null, passageId: null, lateAfter: null, hours: null, reason: "Oubli de pointer" }], terminal: null } as NonNullable<BiometricOverview["presence"]>;
  it("D5.6, D8.4 : fiche du personnel, état inchangé, heure ajoutée sans le motif, nombre du jour en tête", () => {
    const avant = buildStaffDaySheet([personne], [] as BiometricPassageRow[], etat), apres = buildStaffDaySheet([personne], [] as BiometricPassageRow[], { ...etat, departures: { p1: parti("Autorisation") } });
    expect(apres.rows[0].state).toBe(avant.rows[0].state);
    expect(apres.tiles).toEqual([...avant.tiles, { label: "Départs anticipés", value: 1 }]);
    expect(staffAttendancePdfSection(apres.tiles, apres.rows)).toContain(`· ${TEXTE}</span>`);
    expect(staffAttendancePdfSection(avant.tiles, avant.rows)).not.toMatch(/départ/i);
  });
});

describe("saisie à la main", () => {
  const tiroir = (allowed: boolean) => renderToStaticMarkup(createElement(ManualAttendanceClassDrawer, { title: "1ère", students: [mireille], todayKey: JOUR, existingRecords: new Map(), absenceAllowed: () => allowed,
    onSave: async () => ({ created: 0, existing: 0, failed: 0 }), onSaveDeparture: async () => ({ created: 0, existing: 0 }), onClose: () => undefined, onSaved: () => undefined }));
  it("D4.1 : « Départ anticipé » proposé pour les élèves, seulement les jours comptés du terminal", () => {
    expect(tiroir(true)).toContain('<option value="departure">Départ anticipé</option>');
    expect(tiroir(false)).not.toMatch(/départ/i);
  });
  it("D4.2 : « Départ anticipé » proposé pour le personnel, seulement les jours comptés du terminal", () => {
    const ecran = (onSaveDeparture?: () => void) => renderToStaticMarkup(createElement(StaffManualAttendance, { rows: [], day: JOUR, today: JOUR, busy: false, error: null, onDay: () => undefined, onCancel: () => undefined, onSave: () => undefined, onSaveDeparture }));
    expect(ecran(() => undefined)).toContain('<option value="departure">Départ anticipé</option>');
    expect(ecran()).not.toMatch(/départ/i);
  });
  it("D4.3, D4.5 : l'heure est toujours demandée ; « Autre » demande un motif écrit", () => {
    const champs = (reason: string) => renderToStaticMarkup(createElement(DepartureFields, { time: "", reason, other: "", onTime: () => undefined, onOther: () => undefined }));
    // 31/12/2026 (Pacifique) : deux listes à la place de l'horloge d'Android, qui dépassait de l'écran.
    expect(champs("Malade")).toContain('aria-label="Heure du départ"');
    expect(champs("Malade")).toMatch(/grid-cols-2.*Heure<select.*Minutes<select/s);
    expect(champs("Malade")).not.toContain('type="time"');
    expect(champs("Malade")).not.toContain("Écrire le motif");
    expect(champs("Autre")).toContain("Écrire le motif<input");
  });
  it("heure : l'heure actuelle par défaut, jamais une heure future", () => {
    expect(nowTime(new Date(2026, 11, 31, 9, 5))).toBe("09:05");
    expect(isFutureDeparture("2026-12-31", "2026-12-31", "12:01", "12:00")).toBe(true);
    expect(isFutureDeparture("2026-12-31", "2026-12-31", "12:00", "12:00")).toBe(false);
    expect(isFutureDeparture("2026-12-30", "2026-12-31", "17:00", "12:00")).toBe(false);
  });
  it("écran ancien : le statut relu au serveur l'emporte sur celui gardé à l'écran", () => {
    const fiche = (status: string) => ({ id: "f", studentId: "samuel", attendanceDate: "2026-12-31", status }) as never;
    const garde = new Map([["samuel__2026-12-31", fiche("present")]]);
    expect(markedStatuses([{ id: "samuel" }], "2026-12-31", garde, []).get("samuel")).toBe("present");
    expect(markedStatuses([{ id: "samuel" }], "2026-12-31", garde, [fiche("absent")]).get("samuel")).toBe("absent");
  });
  it("message après l'enregistrement, accordé au nombre", () => {
    expect(savedDepartureMessage({ created: 3, existing: 1 })).toBe("3 départs enregistrés. 1 départ déjà noté, gardé tel quel.");
    expect(savedDepartureMessage({ created: 0, existing: 2 })).toBe("2 départs déjà notés, gardés tels quels.");
  });
});

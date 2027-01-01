// Cas croisés « Départ anticipé » et « Absence justifiée » à l'écran et dans le PDF de la semaine : totaux, départ et gras ensemble. Données inventées.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { AttendanceRecord, School, SchoolYear, Student } from "../../types";
import type { BiometricDeskPerson, BiometricOverview, DeparturesByDay, StudentDayState } from "../../services/provisioning";
import { DEPARTURE_REASONS, departuresText, OTHER_REASON, reasonText } from "../../../api/_lib/earlyDeparture.js";
import { buildStaffDaySheet } from "../../modules/biometrics/presenceDesk";
import { staffAttendancePdfSection, weeklyAttendancePdfSections } from "../../utils/attendancePdf";
import { DisciplineAttendanceDrawer } from "./DisciplineAttendanceDrawer";

const LUNDI = "2026-12-21", MARDI = "2026-12-22", DEPART = "Départ anticipé à 10\u00a0h\u00a040";
const eleve = (id: string, prenom: string) => ({ id, schoolId: "s", schoolYearId: "y", nom: "Fictif", prenom, sexe: "F", className: "1ère année primaire" }) as unknown as Student;
const students = [eleve("e1", "Aline"), eleve("e2", "Mireille"), eleve("e3", "Rachel")];
const fiche = (studentId: string, attendanceDate: string, status: string, source = "biometric") => ({ id: `${studentId}${attendanceDate}`, schoolId: "s", schoolYearId: "y", studentId, attendanceDate, status, source }) as AttendanceRecord;
// Lundi : Aline justifiée, Mireille venue puis partie, Rachel absente. Mardi : Aline venue malgré son absence validée puis partie, Mireille notée absente mais justifiée.
const etats: Record<string, Record<string, StudentDayState>> = { e1: { [LUNDI]: "justified", [MARDI]: "present" }, e2: { [LUNDI]: "present", [MARDI]: "justified" }, e3: { [LUNDI]: "absent", [MARDI]: "present" } };
const fiches = [fiche("e2", LUNDI, "present"), fiche("e1", MARDI, "present"), fiche("e2", MARDI, "absent", "manual"), fiche("e3", MARDI, "late")];
const parti = [{ time: "10:40", source: "terminal" as const, reason: null }];
const departs: DeparturesByDay = { [LUNDI]: { e2: parti }, [MARDI]: { e1: parti } };
const texte = (html: string) => html.replace(/<style>.*?<\/style>/gs, "").replace(/<[^>]+>/g, "|").replace(/\|[\s|]*/g, "|");
afterEach(() => vi.useRealTimers());

it("écran : présente avec son départ, jamais « justifiée » ; totaux du jour et de la semaine justes", () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T10:00:00"));
  const connection = { connected: true, since: "2026-12-01" };
  const html = renderToStaticMarkup(createElement(DisciplineAttendanceDrawer, { students, attendance: fiches, initialConnection: connection, initialDepartures: departs,
    initialPresence: { connection, timeZone: "Africa/Kinshasa", today: "2026-12-23", lastSyncAt: "2026-12-23T09:00:00.000Z", groups: students.map(({ id }) => ({ students: [id], days: etats[id] })) },
    school: { id: "s", name: "École Fictive", schoolType: "Primaire uniquement" } as School, year: { id: "y", schoolId: "s", name: "2026-2027" } as SchoolYear, onSaveManualAttendance: async () => ({ created: 0, existing: 0, failed: 0 }) }));
  const lignes = [...html.slice(html.indexOf("<tbody")).matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(([, ligne]) => [...ligne.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/gs)].map(([, cellule]) => texte(cellule)));
  const ligne = (nom: string) => lignes.find((cellules) => cellules.some((cellule) => cellule.includes(nom)))!;
  expect(ligne("Fictif Aline")[3]).toContain("Absence justifiée"); expect(ligne("Fictif Aline")[3]).not.toContain("Départ");
  expect(ligne("Fictif Aline")[4]).toMatch(new RegExp(`Présente.*${DEPART}`)); expect(ligne("Fictif Aline")[4]).not.toContain("justifiée");
  expect(ligne("Fictif Mireille")[3]).toMatch(new RegExp(`Présente.*${DEPART}`)); expect(ligne("Fictif Mireille")[4]).toContain("Absence justifiée");
  for (const [nom, jours] of [["present", ["1", "2"]], ["absent", ["1", "0"]], ["justified", ["1", "1"]]] as const) {
    const total = html.slice(html.indexOf(`data-presence-total="${nom}"`)); expect([...total.slice(0, total.indexOf("</tr>")).matchAll(/<td class[^>]*>(.*?)<\/td>/g)].slice(0, 2).map(([, valeur]) => valeur)).toEqual(jours);
  }
  expect([...html.slice(html.indexOf("data-presence-totaux"), html.indexOf("</dl>")).matchAll(/<dd[^>]*>(\d+)<\/dd>/g)].map(([, valeur]) => valeur)).toEqual(["3", "1", "2"]);
});

it("PDF : mêmes cases et mêmes totaux ; le départ garde son style et les totaux leur gras, aucun repère ne reste", () => {
  const html = weeklyAttendancePdfSections({ groups: [{ className: "1ère année primaire", option: "—", students }], days: [{ key: LUNDI, label: "Lundi" }, { key: MARDI, label: "Mardi" }], studentName: (student) => String(student.prenom),
    records: new Map(fiches.map((item) => [`${item.studentId}__${item.attendanceDate}`, item])), passages: new Map(), stateOf: (id, date) => etats[id][date], departuresOf: (id, date) => departs[date]?.[id] }).join("");
  expect(html.match(new RegExp(`Présente<span class="presence-pdf-depart">${DEPART}</span>`, "g"))).toHaveLength(2);
  expect(html).not.toMatch(/Absence justifiée<span class="presence-pdf-depart"/); expect(texte(html).match(/\|Absence justifiée\|/g)).toHaveLength(2);
  expect(html).toContain('<strong class="presence-pdf-total">Présences</strong>'); expect(html).not.toMatch(/[\uE000-\uE005]/);
  expect([...html.matchAll(/<strong class="presence-pdf-total">(\d+)<\/strong>/g)].map(([, valeur]) => valeur)).toEqual(["1", "2", "1", "0", "1", "1"]);
  expect(texte(html)).toContain("Total de la semaine : présences 3 · absences 1 · absences justifiées 2.");
});

// Règle de Pacifique (30/12/2026) : « le motif d'une absence ou d'un départ anticipé n'est jamais dans un PDF ». Chaque motif de la liste et un texte libre.
it.each([...DEPARTURE_REASONS.filter((reason) => reason !== OTHER_REASON), "Rendez-vous chez le dentiste"])("aucun PDF n'écrit le motif « %s » ; l'écran le garde", (reason) => {
  const left = [{ time: "10:40", source: "manual" as const, reason }], mots = ["F", "M"].map((sexe) => reasonText(reason, sexe));
  for (const [index, sexe] of ["F", "M"].entries()) {
    expect(departuresText(left, sexe)).toBe(`${DEPART} (${mots[index]})`);
    const semaine = weeklyAttendancePdfSections({ groups: [{ className: "1ère année primaire", option: "—", students: students.map((student) => ({ ...student, sexe })) as Student[] }], days: [{ key: LUNDI, label: "Lundi" }], studentName: (student) => String(student.prenom),
      records: new Map([[`e2__${LUNDI}`, fiches[0]]]), passages: new Map(), stateOf: (id, date) => etats[id][date], departuresOf: (id) => (id === "e2" ? left : undefined) }).join("");
    expect(semaine).toContain(`<span class="presence-pdf-depart">${DEPART}</span>`); expect(texte(semaine)).toContain("|Absence justifiée|");
    const people = ["present", "absent"].map((id) => ({ personId: id, personType: "staff", name: `Fictif ${id}`, role: "cashier", gender: sexe })) as BiometricDeskPerson[];
    const sheet = buildStaffDaySheet(people, [], { terminal: null, departures: { present: left }, states: people.map(({ personId }) => ({ personId, state: `manual_${personId}`, time: null, passageId: null, lateAfter: null, hours: null, reason: personId === "absent" ? reason : "Oubli de pointer" })) } as unknown as NonNullable<BiometricOverview["presence"]>);
    const personnel = staffAttendancePdfSection(sheet.tiles, sheet.rows);
    expect(personnel).toContain(`(manuelle : Oubli de pointer) · ${DEPART}`); expect(personnel).toContain("(manuelle)");
    for (const html of [semaine, personnel]) for (const mot of mots) expect(html).not.toContain(mot);
  }
});

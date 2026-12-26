// 24/12/2026 (Pacifique) : « pas de terminal connecté = aucune absence » : Fiche du personnel, PDF des deux fiches, saisie.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDaySheet } from "./presenceDesk";
import { StaffAttendanceSheet } from "./StaffAttendanceSheet";
import { PresenceDeskPage } from "./PresenceDeskPage";
import { knownAttendanceConnection, rememberAttendanceConnection } from "../../services/attendanceConnectionMemory";
import type { School } from "../../types";
import { staffAttendancePdfSection, weeklyAttendancePdfSections, weeklyLegendWithoutAbsence } from "../../utils/attendancePdf";
import type { BiometricDeskPerson } from "../../services/provisioning";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const person = { personType: "teacher", personId: "p1", name: "Enseignant Fictif", role: "teacher", gender: "M", terminalNumber: "PER000001" } as unknown as BiometricDeskPerson;

describe("Fiche de présence du personnel", () => {
  it("jour où les absences ne comptent pas : aucun « Absent », ni à l'écran ni dans le PDF", () => {
    const { rows, totals } = buildDaySheet([person], [], false);
    expect(rows[0].state).toBe("not_counted");
    expect(totals.absent).toBe(0);
    expect(staffAttendancePdfSection([{ label: "Membres", value: 1 }], rows)).not.toMatch(/Absent/);
  });
  it("école non connectée : seulement le message, sans liste ni PDF", () => {
    const sheet = read("modules/biometrics/StaffAttendanceSheet.tsx");
    const early = sheet.slice(sheet.indexOf("if (!connected) return"), sheet.indexOf("return <div className=\"grid min-w-0 gap-4\" data-staff-attendance-sheet>", sheet.indexOf("if (!connected) return") + 60));
    expect(early).toContain("{NOT_CONNECTED_MESSAGE}");
    // Règles définitives (25/12/2026) : l'état vient du serveur ; avant le premier envoi du terminal, il ne dit jamais « Absent ».
    expect(sheet).toContain("buildStaffDaySheet(shownPeople, passages, presence, overview?.timeZone)");
    expect(sheet).toContain("withStates: true");
    expect(sheet).toContain("disabled={pdfBusy || rows.length === 0}");
  });
});

describe("changement de jour dans la Fiche du personnel (26/12/2026)", () => {
  it("les états d'un autre jour ne sont jamais montrés sous la date choisie ; une réponse tardive est laissée de côté", () => {
    const sheet = read("modules/biometrics/StaffAttendanceSheet.tsx");
    expect(sheet).toContain("const fresh = overviewDay === day;");
    expect(sheet).toContain("const presence = fresh ? overview?.presence : undefined;");
    expect(sheet).toContain("if (request !== lastRequest.current) return; setOverview(value); setOverviewDay(day);");
    expect(sheet.match(/\{shownState\(row\)\}/g)).toHaveLength(2);
    expect(read("modules/biometrics/StaffManualAttendance.tsx")).toContain("disabled={busy || waiting || !chosen.length");
  });
});

describe("l'état d'abord (Pacifique, 25/12/2026, 23 h 31)", () => {
  const school = { id: "ecole", name: "École", timeZone: "Africa/Kinshasa" } as unknown as School;
  const first = () => renderToStaticMarkup(createElement(StaffAttendanceSheet, { school }));
  const store = new Map<string, string>();
  beforeEach(() => { store.clear(); vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) }); });
  afterEach(() => vi.unstubAllGlobals());

  it("état jamais lu : un seul indicateur, ni recherche, ni bouton, ni liste, ni cartes, ni message", () => {
    const html = first();
    expect(html).toContain("Vérification de la présence par terminal…");
    expect(html).not.toMatch(/<input|<button|<select|skeleton|pas encore active/);
  });
  it("dernier état connu : le bon écran tout de suite, pour cette école seulement", () => {
    rememberAttendanceConnection("ecole", { connected: false, since: null });
    expect(first()).toContain("Elle s&#x27;activera automatiquement dès que votre terminal enverra son premier passage.");
    expect(first()).not.toMatch(/<input|<button|<select|skeleton|Vérification/);
    rememberAttendanceConnection("ecole", { connected: true, since: "2026-12-22" });
    expect(first()).toContain("Présence manuelle");
    expect(first()).not.toMatch(/<button[^>]*disabled[^>]*>Présence manuelle/);
    expect(knownAttendanceConnection("autre")).toBeUndefined();
  });
  it("Empreintes et Cartes (élèves et personnel) : l'état d'abord, puis le message ou l'écran", () => {
    for (const scope of ["students", "personnel"] as const) {
      const desk = () => renderToStaticMarkup(createElement(PresenceDeskPage, { schoolId: "ecole", scope }));
      store.clear();
      expect(desk()).toContain("Vérification de la présence par terminal…");
      expect(desk()).not.toMatch(/<input|<button|<select|skeleton|pas encore active/);
      rememberAttendanceConnection("ecole", { connected: false, since: null });
      expect(desk()).toContain("Elle s&#x27;activera automatiquement dès que votre terminal enverra son premier passage.");
      expect(desk()).not.toMatch(/<button|skeleton|Vérification/);
      rememberAttendanceConnection("ecole", { connected: true, since: "2026-12-22" });
      expect(desk()).toContain("Chargement des passages et des numéros…");
      expect(desk()).not.toContain("pas encore active");
    }
  });
  it("panne : l'état n'a pas pu être lu, jamais « pas encore active »", () => {
    const sheet = read("modules/biometrics/StaffAttendanceSheet.tsx");
    expect(sheet).toMatch(/if \(!connected\) return[^]*?\{loadError \? <ErrorNotice error=\{loadError\} load="L'état de la présence par terminal n'a pas pu être lu"/);
    expect(read("components/discipline/DisciplineAttendanceDrawer.tsx")).toContain("const notActive = !connectionError && (connection ?? remembered)?.connected === false;");
  });
});

describe("présence des élèves", () => {
  it("PDF de la semaine d'une école non connectée : ni « Absent » dans les cases, ni dans la légende", () => {
    const sections = weeklyAttendancePdfSections({ groups: [{ className: "1ère Primaire", option: "—", students: [{ id: "e", name: "Élève Fictif" }] }],
      days: [{ key: "2026-12-21", label: "Lundi 21/12" }], studentName: (pupil) => pupil.name, records: new Map(), passages: new Map(), legend: weeklyLegendWithoutAbsence });
    expect(sections.join("")).not.toMatch(/Absent/);
  });
  it("l'écran et le PDF utilisent la même règle, et la saisie ne propose pas l'absence un jour non compté", () => {
    const screen = read("components/discipline/DisciplineAttendanceDrawer.tsx");
    // Règles définitives (25/12/2026) : un seul état, celui du serveur, pour l'écran et le PDF ; rien un jour non compté.
    expect(screen).toContain('state === "paused" || (absenceCountedOn(connection, date) && date <= (presence?.today ?? todayKey)) ? state : undefined');
    expect(screen).toContain("const state = stateOf(student.id, dateKey);");
    expect(screen.match(/^ {6}stateOf,$/gm)).toHaveLength(1);
    expect(screen).toContain("onSave={saveManualAttendance}");
    expect(read("components/discipline/ManualAttendanceClassDrawer.tsx")).toContain("MANUAL_STATUSES.filter((value) => canMarkAbsent || !ABSENCE_STATUSES.includes(value))");
    expect(read("components/offline/OfflineDraftForms.tsx")).toContain('{canMarkAbsent && <option value="absent">Absent</option>}');
  });
});

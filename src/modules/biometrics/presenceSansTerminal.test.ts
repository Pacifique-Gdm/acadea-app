// 24/12/2026 (Pacifique) : « pas de terminal connecté = aucune absence » : Fiche du personnel, PDF des deux fiches, saisie.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildDaySheet } from "./presenceDesk";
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
    const early = sheet.slice(sheet.indexOf("if (overview && !connected) return"), sheet.indexOf("return <div className=\"grid min-w-0 gap-4\" data-staff-attendance-sheet>", sheet.indexOf("if (overview && !connected) return") + 60));
    expect(early).toContain("{NOT_CONNECTED_MESSAGE}");
    // Règles définitives (25/12/2026) : l'état vient du serveur ; avant le premier envoi du terminal, il ne dit jamais « Absent ».
    expect(sheet).toContain("buildStaffDaySheet(shownPeople, passages, presence, overview?.timeZone)");
    expect(sheet).toContain("withStates: true");
    expect(sheet).toContain("disabled={pdfBusy || rows.length === 0}");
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

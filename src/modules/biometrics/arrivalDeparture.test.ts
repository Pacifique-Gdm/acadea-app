// Règle de l'arrivée (22/12/2026) : élèves, enseignants et administratifs. 1er passage = ARRIVÉE (seul lui décide
// du retard) ; les suivants sont des « passages en plus ». Départ reporté à 2027 (décision de Pacifique) : affiché nulle part.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AttendanceRecord } from "../../types";
import type { BiometricDeskPerson, BiometricPassageRow } from "../../services/provisioning";
import { buildDaySheet, dayArrival, passageRoleLabel, passageRoles } from "./presenceDesk";
import { staffAttendancePdfSection, weeklyAttendancePdfSections, weeklyCellText, weeklyLegend } from "../../utils/attendancePdf";

const NBSP = String.fromCharCode(0xa0);
let n = 0;
const passage = (localTime: string, outcome: BiometricPassageRow["outcome"], extra: Partial<BiometricPassageRow> = {}): BiometricPassageRow => ({
  id: `bp__${++n}`, personNumber: "PER000001", personType: "teacher", personId: "1", localDate: "2026-12-22", localTime,
  occurredAt: `2026-12-22T${localTime}:00+01:00`, verification: "fingerprint", outcome, flags: [], lateAfter: "07:30", terminalId: "t1", terminalTime: null, clockDriftSeconds: 0, correctedLocalTime: null, resolution: null, ...extra,
});
const teacher: BiometricDeskPerson = { personType: "teacher", personId: "1", name: "Enseignant Fictif", terminalNumber: "PER000001", fingerprintAt: null, cardAt: null, last: null, role: "teacher", jobTitle: null, gender: "M" };
const h = (value: string) => value.replace(" h ", `${NBSP}h${NBSP}`);

describe("règle de l'arrivée (départ reporté à 2027)", () => {
  it("1 passage : il compte comme arrivée", () => {
    const arrival = dayArrival([passage("07:55", "late")]);
    expect(arrival?.time).toBe("07:55");
    expect(arrival?.state).toBe("late");
    const [row] = buildDaySheet([teacher], [passage("07:20", "present")]).rows;
    expect(row).toMatchObject({ state: "present", time: "07:20" });
    expect(row).not.toHaveProperty("departure");
  });

  it("2 passages : le plus tôt est l'arrivée, l'autre un « passage en plus », jamais « Départ » ni « En retard »", () => {
    const morning = passage("07:20", "present");
    const evening = passage("15:30", "late");
    const [row] = buildDaySheet([teacher], [evening, morning]).rows;
    expect(row).toMatchObject({ state: "present", time: "07:20" });
    const roles = passageRoles([evening, morning]);
    expect(roles.get(morning.id)).toBe("arrival");
    expect(roles.get(evening.id)).toBe("extra");
    expect(passageRoleLabel(roles.get(evening.id), "late")).toBe("Passage en plus");
    expect(passageRoleLabel(roles.get(morning.id), "present")).toBe("Présent");
  });

  it("3 passages : seul le premier est l'arrivée ; aucun libellé « Départ » possible", () => {
    const passages = [passage("07:10", "present"), passage("12:00", "late"), passage("15:35", "late")];
    const roles = passageRoles(passages);
    expect(passages.map((item) => roles.get(item.id))).toEqual(["arrival", "extra", "extra"]);
    expect(passages.map((item) => passageRoleLabel(roles.get(item.id), item.outcome))).not.toContain("Départ");
  });

  it("arrivée en retard : « En retard » ; un passage suivant à l'heure ne l'efface pas", () => {
    const lateDay = [passage("07:45", "late"), passage("15:30", "late")];
    expect(buildDaySheet([teacher], lateDay).rows[0].state).toBe("late");
    expect(passageRoleLabel(passageRoles(lateDay).get(lateDay[0].id), "late")).toBe("En retard");
  });

  it("passage ignoré ou encore à vérifier : jamais l'arrivée", () => {
    const ignored = passage("06:00", "present", { resolution: { action: "ignored", byName: "X", at: null } });
    const toCheck = passage("06:30", "to_check");
    expect(dayArrival([ignored, toCheck, passage("07:20", "present")])?.time).toBe("07:20");
  });
});

describe("les deux fiches de présence en PDF", () => {
  it("personnel : N°, Nom, Fonction, Numéro terminal, Arrivée, Statut ; plus de Départ, d'État ni d'Origine", () => {
    const html = staffAttendancePdfSection([{ label: "Membres", value: 1 }], buildDaySheet([teacher], [passage("07:20", "present"), passage("15:30", "late")]).rows);
    for (const header of ["N°", "Nom", "Fonction", "Numéro terminal", "Arrivée", "Statut"]) expect(html).toContain(`<span class="cell-inner">${header}</span>`);
    expect(html).not.toContain("Départ");
    expect(html).not.toContain("Numéro pour le terminal");
    expect(html).not.toContain(">État<");
    expect(html).not.toContain(">Origine<");
    expect(html).toContain(h("07 h 20"));
    expect(html).not.toContain(h("15 h 30"));
    expect(html).toContain("presence-pdf");
    expect(html).toContain("border: 1px solid #94a3b8");
  });

  it("hebdomadaire : chaque jour affiche l'heure d'arrivée seule au lieu de « Présent »", () => {
    const student = (time: string, outcome: BiometricPassageRow["outcome"]) => passage(time, outcome, { personType: "student", personId: "s1" });
    expect(weeklyCellText(undefined, [student("07:55", "present"), student("15:30", "late")])).toBe(h("07 h 55"));
    expect(weeklyCellText(undefined, [student("07:55", "late")])).toBe(`${h("07 h 55")}${NBSP}R`);
    expect(weeklyLegend).toBe("Chaque jour : heure d'arrivée. R = arrivée en retard ; « — » = aucune arrivée ; (M) = présence saisie à la main.");
    const manual = { status: "absent", source: "manual" } as AttendanceRecord;
    expect(weeklyCellText(manual, undefined)).toBe("Absent (M)");
    expect(weeklyCellText({ status: "present", source: "biometric" } as AttendanceRecord, undefined)).toBe("Présent");
    expect(weeklyCellText(undefined, undefined)).toBe("—");
    const [section] = weeklyAttendancePdfSections({
      groups: [{ className: "1ère année primaire", option: "—", students: [{ id: "s1", name: "Élève Fictif" }] }],
      days: [{ key: "2026-12-22", label: "Mardi 22/12" }],
      studentName: (pupil) => pupil.name,
      records: new Map(),
      passages: new Map([["s1__2026-12-22", [student("07:55", "present"), student("15:30", "late")]]]),
    });
    expect(section).toContain("N°");
    expect(section).toContain(`<span class="cell-inner">${h("07 h 55")}</span>`);
    expect(section).not.toContain(h("15 h 30"));
    expect(section).not.toContain("départ");
    expect(section).not.toContain(">Présent<");
    expect(section).not.toContain('class="info-grid');
  });

  it("les deux fiches ne touchent pas la fonction commune des tableaux et restent en paysage pour la semaine", () => {
    const drawer = readFileSync(new URL("../../components/discipline/DisciplineAttendanceDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain('orientation: "landscape"');
    expect(drawer).toContain("weeklyAttendancePdfSections(");
  });
});

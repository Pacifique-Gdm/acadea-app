// Règle arrivée / départ (demande de Pacifique, 22/12/2026) : élèves, enseignants et administratifs.
// 1er passage = ARRIVÉE (seul lui décide du retard) ; dernier passage = DÉPART s'il est à 10 min ou plus de l'arrivée.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AttendanceRecord } from "../../types";
import type { BiometricDeskPerson, BiometricPassageRow } from "../../services/provisioning";
import { arrivalDeparture, arrivalDepartureText, buildDaySheet, passageRoleLabel, passageRoles } from "./presenceDesk";
import { staffAttendancePdfSection, weeklyAttendancePdfSections, weeklyCellText } from "../../utils/attendancePdf";

const NBSP = String.fromCharCode(0xa0);
let n = 0;
const passage = (localTime: string, outcome: BiometricPassageRow["outcome"], extra: Partial<BiometricPassageRow> = {}): BiometricPassageRow => ({
  id: `bp__${++n}`, personNumber: "PER000001", personType: "teacher", personId: "1", localDate: "2026-12-22", localTime,
  occurredAt: `2026-12-22T${localTime}:00+01:00`, verification: "fingerprint", outcome, flags: [], lateAfter: "07:30", terminalId: "t1", terminalTime: null, clockDriftSeconds: 0, correctedLocalTime: null, resolution: null, ...extra,
});
const teacher: BiometricDeskPerson = { personType: "teacher", personId: "1", name: "Enseignant Fictif", terminalNumber: "PER000001", fingerprintAt: null, cardAt: null, last: null, role: "teacher", jobTitle: null, gender: "M" };
const h = (value: string) => value.replace(" h ", `${NBSP}h${NBSP}`);

describe("règle arrivée / départ", () => {
  it("1 passage : il compte comme arrivée, le départ est « — »", () => {
    const { arrival, departure } = arrivalDeparture([passage("07:55", "late")]);
    expect(arrival?.time).toBe("07:55");
    expect(arrival?.state).toBe("late");
    expect(departure).toBeNull();
    const [row] = buildDaySheet([teacher], [passage("07:20", "present")]).rows;
    expect(row).toMatchObject({ state: "present", time: "07:20", departure: null });
    expect(arrivalDepartureText("07:20", null)).toBe(`${h("07 h 20")} / —`);
  });

  it("2 passages à moins de 10 minutes : le deuxième ne compte pas comme un départ", () => {
    const first = passage("07:20", "present");
    const second = passage("07:28", "present");
    const { arrival, departure } = arrivalDeparture([second, first]);
    expect(arrival?.passage.id).toBe(first.id);
    expect(departure).toBeNull();
    expect(passageRoles([first, second]).get(second.id)).toBe("extra");
    // Exactement 10 minutes : c'est un départ.
    expect(arrivalDeparture([first, passage("07:30", "present")]).departure?.time).toBe("07:30");
  });

  it("2 passages normaux : arrivée le matin, départ l'après-midi", () => {
    const morning = passage("07:20", "present");
    const evening = passage("15:30", "late");
    const [row] = buildDaySheet([teacher], [evening, morning]).rows;
    expect(row).toMatchObject({ state: "present", time: "07:20", departure: "15:30" });
    const roles = passageRoles([morning, evening]);
    expect(roles.get(morning.id)).toBe("arrival");
    expect(roles.get(evening.id)).toBe("departure");
  });

  it("3 passages : le premier est l'arrivée, le dernier le départ, celui du milieu ne compte pas", () => {
    const passages = [passage("07:10", "present"), passage("12:00", "late"), passage("15:35", "late")];
    const { arrival, departure } = arrivalDeparture(passages);
    expect(arrival?.time).toBe("07:10");
    expect(departure?.time).toBe("15:35");
    const roles = passageRoles(passages);
    expect(passages.map((item) => roles.get(item.id))).toEqual(["arrival", "extra", "departure"]);
  });

  it("le retard se calcule seulement sur l'arrivée : un départ tardif ne dit jamais « En retard »", () => {
    const passages = [passage("07:20", "present"), passage("15:30", "late")];
    const [row] = buildDaySheet([teacher], passages).rows;
    expect(row.state).toBe("present");
    const roles = passageRoles(passages);
    expect(passageRoleLabel(roles.get(passages[1].id), "late")).toBe("Départ");
    expect(passageRoleLabel(roles.get(passages[0].id), "present")).toBe("Présent");
    // Arrivée en retard : « En retard », même si le départ est à l'heure.
    const lateDay = [passage("07:45", "late"), passage("15:30", "late")];
    expect(buildDaySheet([teacher], lateDay).rows[0].state).toBe("late");
    expect(passageRoleLabel(passageRoles(lateDay).get(lateDay[0].id), "late")).toBe("En retard");
  });

  it("passage ignoré ou encore à vérifier : jamais arrivée ni départ", () => {
    const ignored = passage("06:00", "present", { resolution: { action: "ignored", byName: "X", at: null } });
    const toCheck = passage("16:00", "to_check");
    const { arrival, departure } = arrivalDeparture([ignored, passage("07:20", "present"), toCheck]);
    expect(arrival?.time).toBe("07:20");
    expect(departure).toBeNull();
  });
});

describe("les deux fiches de présence en PDF", () => {
  it("personnel : N°, Numéro terminal, Arrivée, Départ, Statut ; plus d'État ni d'Origine", () => {
    const html = staffAttendancePdfSection([{ label: "Membres", value: 1 }], buildDaySheet([teacher], [passage("07:20", "present"), passage("15:30", "late")]).rows);
    for (const header of ["N°", "Numéro terminal", "Arrivée", "Départ", "Statut"]) expect(html).toContain(`<span class="cell-inner">${header}</span>`);
    expect(html).not.toContain("Numéro pour le terminal");
    expect(html).not.toContain(">État<");
    expect(html).not.toContain(">Origine<");
    expect(html).toContain(h("15 h 30"));
    expect(html).toContain("presence-pdf");
    expect(html).toContain("border: 1px solid #94a3b8");
  });

  it("hebdomadaire : chaque jour affiche arrivée / départ au lieu de « Présent »", () => {
    const student = (time: string, outcome: BiometricPassageRow["outcome"]) => passage(time, outcome, { personType: "student", personId: "s1" });
    expect(weeklyCellText(undefined, [student("07:55", "present"), student("15:30", "late")])).toBe(`${h("07 h 55")} / ${h("15 h 30")}`);
    expect(weeklyCellText(undefined, [student("07:55", "late")])).toBe(`${h("07 h 55")}${NBSP}R / —`);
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
    expect(section).toContain(`${h("07 h 55")} / ${h("15 h 30")}`);
    expect(section).not.toContain(">Présent<");
    expect(section).not.toContain('class="info-grid');
  });

  it("les deux fiches ne touchent pas la fonction commune des tableaux et restent en paysage pour la semaine", () => {
    const drawer = readFileSync(new URL("../../components/discipline/DisciplineAttendanceDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain('orientation: "landscape"');
    expect(drawer).toContain("weeklyAttendancePdfSections(");
  });
});

describe("passage marqué « départ » par le serveur", () => {
  it("arrivée « à vérifier » + départ normal : le départ affiche « Départ », jamais « En retard »", () => {
    const toCheck = passage("07:35", "to_check", { correctedLocalTime: "07:25" });
    const leaving = passage("15:30", "late", { flags: ["departure"] });
    const { arrival, departure } = arrivalDeparture([toCheck, leaving]);
    expect(arrival).toBeNull();
    expect(departure?.passage.id).toBe(leaving.id);
    expect(passageRoleLabel(passageRoles([toCheck, leaving]).get(leaving.id), "late")).toBe("Départ");
    const [row] = buildDaySheet([teacher], [toCheck, leaving]).rows;
    expect(row).toMatchObject({ state: "to_check", departure: "15:30" });
  });
});

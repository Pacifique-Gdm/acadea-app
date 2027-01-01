// Règle de l'arrivée (22/12/2026) : élèves, enseignants et administratifs. 1er passage = ARRIVÉE (seul lui décide
// du retard) ; les suivants sont des « passages en plus ». Départ reporté à 2027 (décision de Pacifique) : affiché nulle part.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AttendanceRecord } from "../../types";
import type { BiometricDeskPerson, BiometricPassageRow } from "../../services/provisioning";
import { buildDaySheet, dayArrival, firstPassagesOnly, passageRoleLabel, passageRoles } from "./presenceDesk";
import { applyRedText, plainCellText, staffArrivalText, staffAttendancePdfSection, staffStatusText, weeklyAttendancePdfSections, weeklyCellText, weeklyLegend } from "../../utils/attendancePdf";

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

  it("liste des passages : seulement le 1er passage de chaque personne par jour ; les suivants cachés (jamais supprimés)", () => {
    const morning = passage("07:20", "present");
    const noon = passage("12:00", "late");
    const evening = passage("15:30", "late");
    const other = passage("07:40", "late", { personId: "2" });
    const otherDay = passage("07:10", "present", { localDate: "2026-12-21" });
    const toCheck = passage("16:00", "to_check");
    const unknown = passage("08:00", "unknown_person", { personId: null, personType: null });
    const all = [evening, morning, noon, other, otherDay, toCheck, unknown];
    expect(firstPassagesOnly(all).map((item) => item.id)).toEqual([morning.id, other.id, otherDay.id, toCheck.id, unknown.id]);
    expect(all).toHaveLength(7);
    // Le compteur de l'onglet et la liste (téléphone et ordinateur) lisent la liste filtrée ; « À traiter » est inchangé.
    const desk = readFileSync(new URL("./PresenceDeskPage.tsx", import.meta.url), "utf8");
    expect(desk).toContain("const shownPassages = useMemo(() => firstPassagesOnly(passages), [passages]);");
    expect(desk).toContain("detail: `${shownPassages.length} aujourd'hui`");
    expect(desk.match(/shownPassages\.map\(/g)).toHaveLength(2);
    expect(desk).not.toMatch(/\{passages\.map\(/);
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
    expect(plainCellText(weeklyCellText(undefined, [student("07:55", "late")]))).toBe(`${h("07 h 55")}${NBSP}R`);
    const manual = { status: "absent", source: "manual" } as AttendanceRecord;
    expect(plainCellText(weeklyCellText(manual, undefined))).toBe("Absent (M)");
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

describe("rouge, « Absent » des jours passés, titre jamais seul (22/12/2026, sans départ)", () => {
  const student = (time: string, outcome: BiometricPassageRow["outcome"]) => passage(time, outcome, { personType: "student", personId: "s1" });
  const red = (text: string) => `<span class="presence-pdf-rouge">${text}</span>`;

  it("hebdomadaire : arrivée en retard en rouge avec R ; arrivée à l'heure jamais rouge ; aucun départ affiché", () => {
    expect(applyRedText(weeklyCellText(undefined, [student("07:55", "late"), student("15:30", "late")]))).toBe(red(`${h("07 h 55")}${NBSP}R`));
    expect(applyRedText(weeklyCellText(undefined, [student("07:20", "present"), student("15:30", "late")]))).toBe(h("07 h 20"));
  });

  it("hebdomadaire : « Absent » en rouge seulement si le serveur le dit (fin de sa vacation) ; sinon l'état, ou « — »", () => {
    expect(applyRedText(weeklyCellText(undefined, undefined, "absent"))).toBe(red("Absent"));
    for (const [state, text] of [["not_arrived", "Pas encore arrivé"], ["waiting", "En attente"], ["unknown_hours", "En attente"], ["to_verify", "À vérifier"], ["paused", "Vacances"], ["not_counted", "Pas compté"], ["no_class", "—"], ["present", "—"], [undefined, "—"]] as const) expect(weeklyCellText(undefined, undefined, state)).toBe(text);
    expect(applyRedText(weeklyCellText({ status: "absent", source: "manual" } as AttendanceRecord, undefined))).toBe(red("Absent (M)"));
    expect(applyRedText(weeklyCellText({ status: "late", source: "biometric" } as AttendanceRecord, undefined))).toBe(red("Retard"));
    expect(weeklyCellText({ status: "excused", source: "manual" } as AttendanceRecord, undefined, "absent")).toBe("Excusé (M)");
    const [section] = weeklyAttendancePdfSections({
      groups: [{ className: "1ère année primaire", option: "—", students: [{ id: "s1", name: "Élève Fictif" }] }],
      days: [
        { key: "2026-12-21", label: "Lundi 21/12" },
        { key: "2026-12-22", label: "Mardi 22/12" },
        { key: "2026-12-24", label: "Jeudi 24/12" },
      ],
      studentName: (pupil) => pupil.name,
      records: new Map(),
      passages: new Map(),
      stateOf: (_id, date) => (date === "2026-12-21" ? "absent" : undefined),
    });
    expect(section.match(/presence-pdf-rouge">Absent</g)).toHaveLength(1);
    expect(section.match(/cell-inner">—</g)).toHaveLength(2);
    expect(section).not.toMatch(/[\uE000\uE001]/);
    expect(section).toContain(weeklyLegend);
    expect(weeklyLegend).toContain("« Absent » en rouge");
    expect(weeklyLegend).not.toContain("départ");
  });

  it("hebdomadaire : « Présente », « Absente », « Excusée » pour une fille, au masculin pour un garçon ou un sexe inconnu ; aucun autre mot ne change (26/12/2026)", () => {
    const saved = (status: string, source: string) => ({ status, source }) as AttendanceRecord;
    for (const [gender, word] of [["F", "Absente"], ["M", "Absent"], [undefined, "Absent"], ["", "Absent"]] as const) {
      expect(applyRedText(weeklyCellText(undefined, undefined, "absent", gender))).toBe(red(word));
      expect(applyRedText(weeklyCellText(saved("absent", "manual"), undefined, undefined, gender))).toBe(red(`${word} (M)`));
      expect(applyRedText(weeklyCellText(saved("absent", "biometric"), undefined, undefined, gender))).toBe(red(word));
      expect(weeklyCellText(saved("present", "biometric"), undefined, "absent", gender)).toBe(gender === "F" ? "Présente" : "Présent");
      expect(weeklyCellText(saved("excused", "manual"), undefined, undefined, gender)).toBe(gender === "F" ? "Excusée (M)" : "Excusé (M)");
      expect(applyRedText(weeklyCellText(saved("late", "biometric"), undefined, undefined, gender))).toBe(red("Retard"));
      expect(weeklyCellText(undefined, undefined, "waiting", gender)).toBe("En attente");
    }
    const [section] = weeklyAttendancePdfSections({
      groups: [{ className: "1ère année primaire", option: "—", students: [{ id: "f", sexe: "F" as const }, { id: "g", sexe: "M" as const }] }],
      days: [{ key: "2026-12-21", label: "Lundi 21/12" }], studentName: (pupil) => pupil.id, records: new Map(), passages: new Map(), stateOf: () => "absent",
    });
    expect(section.match(/presence-pdf-rouge">Absente?</g)).toEqual(['presence-pdf-rouge">Absente<', 'presence-pdf-rouge">Absent<']);
  });

  it("personnel : arrivée en retard en rouge avec R ; « En retard » et « Absent » en rouge ; pas de colonne Départ", () => {
    const [late] = buildDaySheet([teacher], [passage("07:48", "late"), passage("16:05", "late")]).rows;
    expect(applyRedText(staffArrivalText(late))).toBe(red(`${h("07 h 48")}${NBSP}R`));
    expect(applyRedText(staffStatusText(late))).toBe(red("En retard"));
    const [absent] = buildDaySheet([teacher], []).rows;
    expect(applyRedText(staffStatusText(absent))).toBe(red("Absent"));
    const [onTime] = buildDaySheet([teacher], [passage("07:05", "present")]).rows;
    expect(staffArrivalText(onTime)).toBe(h("07 h 05"));
    const html = staffAttendancePdfSection([{ label: "Membres", value: 1 }], [late]);
    expect(html).toContain(red(`${h("07 h 48")}${NBSP}R`));
    expect(html).not.toContain(h("16 h 05"));
    expect(html).not.toContain("Départ");
    expect(html).toContain("color: #b91c1c");
  });

  // Pacifique, 31/12/2026 : aucun motif dans un PDF. À l'écran, le motif reste visible.
  it("personnel : une saisie manuelle est signalée dans le PDF, sans son motif", () => {
    const [row] = buildDaySheet([teacher], []).rows, manual = { reason: "opération du genou", byName: null };
    for (const [state, word] of [["present", "Présent"], ["absent", "Absent"]] as const) {
      const html = staffAttendancePdfSection([], [{ ...row, state, manual }]);
      expect(html).toContain(`${word} (manuelle)`);
      expect(html).not.toMatch(/opération|genou|motif/i);
    }
  });

  it("règle unique : une présence ou un passage passe avant « Absent » ; une pause efface absence et retard", () => {
    expect(weeklyCellText({ status: "present", source: "biometric" } as AttendanceRecord, undefined, "absent")).toBe("Présent");
    expect(weeklyCellText(undefined, [student("07:20", "present")], "absent")).toBe(h("07 h 20"));
    expect(weeklyCellText({ status: "absent", source: "manual" } as AttendanceRecord, undefined, "paused")).toBe("Vacances");
    expect(weeklyCellText({ status: "late", source: "biometric" } as AttendanceRecord, undefined, "paused")).toBe("Présent");
    expect(weeklyCellText(undefined, [student("07:55", "late")], "paused")).toBe(h("07 h 55"));
  });

  it("titre de classe : cadre « pdf-keep-together » qui réserve la place de l'en-tête et de la 1re ligne", () => {
    const [section] = weeklyAttendancePdfSections({
      groups: [{ className: "6ème Scientifique", option: "—", students: [{ id: "s1", name: "Élève Fictif" }] }],
      days: [{ key: "2026-12-21", label: "Lundi 21/12" }], studentName: (pupil) => pupil.name, records: new Map(), passages: new Map(),
    });
    expect(section).toMatch(/<div class="pdf-keep-together presence-pdf-title" style="padding-bottom:\d+px;margin-bottom:-\d+px"><h2>6ème Scientifique · 1 élève<\/h2><\/div>/);
  });

  it("écran : « Absent » et « Retard » en rouge (lisible en mode sombre par les réglages communs)", () => {
    const drawer = readFileSync(new URL("../../components/discipline/DisciplineAttendanceDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain('record.status === "absent" || record.status === "late" ? "bg-red-50 text-red-700" : "bg-mint/10 text-mint"');
  });
});

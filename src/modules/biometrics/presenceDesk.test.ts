// Lot 2 présence (maquettes P2a, P2b, P3 validées par Pacifique) : calculs de la fiche du jour et des passages à traiter.
import { describe, expect, it } from "vitest";
import type { BiometricDeskPerson, BiometricPassageRow } from "../../services/provisioning";
import { buildDaySheet, dayLateAfter, driftText, functionChoices, groupUnknownNumbers, lateRuleNote, outcomeLabel, passagesToCheck, schoolToday, schoolZoneLabel, shortClassName, unknownPassagesText } from "./presenceDesk";

const NBSP = String.fromCharCode(0xa0);
const person = (personId: string, name: string, extra: Partial<BiometricDeskPerson> = {}): BiometricDeskPerson => ({
  personType: "teacher", personId, name, terminalNumber: `PER${personId.padStart(6, "0")}`, fingerprintAt: null, cardAt: null, last: null, role: "teacher", jobTitle: null, gender: "M", ...extra,
});
let n = 0;
const passage = (personId: string | null, localTime: string, outcome: BiometricPassageRow["outcome"], extra: Partial<BiometricPassageRow> = {}): BiometricPassageRow => ({
  id: `bp__${++n}`, personNumber: personId ? `PER${personId.padStart(6, "0")}` : "1", personType: personId ? "teacher" : null, personId, localDate: "2026-12-18", localTime,
  occurredAt: `2026-12-18T${localTime}:00+01:00`, verification: "fingerprint", outcome, flags: [], lateAfter: "07:30", terminalId: "t1", terminalTime: null, clockDriftSeconds: 0, correctedLocalTime: null, resolution: null, ...extra,
});

// Journée d'exemple des maquettes : jeudi 18/12/2026, 9 membres (5 présents, 2 en retard, 1 à vérifier, 1 absent).
const people = [
  person("52", "Agent Fictif", { personType: "staff", role: null, jobTitle: "Sentinelle" }),
  person("1", "Administrateur Fictif", { personType: "staff", role: "school_admin" }),
  person("43", "Enseignant Fictif E"),
  person("6", "Secrétaire Fictif", { personType: "staff", role: "secretary" }),
  person("41", "Enseignante Fictive", { gender: "F" }),
  person("44", "Caissier Fictif", { personType: "staff", role: "cashier" }),
  person("40", "Enseignant Fictif"),
  person("53", "Agent de service Fictif", { personType: "staff", role: null, jobTitle: "Personnel de service" }),
  person("99", "Enseignant Fictif D", { terminalNumber: null }),
];
const staff = (id: string) => people.find((row) => row.personId === id)!.personType;
const day = [
  passage("52", "06:50", "present", { personType: staff("52"), verification: "card" }),
  passage("1", "07:00", "present", { personType: staff("1") }),
  passage("43", "07:05", "present", { verification: "card" }),
  passage("6", "07:10", "present", { personType: staff("6") }),
  passage("41", "07:30", "to_check", { correctedLocalTime: "07:20", clockDriftSeconds: 600, resolution: { action: "accepted", byName: "Secrétaire Fictif", at: "2026-12-18T07:05:00Z", acceptedLocalTime: "07:20", acceptedOutcome: "present" } }),
  passage("44", "07:25", "to_check", { personType: staff("44"), correctedLocalTime: "07:15", clockDriftSeconds: 600 }),
  passage("40", "07:45", "late"),
  passage("53", "07:50", "late", { personType: staff("53") }),
  // Deuxième passage du même membre plus tard dans la journée : le premier compte.
  passage("52", "12:30", "late", { personType: staff("52"), verification: "card" }),
];

describe("Fiche de présence du jour (P3)", () => {
  const { rows, totals } = buildDaySheet(people, day);

  it("les chiffres sont justes : 5 présents + 2 en retard + 1 à vérifier + 1 absent = 9 membres", () => {
    expect(totals).toEqual({ members: 9, present: 5, late: 2, toCheck: 1, absent: 1, notSchoolDay: 0 });
    expect(totals.present + totals.late + totals.toCheck + totals.absent + totals.notSchoolDay).toBe(totals.members);
  });

  it("un état par personne, dans l'ordre d'arrivée, absent à la fin", () => {
    expect(rows.map((row) => [row.person.name, row.state, row.time])).toEqual([
      ["Agent Fictif", "present", "06:50"], ["Administrateur Fictif", "present", "07:00"], ["Enseignant Fictif E", "present", "07:05"],
      ["Secrétaire Fictif", "present", "07:10"], ["Caissier Fictif", "to_check", "07:15"], ["Enseignante Fictive", "present", "07:20"],
      ["Enseignant Fictif", "late", "07:45"], ["Agent de service Fictif", "late", "07:50"], ["Enseignant Fictif D", "absent", null],
    ]);
  });

  it("l'origine dit qui a accepté l'heure, et l'heure du terminal avec son écart", () => {
    expect(rows.find((row) => row.person.personId === "41")?.origin).toBe("Empreinte · heure acceptée par Secrétaire Fictif");
    expect(rows.find((row) => row.person.personId === "44")?.origin).toBe(`Terminal 07${NBSP}h${NBSP}25, écart +10${NBSP}min`);
    expect(rows.find((row) => row.person.personId === "99")?.origin).toBe("Aucun passage");
  });

  it("un passage ignoré ne compte pas ; les passages d'élèves et les numéros inconnus sont laissés de côté", () => {
    const ignored = passage("40", "07:10", "present", { resolution: { action: "ignored", byName: "Administrateur Fictif", at: null } });
    const student = passage("7", "07:00", "present", { personType: "student" });
    const unknown = passage(null, "07:00", "unknown_person");
    const result = buildDaySheet(people, [...day, ignored, student, unknown]);
    expect(result.totals).toEqual(totals);
    expect(result.rows.find((row) => row.person.personId === "40")?.state).toBe("late");
  });

  it("heure limite lue sur les passages, choix de fonctions avec leurs nombres", () => {
    expect(dayLateAfter(day)).toBe("07:30");
    // H5 : chacun a sa propre heure ; des heures différentes ne sont jamais résumées par une seule.
    expect(dayLateAfter([...day, passage("50", "08:50", "present", { lateAfter: "09:00" })])).toBeNull();
    expect(lateRuleNote(passage("50", "08:50", "present", { flags: ["late_rule_missing"] }))).toBe("heure de travail pas encore réglée");
    expect(lateRuleNote(passage("7", "07:00", "present", { personType: "student", flags: ["late_rule_missing"] }))).toBe("");
    expect(functionChoices(people)).toEqual([
      { label: "Administrateur", count: 1 }, { label: "Caissier", count: 1 }, { label: "Enseignants", count: 4 },
      { label: "Personnel de service", count: 1 }, { label: "Secrétaire", count: 1 }, { label: "Sentinelle", count: 1 },
    ]);
  });
});

describe("Passages à traiter (P2a, P2b)", () => {
  it("numéros inconnus regroupés sur plusieurs jours, passages déjà traités exclus", () => {
    const pending = [
      passage(null, "07:00", "unknown_person", { personNumber: "88", localDate: "2026-12-14" }),
      passage(null, "07:05", "unknown_person", { personNumber: "88", localDate: "2026-12-15" }),
      passage(null, "07:05", "unknown_person", { personNumber: "1", localDate: "2026-12-15" }),
      passage(null, "07:05", "unknown_person", { personNumber: "88", localDate: "2026-12-16", resolution: { action: "ignored", byName: null, at: null } }),
    ];
    const groups = groupUnknownNumbers(pending);
    expect(groups.map((group) => [group.number, group.count])).toEqual([["1", 1], ["88", 2]]);
    expect(unknownPassagesText(groups[1])).toBe("2, du 14/12 au 15/12");
    expect(unknownPassagesText(groups[0])).toBe("1, le 15/12");
  });

  it("à vérifier : seulement les passages d'une personne connue, pas encore traités", () => {
    const toCheck = passage("44", "07:25", "to_check");
    const done = passage("41", "07:30", "to_check", { resolution: { action: "accepted", byName: "X", at: null } });
    const unknown = passage(null, "07:00", "unknown_person");
    expect(passagesToCheck([toCheck, done, unknown])).toEqual([toCheck]);
  });
});

describe("Textes", () => {
  it("Présent / Présente, Absent / Absente", () => {
    expect([outcomeLabel("present", "F"), outcomeLabel("present", "M"), outcomeLabel("absent", "F"), outcomeLabel("late")]).toEqual(["Présente", "Présent", "Absente", "En retard"]);
  });
  it("« Kinshasa (UTC+1) », jamais « Africa/Kinshasa »", () => {
    expect(schoolZoneLabel("Africa/Kinshasa")).toBe("Kinshasa (UTC+1)");
    expect(schoolZoneLabel(undefined)).toBe("Kinshasa (UTC+1)");
  });
  it("jour de l'école au fuseau de l'école", () => {
    expect(schoolToday("Africa/Kinshasa", new Date("2026-12-18T23:30:00Z"))).toBe("2026-12-19");
  });
  it("écart d'horloge et classe courte « 1ère Primaire »", () => {
    expect([driftText(-17), driftText(600), driftText(3600)]).toEqual([`−17${NBSP}s`, `+10${NBSP}min`, `+1${NBSP}h`]);
    expect([shortClassName("1ère année primaire"), shortClassName("2ème année primaire"), shortClassName("4ème Scientifique")]).toEqual(["1ère Primaire", "2ème Primaire", "4ème Scientifique"]);
  });
});

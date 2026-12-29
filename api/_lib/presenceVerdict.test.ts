// Verdict des présences (décisions définitives de Pacifique, 26/12/2026) : heures et textes. Le numéro de l'essai est celui du détail.
import { describe, expect, it } from "vitest";
import { arrivalTimeText, classTimeline, correctionText, familyVerdictText, longCuts, missingListText, outageSince, reminderText, studentVerdict, terminalBackText, terminalDown, terminalDownText, terminalSilent } from "./presenceVerdict.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15", SATURDAY = "2026-12-19"; // mardi, samedi
const morning = { id: "m", name: "1ère année primaire", vacation: "morning" }, evening = { id: "s", name: "1ère Humanité", vacation: "afternoon" };
const course = (startTime: string, endTime: string, extra: Row = {}) => ({ startTime, endTime, type: "course", active: true, vacation: "morning", dayScope: "weekdays", ...extra });
const PERIODS = [course("07:30", "09:45"), course("10:00", "12:30")];
const limits = { defaultLateAfter: "07:30" };
const line = (extra: Row = {}) => classTimeline({ schoolClass: morning, classes: [morning, evening], periods: PERIODS, settings: limits, pauses: [], blocks: [], date: DAY, ...extra } as never) as Row;

describe("Heure de la présence manuelle (3)", () => {
  it("3.1 — juste après la première récréation de la classe, lue dans « Périodes & tranches horaires »", () => {
    const recess = (startTime: string, endTime: string, extra: Row = {}) => course(startTime, endTime, { type: "recess", ...extra });
    expect(line({ periods: [...PERIODS, recess("11:30", "11:40"), recess("09:45", "10:05")] }).rollCallAt).toBe("10:05");
    // Récréation d'une autre vacation, « Pause », ou période retirée : pas celle de cette classe.
    expect(line({ periods: [...PERIODS, recess("15:00", "15:15", { vacation: "afternoon" }), course("09:00", "09:10", { type: "break" }), recess("08:00", "08:10", { active: false })] }).rollCallAt).toBe("10:00");
  });
  it("3.1 — récréation réglée comme heure réservée : pour toute l'école ou sa section, et ses jours seulement", () => {
    const block = (extra: Row = {}) => ({ id: "b", label: "Récréation", days: ["tuesday"], ranges: [{ startTime: "09:30", endTime: "09:50" }], ...extra });
    expect(line({ blocks: [block()] }).rollCallAt).toBe("09:50");
    for (const other of [{ section: "Secondaire" }, { days: ["monday"] }, { vacation: "afternoon" }, { label: "Prière" }]) expect(line({ blocks: [block(other)] }).rollCallAt).toBe("10:00");
  });
  it("3.2 — récréation inconnue ou horaire non défini : heure d'arrivée + 2 h 30", () => {
    expect(line().rollCallAt).toBe("10:00");
    expect(line({ periods: [] }).rollCallAt).toBe("10:00");
    expect(line({ periods: [], settings: { defaultLateAfter: "07:45" } }).rollCallAt).toBe("10:15");
  });
});

describe("Alerte de panne : jamais avant la récréation + 30 minutes (Pacifique, 29/12/2026)", () => {
  it("récréation réglée ; sinon début des cours + 3 h 30 ; sans horaire, limite de retard + 3 h 30 ; rien de connu : jamais", () => {
    expect(line({ periods: [...PERIODS, course("09:45", "10:05", { type: "recess" })] }).alertAt).toBe("10:35");
    expect([line().alertAt, line({ periods: [] }).alertAt, line({ periods: [], settings: { defaultLateAfter: "07:45" } }).alertAt]).toEqual(["11:30", "11:30", "11:45"]);
    expect([line({ periods: [], settings: undefined }).alertAt, line({ date: "2026-12-20" }).alertAt]).toEqual([null, null]);
  });
});

describe("Heure du verdict (5)", () => {
  it("5.1 — 40 minutes avant la fin du dernier cours de CHAQUE classe", () => {
    expect(line().verdictAt).toBe("11:50");
    expect(line({ schoolClass: evening, periods: [...PERIODS, course("13:00", "17:00", { vacation: "afternoon" })] }).verdictAt).toBe("16:20");
    expect(line({ date: SATURDAY, periods: [...PERIODS, course("07:30", "11:00", { dayScope: "saturday" })] }).verdictAt).toBe("10:20");
  });
  it("5.2 — école sans horaire défini : heure d'arrivée + 4 h 20", () => {
    expect(line({ periods: [] })).toMatchObject({ arrival: "07:30", verdictAt: "11:50", rollCallAt: "10:00" });
  });
  it("V6 (attend le oui) — ni horaire ni heure d'arrivée : aucune heure, donc aucun verdict", () => {
    expect(line({ periods: [], settings: undefined })).toMatchObject({ works: true, arrival: null, verdictAt: null, rollCallAt: null });
    // La limite du matin ne vaut pas pour une classe de l'après-midi sans horaire.
    expect(line({ schoolClass: evening, periods: [] }).verdictAt).toBeNull();
  });
  it("7.1, 7.2 et 7.3 — pause, jour sans cours, école fermée : aucune heure", () => {
    const none = { works: false, verdictAt: null, rollCallAt: null };
    expect(line({ pauses: [{ ranges: [{ section: "Primaire", from: DAY, to: DAY }] }] })).toMatchObject({ ...none, paused: true });
    expect(line({ settings: { ...limits, schoolDays: ["monday"] } })).toMatchObject(none);
    expect(line({ date: "2026-12-20" })).toMatchObject(none);
    expect(line({ pauses: [{ ranges: [{ section: null, from: DAY, to: DAY }] }] })).toMatchObject(none);
  });
  it("5.4 à 5.7 — présent, absent, dernier mot à la présence manuelle, « À vérifier »", () => {
    const verdict = (extra: Row) => studentVerdict({ works: true, passed: true, ...extra } as never);
    expect([verdict({ state: "present" }), verdict({ record: { status: "present", source: "manual" }, state: "to_verify" }), verdict({ record: { status: "late", source: "biometric" }, state: "present" })]).toEqual(["present", "present", "present"]);
    expect(verdict({ state: "absent" })).toBe("absent");
    expect(verdict({ record: { status: "absent", source: "manual" }, state: "present" })).toBe("absent");
    expect(verdict({ state: "to_verify" })).toBe("to_verify");
    expect([verdict({ state: "absent", passed: false }), verdict({ state: "absent", works: false }), verdict({ state: "unknown_hours" })]).toEqual(["pending", null, null]);
  });
  it("V5 — « Excusé » : aucun verdict annoncé", () => {
    expect(studentVerdict({ record: { status: "excused" }, state: "absent", works: true, passed: true } as never)).toBeNull();
  });
  it("V4 — silence : 45 minutes de cours, jamais la nuit ; version sans état régulier : jamais", () => {
    const m = 60_000, silent = (contact: number, now: number, stateAt: string | null = "2026-12-15T06:00:00Z") => terminalSilent({ stateAt, contactMs: contact * m } as never, [{ from: 100 * m, to: 200 * m }, { from: 230 * m, to: 400 * m }], now * m);
    expect([silent(110, 154), silent(110, 155), silent(1, 144), silent(1, 145), silent(190, 264), silent(190, 265), silent(1, 300, null)]).toEqual([false, true, false, true, false, true, false]);
  });
  it("V7 — seules les coupures d'au moins 15 minutes restent", () => { expect(longCuts([{ from: 0, to: 14 * 60_000 }, { from: 0, to: 15 * 60_000 }])).toEqual([{ from: 0, to: 15 * 60_000 }]); });
  it("V1 et V6 — textes de la correction et du rappel de l'heure", () => {
    expect(correctionText([{ firstName: "Mireille", sex: "F", verdict: "present" }] as never)).toBe("Correction — Mireille est présente aujourd'hui.");
    expect(arrivalTimeText(["1ère Primaire"])).toBe("L'heure d'arrivée n'est pas réglée pour 1ère Primaire. Réglez-la : sans elle, aucun verdict ni message aux parents.");
    expect(arrivalTimeText(["1", "2", "3", "4", "5", "6"])).toContain("pour 6 classes.");
  });
  it("V3 — deux listes séparées ; beaucoup d'élèves : le nombre, et l'écran donne la liste ; aucun nom sur l'écran verrouillé", () => {
    const group = (count: number) => [{ name: "1ère Primaire", total: 40, missing: Array.from({ length: count }, (_, index) => `FICTIF ${index}`) }];
    expect(missingListText(group(1), group(2))).toEqual({ body: "1 élève sans passage au terminal, à vérifier en classe. 1ère Primaire : FICTIF 0.\n2 élèves pas encore enregistrés au terminal (empreinte ou carte) : à enregistrer vite. 1ère Primaire : FICTIF 0, FICTIF 1.",
      pushBody: "1 élève sans passage au terminal. Vérifiez en classe. 2 élèves pas encore enregistrés au terminal (empreinte ou carte)." });
    expect(missingListText([], group(11)).body).toBe("11 élèves pas encore enregistrés au terminal (empreinte ou carte) : à enregistrer vite. La liste est dans « Empreintes et Cartes », « Pas encore enregistrés ».");
  });
  it("2.6 — en panne = le terminal ne répond pas depuis 15 minutes ; ni un silence, ni une horloge fausse", () => {
    const from = Date.parse("2026-12-15T07:00:00Z"), down = (state: string | null, minutes: number, downSince: string | null = "2026-12-15T07:00:00Z") => terminalDown({ state, downSince } as never, from + minutes * 60_000);
    expect(["unreachable", "ok", "clock-wrong", null].map((state) => down(state, 20))).toEqual([true, false, false, false]);
    expect([down("unreachable", 14), down("unreachable", 15), down("unreachable", 60, null)]).toEqual([false, true, false]);
  });
  it("message de panne : 40 minutes de cours sans réponse, ou 45 de silence complet ; sinon rien (29/12/2026)", () => {
    const m = 60_000, ranges = [{ from: 100 * m, to: 200 * m }, { from: 230 * m, to: 400 * m }], iso = (minute: number) => new Date(minute * m).toISOString();
    const since = (state: string, down: number | null, contact: number, now: number) => outageSince({ state, downSince: down === null ? null : iso(down), stateAt: iso(1), contactMs: contact * m } as never, ranges as never, now * m);
    expect([since("unreachable", 110, 149, 149), since("unreachable", 110, 150, 150), since("unreachable", 20, 139, 139), since("unreachable", 20, 140, 140)]).toEqual([null, 110 * m, null, 20 * m]);
    expect([since("unreachable", 190, 259, 259), since("unreachable", 190, 260, 260), since("ok", null, 110, 154), since("ok", null, 110, 155)]).toEqual([null, 190 * m, null, 110 * m]);
  });
});

describe("Textes", () => {
  it("panne du terminal : texte prudent, le même pour tous (Pacifique, 29/12/2026)", () => {
    expect(terminalDownText({ time: "08:10" })).toBe("Aucun passage reçu du terminal depuis 8 h 10 : à vérifier (coupure de courant ou de connexion possible).");
    expect(terminalDownText({ time: "17:30", date: "2026-12-14" } as never)).toBe("Aucun passage reçu du terminal depuis le 14/12/2026 à 17 h 30 : à vérifier (coupure de courant ou de connexion possible).");
  });
  it("2.8 — retour du terminal, avec l'heure seulement si elle est sûre", () => {
    expect([terminalBackText("10:12"), terminalBackText(null)]).toEqual(["Le terminal fonctionne de nouveau depuis 10 h 12.", "Le terminal fonctionne de nouveau."]);
  });
  it("6.3 — présence, avec l'heure d'arrivée ; à la main : sans heure", () => {
    expect(familyVerdictText([{ firstName: "Mireille", sex: "F", verdict: "present", time: "07:22" }])).toBe("Mireille est présente aujourd'hui (arrivée à 7 h 22).");
    expect(familyVerdictText([{ firstName: "Mireille", sex: "F", verdict: "present" }])).toBe("Mireille est présente aujourd'hui.");
  });
  it("6.4 — absence", () => { expect(familyVerdictText([{ firstName: "Mireille", sex: "F", verdict: "absent" }])).toBe("Mireille est absente aujourd'hui."); });
  it("6.5 — plusieurs enfants : un seul texte", () => {
    expect(familyVerdictText([{ firstName: "Mireille", sex: "F", verdict: "present", time: "07:22" }, { firstName: "Jonathan", sex: "M", verdict: "absent" }])).toBe("Mireille : présente · Jonathan : absent");
  });
  it("6.6 — féminin ou masculin selon le sexe ; jamais « aujourd'hui » le lendemain", () => {
    expect(familyVerdictText([{ firstName: "Jonathan", sex: "M", verdict: "present", time: "07:05" }])).toBe("Jonathan est présent aujourd'hui (arrivée à 7 h 05).");
    expect(familyVerdictText([{ firstName: "Alex", verdict: "absent" }])).toBe("Alex est absent(e) aujourd'hui.");
    expect(familyVerdictText([{ firstName: "Mireille", sex: "F", verdict: "absent" }], DAY as never)).toBe("Mireille était absente le 15/12/2026.");
  });
  it("4.1 et 5.8 — liste par classe dans l'application ; aucun nom sur l'écran verrouillé", () => {
    const classes = [{ name: "1ère Primaire", total: 3, missing: ["FICTIF Alex"] }, { name: "2ème Primaire", total: 2, missing: ["A", "B"] }];
    expect(missingListText(classes)).toEqual({ body: "3 élèves sans passage au terminal, à vérifier en classe. 1ère Primaire : FICTIF Alex ; 2ème Primaire : toute la classe (2 élèves).", pushBody: "3 élèves sans passage au terminal. Vérifiez en classe." });
    expect(reminderText([{ name: "1ère Primaire", total: 3, missing: ["FICTIF Alex"] }])).toEqual({ body: "1 élève « À vérifier » : faites la présence manuelle maintenant. 1ère Primaire : FICTIF Alex.", pushBody: "1 élève « À vérifier » : faites la présence manuelle maintenant." });
  });
});

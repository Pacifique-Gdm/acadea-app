// H1 à H3 et H6 (Pacifique, 25/12/2026) : limite de retard par vacation, heures de cours, contradictions dites aux deux directeurs.
import { describe, expect, it } from "vitest";
import { lateLimitReport, pickLateLimit, readAttendanceLimits } from "./attendanceLimits.js";
import { fullAttendanceSettings, sectionLimitedAttendanceSettings } from "./attendanceSettingsScope.js";
import { resolveArrivalRule } from "./biometricSync.js";
import { studentShift } from "./presenceDay.js";

type Row = Record<string, unknown>;
const at = (time: string) => ({ monday: { lateAfter: time } });
const year = { schoolId: "a", schoolYearId: "y" };
const period = (id: string, startTime: string, endTime: string, vacation: string) => ({ id, ...year, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const periods = [period("m", "07:30", "12:30", "morning"), period("s", "13:00", "17:00", "afternoon")];
const classes = [{ id: "p", ...year, name: "1ère année primaire", vacation: "morning" }, { id: "s", ...year, name: "1ère Humanité", vacation: "afternoon" }];
const monday = "2026-12-14";
const limit = (settings: Row, className: string) => (resolveArrivalRule({ schoolDays: ["monday"], ...settings } as never, { className, shift: studentShift({ schoolId: "a", yearId: "y", classes, periods, settings } as never, { ...year, className } as never, monday) } as never, "monday") as { lateAfter: string | null }).lateAfter;

describe("Limite de retard par vacation", () => {
  it("avant-midi et après-midi ont chacun leur limite ; la section, puis la classe, passent avant", () => {
    const vacationSchedule = { morning: at("07:45"), afternoon: at("13:15") };
    expect([limit({ vacationSchedule }, "1ère année primaire"), limit({ vacationSchedule }, "1ère Humanité")]).toEqual(["07:45", "13:15"]);
    expect(limit({ vacationSchedule, defaultSchedule: at("07:30") }, "1ère Humanité")).toBe("13:15");
    expect(limit({ vacationSchedule, sectionSchedule: { Secondaire: at("13:10") } }, "1ère Humanité")).toBe("13:10");
    expect(limit({ vacationSchedule, sectionSchedule: { Secondaire: at("13:10") }, classSchedule: { "1ère Humanité": at("13:05") } }, "1ère Humanité")).toBe("13:05");
  });
  it("une classe de l'après-midi n'est JAMAIS en retard à cause de la limite du matin, de l'école ou de sa section", () => {
    expect([limit({ defaultSchedule: at("07:30") }, "1ère année primaire"), limit({ defaultSchedule: at("07:30") }, "1ère Humanité")]).toEqual(["07:30", null]);
    expect(limit({ sectionSchedule: { Secondaire: at("07:30") }, vacationSchedule: { afternoon: at("13:15") } }, "1ère Humanité")).toBe("13:15");
    expect(limit({ defaultLateAfter: "07:30" }, "1ère Humanité")).toBeNull();
    // Heures de cours pas réglées : une limite d'avant midi reste celle du matin.
    expect(pickLateLimit({ defaultSchedule: at("07:30") }, { className: "x", day: "monday", shift: { vacation: "afternoon", start: null } } as never)).toMatchObject({ lateAfter: null, ignored: "07:30" });
    // Une limite juste avant le début des cours reste valable.
    expect(limit({ sectionSchedule: { Secondaire: at("12:50") } }, "1ère Humanité")).toBe("12:50");
  });
  it("ordre de Pacifique (02/01/2027) : classe, section, vacation, règle générale ; l'ancien format suit le même ordre", () => {
    const primary = "1ère année primaire", own = { className: primary, section: "Primaire", day: "monday", shift: { vacation: "morning", start: "07:30" } };
    const levels: [string, Row, Row][] = [
      ["class", { classSchedule: { [primary]: at("07:31") } }, { classLateAfter: { [primary]: "07:41" } }],
      ["section", { sectionSchedule: { Primaire: at("07:32") } }, { sectionLateAfter: { Primaire: "07:42" } }],
      ["vacation", { vacationSchedule: { morning: at("07:33") } }, {}],
      ["school", { defaultSchedule: at("07:34") }, { defaultLateAfter: "07:44" }],
    ];
    const pickFrom = (rows: [string, Row, Row][], format: (row: [string, Row, Row]) => Row) => pickLateLimit(Object.assign({}, ...rows.map(format)), own as never);
    levels.forEach(([source], index) => {
      const rest = levels.slice(index);
      // Un niveau sans heure passe au suivant ; les deux formats ensemble : le nouveau d'abord.
      expect(pickFrom(rest, (row) => row[1])).toMatchObject({ source, lateAfter: `07:3${index + 1}` });
      expect(pickFrom(rest, (row) => ({ ...row[2], ...row[1] }))).toMatchObject({ source, lateAfter: `07:3${index + 1}` });
    });
    // Ancienne heure de classe ou de section, règle générale du nouveau format : la plus précise gagne.
    expect(pickLateLimit({ classLateAfter: { [primary]: "07:41" }, sectionSchedule: { Primaire: at("07:32") }, defaultSchedule: at("07:34") }, own as never)).toMatchObject({ source: "class", lateAfter: "07:41" });
    expect(pickLateLimit({ sectionLateAfter: { Primaire: "07:42" }, vacationSchedule: { morning: at("07:33") }, defaultSchedule: at("07:34") }, own as never)).toMatchObject({ source: "section", lateAfter: "07:42" });
    expect(pickLateLimit({}, own as never)).toEqual({ lateAfter: null, source: null, ignored: null });
  });
  it("sans classe reconnue ni réglage par vacation : comme avant", () => {
    expect(limit({ defaultSchedule: at("07:30") }, "Classe inconnue")).toBe("07:30");
  });
});

describe("Contradictions et rappels", () => {
  const texts = (settings: Row, extra: Row = {}) => lateLimitReport({ classes, periods, settings: { schoolDays: ["monday"], ...settings }, ...extra } as never).issues as { type: string; who: string; text: string; classes: string[]; days: string[] }[];
  it("limite après la fin des cours, limite du matin pour l'après-midi, limite de classe bien trop tôt", () => {
    expect(texts({ defaultSchedule: at("18:00") }).map((item) => [item.type, item.who, item.classes])).toEqual([["after_end", "both", ["1ère année primaire"]], ["after_end", "both", ["1ère Humanité"]]]);
    expect(texts({ defaultSchedule: at("07:30") })).toEqual([{ type: "morning_limit", who: "both", classes: ["1ère Humanité"], days: ["monday"], text: expect.stringContaining("cours dès 13\u00a0h\u00a000") }]);
    expect(texts({ defaultSchedule: at("07:30"), classSchedule: { "1ère Humanité": at("07:30") } }).map((item) => item.type)).toEqual(["too_early"]);
    expect(texts({ vacationSchedule: { morning: at("07:45"), afternoon: at("13:15") } })).toEqual([]);
  });
  it("rien de réglé : rappel seulement si l'école est connectée, chacun le sien", () => {
    expect(texts({})).toEqual([]);
    expect(texts({}, { reminders: true }).map((item) => [item.type, item.who])).toEqual([["no_limit", "discipline"]]);
    expect(texts({ vacationSchedule: { morning: at("07:45"), afternoon: at("13:15") } }, { reminders: true, periods: [] }).map((item) => [item.type, item.who])).toEqual([["no_hours", "studies"]]);
  });
  it("lu par les deux directeurs, chacun ses sections ; refusé aux autres et à une autre école", async () => {
    const rows: Record<string, Row> = { "schools/a": { status: "active", educationLevels: ["Primaire", "Secondaire"] },
      "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire", "Secondaire"] }, "users/etudes": { role: "study_director", schoolId: "a", sectionIds: ["Primaire"] },
      "attendanceSettings/attendance-settings__a__y": { ...year, schoolDays: ["monday"], defaultSchedule: at("07:30") },
      ...Object.fromEntries(classes.map((item) => [`classes/${item.id}`, item])), ...Object.fromEntries(periods.map((item) => [`schedulePeriods/${item.id}`, item])) };
    const query = (name: string, filters: [string, unknown][]): unknown => ({ where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
      get: async () => ({ docs: Object.keys(rows).filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows[key][field] === value)).map((key) => ({ id: key.split("/")[1], data: () => rows[key] })) }) });
    const db = { doc: (path: string) => ({ get: async () => ({ exists: path in rows, data: () => rows[path] }) }), collection: (name: string) => query(name, []) };
    const read = (uid: string, role: string, schoolId = "a") => readAttendanceLimits({ db, caller: { uid, role, schoolId }, body: { schoolId: "a", schoolYearId: "y" } } as never) as Promise<{ classes: { id: string }[]; issues: { type: string }[] }>;
    const seen = await read("dd", "discipline_director");
    expect([seen.classes.map((item) => item.id), seen.issues.map((item) => item.type)]).toEqual([["p", "s"], ["morning_limit"]]);
    const studies = await read("etudes", "study_director");
    expect([studies.classes.map((item) => item.id), studies.issues]).toEqual([["p"], []]);
    for (const [uid, role, school] of [["etudes", "teacher", "a"], ["dd", "study_director", "a"], ["dd", "discipline_director", "b"]]) await expect(read(uid, role, school)).rejects.toMatchObject({ status: 403 });
  });
});

describe("Enregistrement de la limite par vacation", () => {
  const context = { id: "x", schoolId: "a", schoolYearId: "y", now: "n", uid: "dd" };
  it("compte de toute l'école : enregistrée et contrôlée ; compte limité à ses sections : jamais changée", () => {
    expect(fullAttendanceSettings({ schoolDays: ["monday"], vacationSchedule: { afternoon: at("13:15"), morning: {} } }, context)).toMatchObject({ vacationSchedule: { afternoon: at("13:15") } });
    expect(() => fullAttendanceSettings({ schoolDays: ["monday"], vacationSchedule: { night: at("20:00") } }, context)).toThrow();
    expect(sectionLimitedAttendanceSettings({ vacationSchedule: { afternoon: at("13:15") } }, { vacationSchedule: { afternoon: at("07:00") } }, ["Primaire"], context)).toMatchObject({ vacationSchedule: { afternoon: at("13:15") } });
  });
});

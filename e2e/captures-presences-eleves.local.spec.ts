import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { readAttendanceLimits } from "../api/_lib/attendanceLimits.js";
import { enrollmentId, readBiometricConnection, readBiometricOverview } from "../api/_lib/biometricSync.js";
import { arrivalTimeText, correctionText, familyVerdictText, missingListText, reminderText, terminalBackText, terminalDownText } from "../api/_lib/presenceVerdict.js";
import { readDepartures } from "../api/_lib/manualDeparture.js";
import { readStudentPresence } from "../api/_lib/studentPresence.js";

// 25/12/2026 (Pacifique) : présence des élèves et limite de retard par vacation. Écrans réels, VRAI code du serveur, base fictive.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = join(process.env.ACADEA_CAPTURES_DIR || "captures", "presences-eleves");
type Row = Record<string, unknown>;
const year = { schoolId: "a", schoolYearId: "y" };
const NOW = Date.parse("2026-12-17T14:00:00Z"); // jeudi, 15 h à Kinshasa : le matin est fini, l'après-midi continue
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`).toISOString();

const noms = ["Ilunga Kabeya Merveille", "Kasongo Mwamba David", "Mbuyi Tshibanda Grâce", "Ngalula Kapinga Ruth"];
const classes = [{ id: "p", ...year, name: "1ère année primaire", vacation: "morning", active: true }, { id: "m", ...year, name: "2ème année primaire", vacation: "morning", active: true }, { id: "s", ...year, name: "1ère Humanité Scientifique", section: "Secondaire", vacation: "afternoon", active: true }];
const students = classes.flatMap((schoolClass) => noms.slice(0, 3).map((nom, index) => ({ id: `${schoolClass.id}${index}`, ...year, nom: nom.split(" ")[0], postnom: nom.split(" ")[1], prenom: nom.split(" ")[2], matricule: `ACD-27-0${index}`, className: schoolClass.name, classId: schoolClass.id, section: schoolClass.section ?? "Primaire", sexe: index === 1 ? "M" : "F", status: "ACTIVE" })));
const attendance = [["p0", "2026-12-14", "present", "biometric"], ["p1", "2026-12-14", "late", "biometric"], ["p0", "2026-12-15", "present", "biometric"], ["p2", "2026-12-15", "absent", "manual"], ["p0", "2026-12-16", "present", "biometric"], ["p0", "2026-12-17", "present", "biometric"], ["s0", "2026-12-14", "present", "biometric"], ["s0", "2026-12-15", "late", "biometric"]]
  .map(([studentId, attendanceDate, status, source]) => ({ id: `${studentId}-${attendanceDate}`, ...year, studentId, attendanceDate, status, source, recordedAt: at(attendanceDate, "07:20") }));
const settings = { id: "r", ...year, schoolDays: ["monday", "tuesday", "wednesday", "thursday", "friday"], defaultSchedule: Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday"].map((day) => [day, { lateAfter: "07:45" }])), vacationSchedule: { afternoon: { monday: { lateAfter: "13:15" }, tuesday: { lateAfter: "18:00" } } } };
const passage = (date: string) => ({ id: date, ...year, terminalId: "t", personType: "student", personId: "p0", localDate: date, localTime: "07:20", outcome: "present", flags: [], receivedAt: at(date, "07:21") });
const rows: Record<string, Row> = {
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", name: "Directeur Fictif", sectionIds: ["Primaire", "Secondaire"] },
  ...Object.fromEntries(classes.map((item) => [`classes/${item.id}`, item])), ...Object.fromEntries(students.map((item) => [`students/${item.id}`, item])),
  ...Object.fromEntries(students.map((item) => [`biometricPersonNumbers/${enrollmentId("a", "student", item.id)}`, { kind: "enrollment", schoolId: "a", personType: "student", personId: item.id, firstCardAt: at("2026-12-10", "07:20") }])),
  "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "schedulePeriods/s": { ...year, startTime: "13:00", endTime: "17:00", type: "course", active: true, vacation: "afternoon", dayScope: "weekdays" },
  "attendanceSettings/attendance-settings__a__y": settings,
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: at("2026-12-17", "11:40"), firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } }, "biometricTerminalKeys/t": { schoolId: "a", terminalId: "t", status: "active" },
  // Mercredi : terminal injoignable le matin. Jeudi : tout reçu jusqu'à 11 h 40 seulement.
  "biometricTerminalCoverage/t": { terminalId: "t", schoolId: "a", state: "ok", covered: [{ from: "2026-12-10T06:00:00.000Z", to: at("2026-12-17", "11:40") }], unreachable: [{ from: at("2026-12-16", "07:00"), to: at("2026-12-16", "09:00") }] },
  "biometricPassages/1": passage("2026-12-14"), "biometricPassages/2": passage("2026-12-15"), "biometricPassages/3": passage("2026-12-16"), "biometricPassages/4": passage("2026-12-17"),
  "schoolPauses/n": { schoolId: "a", name: "Fête de l'école", ranges: [{ section: "Secondaire", from: "2026-12-16", to: "2026-12-16" }] },
};
const snap = (path: string) => ({ exists: path in rows, id: path.split("/").pop(), data: () => rows[path] });
const query = (name: string, filters: [string, unknown][]): unknown => ({
  where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
  limit: () => query(name, filters),
  get: async () => ({ docs: Object.keys(rows).filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows[key][field] === value)).map(snap) }),
});
const db = { doc: (path: string) => ({ path, get: async () => snap(path) }), collection: (name: string) => query(name, []) };
const ACTIONS = { "student-presence": readStudentPresence, "biometric-connection": readBiometricConnection, "biometric-overview": readBiometricOverview, "attendance-limits": readAttendanceLimits, "early-departures": readDepartures } as const;

async function open(page: Page, ecran: string, width: number, height: number, theme: string, nowMs = NOW, notifications: Row[] = [], role = "discipline_director") {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date(nowMs));
  await page.addInitScript((data) => { (window as unknown as { __donnees: unknown }).__donnees = data; }, { students, attendance, classes, settings, notifications });
  // Les vrais fichiers sont gardés ; seul l'appel au serveur est remplacé.
  for (const [file, name, input] of [["provisioning", "provisionSchoolAccount", "input"], ["attendanceSettingsScope", "callServer", "input"]]) await page.route((url) => url.pathname.endsWith(`/src/services/${file}.ts`), async (route) => {
    const response = await route.fetch(), source = await response.text();
    expect(source).toContain(`async function ${name}(`);
    await route.fulfill({ response, body: `${source.replace(`async function ${name}(`, `async function ${name}Serveur(`)}\nasync function ${name}(${input}) { const r = await fetch("/__serveur", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row & { action: keyof typeof ACTIONS };
    try { await route.fulfill({ json: await (ACTIONS[action] as (input: unknown) => Promise<unknown>)({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body, nowMs }) }); }
    catch (error) { await route.fulfill({ status: 500, json: { error: (error as Error).message } }); }
  });
  await page.goto(`/e2e/fixtures/presences-eleves.html?ecran=${ecran}&theme=${theme}&role=${role}`);
}
/** Lot C (26/12/2026) : « Limite de retard… » est justifié, même avec une classe au nom court ; la courte ligne « classe · jours » reste à gauche. */
const justified = async (page: Page) => {
  const align = (which: string) => page.locator(`[data-late-limit-alerts] .acadea-notice__text > p:${which}`).evaluateAll((items) => [...new Set(items.map((item) => getComputedStyle(item).textAlign))]);
  expect(await align("first-child")).toEqual(["justify"]);
  expect(await align("last-child")).toEqual(["left"]);
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

for (const [width, height, theme] of [[320, 780, "clair"], [320, 780, "sombre"], [390, 844, "clair"], [768, 900, "clair"], [1440, 900, "clair"], [1440, 900, "sombre"]] as const) {
  test(`Présence des élèves, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "semaine", width, height, theme);
    // Jeudi : les classes du matin attendent les données du terminal, celle de l'après-midi n'a pas fini.
    await expect(page.locator('[data-etat-jour="waiting"]')).toHaveCount(5, { timeout: 60_000 });
    await expect(page.locator('[data-etat-jour="not_arrived"]')).toHaveCount(3);
    // Mercredi : 6 élèves du matin, dont un passé avant la coupure (présent) ; les 5 autres sont à vérifier.
    await expect(page.locator('[data-etat-jour="to_verify"]')).toHaveCount(5);
    await expect(page.locator('[data-etat-jour="paused"]')).toHaveCount(3);
    await expect(page.locator("[data-presence-en-attente]")).toBeVisible();
    await expect(page.locator("[data-late-limit-alerts]")).toContainText("après la fin des cours");
    await justified(page);
    // 26/12/2026 (Pacifique) : « Présente », « Absente » pour une fille, au masculin pour un garçon ; le PDF dit le même mot.
    const words = await page.evaluate(() => [...document.querySelectorAll("[data-attendance-class] tbody tr")].flatMap((line) => [...line.querySelectorAll("td span")].map((el) => el.textContent?.trim() ?? "").filter((text) => /^(Absent|Présent|Excusé)e?$/.test(text)).map((text) => `${line.textContent?.includes("Féminin") ? "fille" : "garçon"} : ${text}`)));
    expect([...new Set(words)].sort()).toEqual(["fille : Absente", "fille : Présente", "garçon : Absent"]);
    await fits(page);
    await page.screenshot({ path: join(OUT, `semaine-${width}-${theme}.png`), fullPage: true });
    if (width < 768) {
      await page.evaluate(() => { for (const box of document.querySelectorAll<HTMLElement>("[data-attendance-class] .overflow-x-auto")) box.scrollLeft = 480; });
      await page.locator("[data-attendance-class]").first().screenshot({ path: join(OUT, `semaine-${width}-${theme}-jours.png`) });
    }
  });
  test(`Réglages de l'heure limite, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "reglages", width, height, theme);
    await expect(page.locator('[data-late-vacation="afternoon"]')).toContainText("Cours : 13", { timeout: 60_000 });
    await expect(page.locator("[data-late-limit-alerts]")).toContainText("Classe de l'après-midi");
    await justified(page);
    await fits(page);
    await page.screenshot({ path: join(OUT, `reglages-${width}-${theme}.png`), fullPage: true });
  });
}

test("PDF de la semaine : « Absente » pour une fille, « Absent » pour un garçon", async ({ page }) => {
  await open(page, "semaine", 1440, 900, "clair");
  await expect(page.locator("[data-attendance-class]").first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pupils) => {
    const file = "/src/utils/attendancePdf.ts", { weeklyAttendancePdfSections } = await import(/* @vite-ignore */ file);
    document.body.innerHTML = weeklyAttendancePdfSections({ groups: [{ className: "1ère année primaire", option: "—", students: pupils }], days: [{ key: "2026-12-14", label: "Lundi 14/12" }, { key: "2026-12-15", label: "Mardi 15/12" }], studentName: (pupil: { nom: string; postnom: string }) => `${pupil.nom} ${pupil.postnom}`,
      records: new Map([[`${pupils[0].id}__2026-12-15`, { status: "absent", source: "manual" }]]), passages: new Map(), stateOf: () => "absent" }).join("");
  }, students.slice(0, 3));
  await expect(page.locator(".presence-pdf-rouge")).toHaveText(["Absente", "Absente (M)", "Absent", "Absent", "Absente", "Absente"]);
  await page.screenshot({ path: join(OUT, "semaine-pdf.png"), fullPage: true });
});

// 26/12/2026, 5.7 et 5.8 : jeudi 12 h, le terminal ne répond plus depuis 8 h ; verdict passé (11 h 50), jamais « Absent ».
for (const [width, height, theme] of [[320, 780, "clair"], [390, 844, "clair"], [1440, 900, "clair"], [1440, 900, "sombre"]] as const) {
  test(`Terminal en panne au verdict, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    const before = rows["biometricTerminalCoverage/t"];
    rows["biometricTerminalCoverage/t"] = { ...before, state: "unreachable", stateAt: at("2026-12-17", "08:00"), downSince: at("2026-12-17", "08:00"), covered: [{ from: "2026-12-10T06:00:00.000Z", to: at("2026-12-17", "07:50") }] };
    try {
      await open(page, "semaine", width, height, theme, Date.parse(at("2026-12-17", "12:00")));
      const notice = page.locator("[data-presence-a-verifier]");
      await expect(notice).toContainText("5 élèves « À vérifier » aujourd'hui : faites la présence manuelle.", { timeout: 60_000 });
      await expect(page.locator("[data-presence-en-attente]")).toHaveCount(0);
      await fits(page);
      await page.screenshot({ path: join(OUT, `verdict-panne-${width}-${theme}.png`), fullPage: true });
      if (width < 768) {
        await page.evaluate(() => { for (const box of document.querySelectorAll<HTMLElement>("[data-attendance-class] .overflow-x-auto")) box.scrollLeft = 480; });
        await page.locator("[data-attendance-class]").first().screenshot({ path: join(OUT, `verdict-panne-${width}-${theme}-jours.png`) });
      }
    } finally { rows["biometricTerminalCoverage/t"] = before; }
  });
}

// Messages du tour des présences, avec les VRAIS textes du serveur (V1 à V8, 26/12/2026).
const many = [{ name: "1ère année primaire", total: 30, missing: Array.from({ length: 14 }, (_, index) => `Élève ${index}`) }], one = [{ name: "2ème année primaire", total: 3, missing: ["Ilunga Kabeya Merveille"] }];
const note = (event: string, time: string, title: string, body: string, extra: Row = {}) => ({ id: event + time, ...year, type: "attendance", event, title, body, createdAt: at("2026-12-17", time), read: false, ...extra });
const MESSAGES = {
  discipline_director: [note("terminal_down", "08:15", "Terminal à vérifier", terminalDownText({ time: "07:40" })), note("terminal_back", "10:12", "Terminal rétabli", terminalBackText("10:12")),
    note("roll_call_list", "10:00", "Élèves sans passage", missingListText(one, many as never).body, { unregistered: 14 }), note("roll_call_reminder", "11:50", "Présence manuelle à faire", reminderText(one).body), note("arrival_time_missing", "08:00", "Heure d'arrivée à régler", arrivalTimeText(["1ère Humanité Scientifique"]))],
  parent: [note("attendance_verdict", "11:50", "Présence", familyVerdictText([{ firstName: "Mireille", sex: "F", verdict: "present", time: "07:22" }])), note("attendance_verdict", "16:20", "Présence", familyVerdictText([{ firstName: "Jonathan", sex: "M", verdict: "absent" }])),
    note("attendance_verdict", "16:40", "Présence", correctionText([{ firstName: "Jonathan", sex: "M", verdict: "present" }]))],
};
for (const [width, height, theme] of [[320, 780, "clair"], [390, 844, "clair"], [1440, 900, "clair"], [1440, 900, "sombre"]] as const) {
  for (const role of ["discipline_director", "parent"] as const) test(`Messages des présences, ${role}, ${width}, ${theme}`, async ({ page }) => {
    await open(page, "messages", width, height, theme, NOW, MESSAGES[role], role);
    await expect(page.locator("article")).toHaveCount(MESSAGES[role].length, { timeout: 60_000 });
    for (const name of ["Régler l'heure d'arrivée", "Voir les élèves à enregistrer"]) await expect(page.getByRole("button", { name })).toHaveCount(role === "parent" ? 0 : 1);
    await fits(page);
    // Une heure n'est jamais coupée en fin de ligne (« 7 / h 22 ») : espaces insécables.
    expect(await page.locator("article").allTextContents()).not.toContainEqual(expect.stringMatching(/\d h \d{2}[).]/));
    await page.screenshot({ path: join(OUT, `messages-${role}-${width}-${theme}.png`), fullPage: true });
  });
  test(`Élèves pas encore enregistrés, ${width}, ${theme}`, async ({ page }) => {
    const paths = ["p1", "s2"].map((id) => `biometricPersonNumbers/${enrollmentId("a", "student", id)}`), before = paths.map((path) => rows[path]);
    paths.forEach((path) => { delete rows[path]; });
    try {
      await open(page, "enregistrer", width, height, theme);
      await expect(page.locator("select")).toContainText("Pas encore enregistrés (2)", { timeout: 60_000 });
      await expect(page.locator(width < 900 ? "[data-person-card]" : "[data-people-table] tbody tr")).toHaveCount(2);
      await fits(page);
      await page.screenshot({ path: join(OUT, `a-enregistrer-${width}-${theme}.png`), fullPage: true });
    } finally { paths.forEach((path, index) => { rows[path] = before[index]; }); }
  });
}

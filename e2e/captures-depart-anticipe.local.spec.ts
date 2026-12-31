import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readAttendanceLimits } from "../api/_lib/attendanceLimits.js";
import { readBiometricConnection, readBiometricOverview } from "../api/_lib/biometricSync.js";
import { sendTerminalDepartures } from "../api/_lib/departureNotices.js";
import { cancelManualDeparture, readDepartureReasons, readDepartures, recordManualDeparture } from "../api/_lib/manualDeparture.js";
import { readStudentPresence } from "../api/_lib/studentPresence.js";

// Départ anticipé (Pacifique, 26/12/2026) : écrans réels, VRAI code du serveur, base en mémoire fictive. Un rôle par essai.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = join(process.env.ACADEA_CAPTURES_DIR || "captures", "depart-anticipe");
type Row = Record<string, unknown>;
const DAY = "2026-12-17", NOW = Date.parse(`${DAY}T14:00:00Z`); // jeudi, 15 h à Kinshasa
const year = { schoolId: "a", schoolYearId: "y" }, NB = "\u00a0", A1040 = `Départ anticipé à 10${NB}h${NB}40`;
const classes = [{ id: "p", ...year, name: "1ère année primaire", vacation: "morning", active: true }];
const students = [["Ilunga", "Kabeya", "Merveille", "F"], ["Kasongo", "Mwamba", "David", "M"], ["Mbuyi", "Tshibanda", "Grâce", "F"], ["Ngalula", "Kapinga", "Ruth", "F"]]
  .map(([nom, postnom, prenom, sexe], index) => ({ id: `p${index}`, ...year, nom, postnom, prenom, sexe, matricule: `ACD-27-0${index}`, className: classes[0].name, classId: "p", section: "Primaire", status: "ACTIVE", parentId: index < 2 ? "famille" : undefined }));
const attendance = [["p0", "2026-12-16", "late", "biometric"], ["p0", DAY, "present", "biometric"], ["p1", DAY, "present", "manual"], ["p2", DAY, "late", "biometric"]]
  .map(([studentId, attendanceDate, status, source]) => ({ id: `${studentId}-${attendanceDate}`, ...year, studentId, attendanceDate, status, source, recordedAt: `${attendanceDate}T07:00:00Z` }));
const settings = { id: "r", ...year, schoolDays: ["monday", "tuesday", "wednesday", "thursday", "friday"], defaultLateAfter: "07:45" };
const passage = (personType: string, personId: string, date: string, localTime: string) => ({ [`biometricPassages/${personId}-${date}-${localTime}`]: { id: `${personId}-${date}-${localTime}`, ...year, terminalId: "t", personNumber: "1", personType, personId, localDate: date, localTime,
  occurredAt: `${date}T${localTime}`, receivedAt: `${date}T18:00:00Z`, outcome: "present", verification: "fingerprint", flags: [] } });
const account = (role: string, name: string, gender = "M", extra: Row = {}) => ({ role, name, gender, schoolId: "a", status: "active", ...extra });
const seed = (): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire"] },
  "users/dd": account("discipline_director", "Directeur Fictif", "M", { sectionIds: ["Primaire"] }), "users/admin": account("school_admin", "Kasongo Mwamba Alice", "F"), "users/sec": account("secretary", "Ngalula Kapinga Rose", "F"),
  "users/caisse": account("cashier", "Ilunga Tshibanda Paul"), "users/etudes": account("study_director", "Tshimanga Kabongo Marc"),
  "users/parent": account("parent", "Parent Fictif", "F", { parentId: "famille" }), "parents/famille": { schoolId: "a", studentIds: ["p0", "p1"] },
  "classes/p": classes[0], ...Object.fromEntries(students.map((item) => [`students/${item.id}`, item])), ...Object.fromEntries(attendance.map((item) => [`attendance/${item.id}`, item])),
  "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "attendanceSettings/attendance-settings__a__y": settings,
  "biometricTerminals/t": { schoolId: "a", name: "Entrée", status: "connected", lastSyncAt: `${DAY}T13:50:00Z`, firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } }, "biometricTerminalKeys/t": { schoolId: "a", terminalId: "t", status: "active" },
  "biometricTerminalCoverage/t": { terminalId: "t", schoolId: "a", state: "ok", covered: [{ from: "2026-12-10T06:00:00.000Z", to: `${DAY}T13:50:00.000Z` }], unreachable: [] },
  // Élève et caissier partis en avance, vus par le terminal ; Grâce repasse après la fin : ignoré.
  ...passage("student", "p0", "2026-12-16", "07:50"), ...passage("student", "p0", "2026-12-16", "11:05"), ...passage("student", "p0", DAY, "07:20"), ...passage("student", "p2", DAY, "07:52"), ...passage("student", "p2", DAY, "12:45"),
  ...passage("staff", "caisse", DAY, "07:25"), ...passage("staff", "caisse", DAY, "10:40"), ...passage("staff", "sec", DAY, "07:21"),
});
function fakeDb() {
  const rows = new Map(Object.entries(seed()));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]): unknown => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]), limit: () => query(name, filters), doc: () => doc(`${name}/auto-${rows.size}`),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), batch: () => ({ set: write, commit: async () => undefined }), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}
const ACTIONS = { "student-presence": readStudentPresence, "biometric-connection": readBiometricConnection, "attendance-limits": readAttendanceLimits, "biometric-overview": readBiometricOverview, "early-departures": readDepartures, "departure-reasons": readDepartureReasons, "cancel-manual-departure": cancelManualDeparture, "record-manual-departure": recordManualDeparture } as const;

/** Les demandes de l'application vont au vrai code du serveur, sur la base fictive. */
async function serve(page: Page, db: unknown, caller: unknown) {
  for (const [file, name] of [["provisioning", "provisionSchoolAccount"], ["attendanceSettingsScope", "callServer"]]) await page.route((url) => url.pathname.endsWith(`/src/services/${file}.ts`), async (route) => {
    const response = await route.fetch(), source = await response.text();
    expect(source).toContain(`async function ${name}(`);
    await route.fulfill({ response, body: `${source.replace(`async function ${name}(`, `async function ${name}Serveur(`)}\nasync function ${name}(input) { const r = await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row & { action: keyof typeof ACTIONS };
    try { await route.fulfill({ json: await (ACTIONS[action] as (input: unknown) => Promise<unknown>)({ db, caller, body, nowMs: NOW }) }); }
    catch (error) { const failure = error as { statusCode?: number; message: string }; await route.fulfill({ status: failure.statusCode ?? 500, json: { error: failure.message } }); }
  });
}

async function open(page: Page, role: "dd" | "admin" | "sec", ecran: string, width: number, height: number, theme: string) {
  const { db, rows } = fakeDb(), caller = { uid: role, schoolId: "a", role: (rows.get(`users/${role}`) as Row).role, name: (rows.get(`users/${role}`) as Row).name };
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript((data) => { (window as unknown as { __donnees: unknown }).__donnees = data; }, { students, attendance, classes, settings });
  await serve(page, db, caller);
  await page.goto(`/e2e/fixtures/${ecran}&theme=${theme}`);
  return rows;
}
async function check(page: Page, name: string) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  const seen = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, text: document.body.innerText,
    pales: [...document.querySelectorAll("h1, h2, h3, h4")].filter((title) => getComputedStyle(title).fontWeight !== "700").map((title) => title.textContent) }));
  expect(seen.pales, `${name} : titres sur la règle commune`).toEqual([]);
  expect(seen.over, `${name} : rien ne dépasse`).toBeLessThanOrEqual(0);
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|null|NaN|departure|terminal"|\d{4}-\d{2}-\d{2}/);
}

for (const [width, height, theme] of [[320, 780, "clair"], [320, 780, "sombre"], [390, 844, "clair"], [1440, 900, "clair"]] as const) {
  test(`D3, D4.1, D5.5, D6, D8.2 — Directeur de discipline, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    const rows = await open(page, "dd", "presences-eleves.html?ecran=semaine", width, height, theme), name = `directeur-discipline-${width}-${theme}`;
    // Le terminal seul : le départ d'hier ; le passage de 12 h 45 (après la fin) est ignoré.
    await expect(page.locator("[data-departs-anticipes] li")).toHaveCount(1, { timeout: 60_000 });
    await expect(page.locator("[data-departs-anticipes]")).toContainText(`Départ anticipé à 11${NB}h${NB}05`);
    await page.getByLabel("Choisir une classe").selectOption("p");
    const fields = page.locator("[data-presence-manuelle-champs]");
    await fields.getByLabel("Statut").selectOption("departure");
    // Ruth n'a pas de présence ce jour-là : pas de départ possible.
    await expect(page.getByLabel("Cocher Ngalula Kapinga Ruth")).toBeDisabled();
    await page.getByLabel("Cocher Ilunga Kabeya Merveille").check();
    await page.getByLabel("Cocher Kasongo Mwamba David").check();
    await fields.getByLabel("Motif").selectOption("Renvoyé pour frais");
    // 31/12/2026 : deux listes de même largeur ; une heure future est refusée.
    const heure = page.getByLabel("Heure", { exact: true }), minutes = page.getByLabel("Minutes", { exact: true });
    expect(Math.abs((await heure.boundingBox())!.width - (await minutes.boundingBox())!.width)).toBeLessThanOrEqual(1);
    await heure.selectOption("23");
    await page.locator("[data-presence-manuelle-enregistrer]").click();
    await expect(page.getByText("Choisissez une heure qui n'est pas dans le futur.")).toBeVisible();
    await heure.selectOption("10"); await minutes.selectOption("40");
    await expect(page.getByText("Choisissez une heure qui n'est pas dans le futur.")).toHaveCount(0);
    await page.locator("[data-depart-champs]").scrollIntoViewIfNeeded();
    await check(page, `${name}-2-saisie`);
    await fields.getByLabel("Motif").selectOption("Autre");
    await page.getByLabel("Écrire le motif").fill("Rendez-vous à l'hôpital avec sa tante");
    await page.getByLabel("Écrire le motif").scrollIntoViewIfNeeded();
    await check(page, `${name}-3-motif-autre`);
    await fields.getByLabel("Motif").selectOption("Renvoyé pour frais");
    await page.locator("[data-presence-manuelle-enregistrer]").click();
    await expect(page.locator("[data-presence-manuelle-message]")).toHaveText("2 départs enregistrés.");
    await expect(page.locator("[data-departs-anticipes] li")).toHaveCount(3);
    await expect(page.locator("[data-departs-anticipes]")).toContainText(`${A1040} (Renvoyé pour frais)`);
    await expect(page.locator("[data-departs-anticipes]")).toContainText(`${A1040} (Renvoyée pour frais)`);
    // D6 : l'état du jour ne change pas.
    await expect(page.locator("[data-attendance-class] [data-depart-anticipe]")).toHaveCount(3);
    await expect(page.locator("[data-attendance-class]").getByText("Retard", { exact: true })).toHaveCount(2);
    await check(page, `${name}-1-semaine`);
    if (width < 768) {
      await page.evaluate(() => { for (const box of document.querySelectorAll<HTMLElement>("[data-attendance-class] .overflow-x-auto")) box.scrollLeft = 480; });
      await page.locator("[data-attendance-class]").first().screenshot({ path: join(OUT, `${name}-1-semaine-jours.png`) });
    }
    expect(rows.get(`staffAttendance/departure__a__${DAY}__student__p0`)).toMatchObject({ time: "10:40", reason: "Renvoyé pour frais" });
  });
  for (const [role, label] of [["admin", "administrateur"], ["sec", "secretaire"]] as const) test(`D3.5, D4.2, D5.6, D8.4 — ${label}, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, role, "presences-personnel.html?ecran=fiche", width, height, theme);
    const name = `${label}-${width}-${theme}`, shown = page.locator("[data-depart-anticipe]").filter({ visible: true });
    await expect(shown).toHaveText([A1040], { timeout: 60_000 });
    await page.getByRole("button", { name: "Présence manuelle", exact: true }).click();
    await page.getByLabel("Statut").selectOption("departure");
    await expect(page.locator("label").filter({ hasText: "Tshimanga Kabongo Marc" }).getByRole("checkbox")).toBeDisabled();
    await page.locator("label").filter({ hasText: "Ngalula Kapinga Rose" }).getByRole("checkbox").check();
    await page.getByLabel(/^Motif/).selectOption("Autorisation");
    // 31/12/2026 : l'heure actuelle est proposée ; une heure future bloque l'enregistrement.
    await page.getByLabel("Heure", { exact: true }).selectOption("23");
    await expect(page.getByRole("button", { name: "Enregistrer", exact: true })).toBeDisabled();
    await page.getByLabel("Heure", { exact: true }).selectOption("11"); await page.getByLabel("Minutes", { exact: true }).selectOption("15");
    await check(page, `${name}-2-saisie`);
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(shown).toHaveCount(2);
    await expect(shown.filter({ hasText: `Départ anticipé à 11${NB}h${NB}15 (Autorisation)` })).toHaveCount(1);
    await expect(page.locator("[data-sheet-totals]")).toContainText("Départs anticipés");
    await check(page, `${name}-1-fiche`);
    // P8 : noté par erreur, retiré ; le départ vu par le terminal n'a pas de bouton.
    await expect(page.getByRole("button", { name: "Annuler ce départ" })).toHaveCount(1);
    const large = page.getByRole("button", { name: "Annuler ce départ" });
    expect(Math.abs((await large.boundingBox())!.width - (await large.locator("xpath=ancestor::li[1]").boundingBox())!.width)).toBeLessThanOrEqual(1);
    await large.click();
    await check(page, `${name}-3-annuler`);
    await page.getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(shown).toHaveText([A1040]);
  });
}

// 31/12/2026 (essai réel de Pacifique) : l'écran gardait « Présent » alors que l'élève était devenu absent.
for (const [width, height] of [[320, 780], [390, 844], [1440, 900]] as const) test(`Écran ancien : présences relues à l'ouverture de la classe, ${width}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((relu) => { (window as unknown as { __relu: unknown }).__relu = relu; }, attendance.filter((item) => item.attendanceDate === DAY).map((item) => item.studentId === "p0" ? { ...item, status: "absent" } : item));
  await open(page, "dd", "presences-eleves.html?ecran=semaine", width, height, "clair");
  await page.getByLabel("Choisir une classe").selectOption("p", { timeout: 60_000 });
  await page.locator("[data-presence-manuelle-champs]").getByLabel("Statut").selectOption("departure");
  const ligne = page.locator("[data-presence-manuelle-eleve]").filter({ hasText: "Ilunga Kabeya Merveille" });
  await expect(ligne).toContainText("Déjà marqué : Absent");
  await expect(ligne).toContainText("pas de départ possible");
  await expect(ligne.getByRole("checkbox")).toBeDisabled();
  await expect(page.getByLabel("Cocher Kasongo Mwamba David")).toBeEnabled();
  await check(page, `ecran-ancien-${width}`);
});

// Messages écrits par le vrai code du serveur : un départ d'hier et un membre du personnel vus par le terminal, deux enfants notés à la main.
for (const [width, height, theme] of [[320, 780, "clair"], [320, 780, "sombre"], [390, 844, "clair"], [1440, 900, "clair"]] as const) for (const [uid, label] of [["parent", "parent"], ["dd", "directeur-discipline"], ["admin", "administrateur"]] as const)
  test(`D5.1 à D5.6, P9 — messages, ${label}, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    const { db, rows } = fakeDb(), school = rows.get("schools/a");
    await sendTerminalDepartures({ db, schoolId: "a", school, schoolYearId: "y", nowMs: NOW, people: [{ personId: "p0", personType: "student", date: "2026-12-16" }, { personId: "caisse", personType: "staff", date: DAY }] } as never);
    await recordManualDeparture({ db, caller: { uid: "dd", schoolId: "a", role: "discipline_director", name: "Directeur Fictif" }, body: { schoolId: "a", date: DAY, personIds: ["p0", "p1"], time: "10:40", reason: "Renvoyé pour frais" }, nowMs: NOW + 60_000 } as never);
    const notifications = [...rows].filter(([key, row]) => key.startsWith("notifications/") && row.recipientUserId === uid).map(([, row]) => row);
    await mkdir(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime(new Date(NOW + 120_000));
    await page.addInitScript((data) => { (window as unknown as { __donnees: unknown }).__donnees = data; }, { user: { id: uid, ...rows.get(`users/${uid}`) }, notifications });
    await serve(page, db, { uid, schoolId: "a", role: (rows.get(`users/${uid}`) as Row).role, parentId: (rows.get(`users/${uid}`) as Row).parentId, name: uid });
    if (uid === "parent") await page.addInitScript(() => { const view = window as unknown as { __horsLigne: boolean }; view.__horsLigne = true; Object.defineProperty(navigator, "onLine", { configurable: true, get: () => !view.__horsLigne }); });
    await page.goto(`/e2e/fixtures/messages-depart.html?theme=${theme}`);
    // Le Directeur n'est pas prévenu des départs qu'il vient de noter ; un seul message pour les deux enfants du parent.
    await expect(page.locator("article")).toHaveCount(uid === "parent" ? 2 : 1, { timeout: 60_000 });
    // P9 : le motif n'est pas dans le message ; le parent le lit par le serveur, avec une connexion.
    expect(JSON.stringify(notifications)).not.toMatch(/Motif|frais/);
    if (uid === "parent") {
      await expect(page.locator("[data-motif-depart]")).toHaveText("Motif visible avec une connexion.");
      await check(page, `${label}-${width}-${theme}-5-message-sans-connexion`);
      await page.evaluate(() => { (window as unknown as { __horsLigne: boolean }).__horsLigne = false; window.dispatchEvent(new Event("online")); });
      await expect(page.locator("[data-motif-depart] p")).toHaveText(["Motif pour Merveille : Renvoyée pour frais.", "Motif pour David : Renvoyé pour frais."]);
      expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("frais");
    } else await expect(page.getByText(/Motif/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Voir les départs" })).toHaveCount(uid === "parent" ? 0 : 1);
    await check(page, `${label}-${width}-${theme}-4-message`);
    if (uid !== "parent") { await page.getByRole("button", { name: "Voir les départs" }).click(); await expect(page.locator("[data-liste-ouverte]")).toHaveCount(1); }
  });

test("D8.3, D8.4 — PDF de la semaine des élèves et fiche du personnel", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "admin", "presences-personnel.html?ecran=fiche", 1100, 780, "clair");
  await expect(page.locator("[data-depart-anticipe]").filter({ visible: true })).toHaveCount(1, { timeout: 60_000 });
  await page.evaluate(async ({ pupils, day }) => {
    const pdf = "/src/utils/attendancePdf.ts", { weeklyAttendancePdfSections, staffAttendancePdfSection } = await import(/* @vite-ignore */ pdf), desk = "/src/modules/biometrics/presenceDesk.ts", { buildStaffDaySheet } = await import(/* @vite-ignore */ desk);
    const ask = async (input: unknown) => (await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) })).json();
    const [overview, left] = await Promise.all([ask({ action: "biometric-overview", schoolId: "a", date: day, withStates: true }), ask({ action: "early-departures", schoolId: "a", dates: [day] })]);
    const sheet = buildStaffDaySheet(overview.people, overview.passages, { ...overview.presence, departures: left.departures[day] }, overview.timeZone);
    const days = ["14", "15", "16", "17", "18"].map((date, index) => ({ key: `2026-12-${date}`, label: `${["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi"][index]} ${date}/12` }));
    document.body.innerHTML = `<div class="acadea-pdf">${weeklyAttendancePdfSections({ groups: [{ className: "1ère année primaire", option: "—", students: pupils }], days, studentName: (pupil: { nom: string; postnom: string }) => `${pupil.nom} ${pupil.postnom}`,
      records: new Map(pupils.map((pupil) => [`${pupil.id}__${day}`, { status: "present", source: "manual" }])), passages: new Map(),
      departuresOf: (id: string, date: string) => date === day && id !== "p3" ? [{ time: "10:40", source: "manual", reason: id === "p1" ? "Parent venu le chercher" : null }] : undefined }).join("")}${staffAttendancePdfSection(sheet.tiles, sheet.rows)}</div>`;
  }, { pupils: students, day: DAY });
  await expect(page.locator(".presence-pdf-depart")).toHaveText([A1040, A1040, A1040]);
  await expect(page.locator(".acadea-pdf")).toContainText(`· ${A1040}`);
  await page.screenshot({ path: join(OUT, "pdf-semaine-et-personnel.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

// Règle de Pacifique (30/12/2026) : le motif d'une absence ou d'un départ n'est dans aucun PDF. Vrais boutons « PDF », vrai fichier relu page par page.
const FREE = "Rendez-vous hôpital avec sa tante";
const departure = (personType: string, personId: string, reason: string) => ({ [`staffAttendance/departure__a__${DAY}__${personType}__${personId}`]: { kind: "departure", ...year, departureDate: DAY, personType, personId, time: "10:40", reason, source: "manual", recordedAt: `${DAY}T10:00:00Z` } });
const REASONED: Record<string, Row> = {
  ...departure("student", "p0", "Malade"), ...departure("student", "p1", FREE), ...departure("staff", "sec", FREE),
  "staffAttendance/absence-p3": { kind: "student_absence", ...year, studentId: "p3", from: DAY, to: DAY, fromMonth: DAY.slice(0, 7), status: "validated", reason: "other", detail: "Consultation chez le cardiologue", source: "parent" },
  [`staffAttendance/manuel-etudes`]: { ...year, date: DAY, personId: "etudes", personType: "staff", status: "absent", reason: "Paludisme", source: "manual", recordedAt: `${DAY}T08:00:00Z`, recordedByName: "Kasongo Mwamba Alice" },
};
for (const [role, ecran, label, left] of [["dd", "presences-eleves.html?ecran=semaine", "semaine-eleves", 2], ["admin", "presences-personnel.html?ecran=fiche", "fiche-personnel", 1]] as const)
  test(`Aucun motif dans le PDF : ${label}`, async ({ page }) => {
    test.setTimeout(180_000);
    const rows = await open(page, role, ecran, 1440, 900, "clair");
    for (const [path, row] of Object.entries(REASONED)) rows.set(path, row);
    await page.reload();
    // À l'écran de l'école, le motif reste.
    await expect(page.locator("[data-depart-anticipe]").filter({ hasText: `${A1040} (${FREE})`, visible: true })).toHaveCount(1, { timeout: 60_000 });
    await page.getByRole("button", { name: "PDF" }).first().click();
    await expect(page.locator("[data-pdf-download]")).toHaveAttribute("href", /^blob:/, { timeout: 90_000 });
    const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector<HTMLAnchorElement>("[data-pdf-download]")!.href)).arrayBuffer())));
    const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, standardFontDataUrl: `${resolve("node_modules/pdfjs-dist/standard_fonts")}/` }).promise;
    let text = "";
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const sheet = await pdf.getPage(number), viewport = sheet.getViewport({ scale: 1.5 }), canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const words = (await sheet.getTextContent()).items.flatMap((item) => ("str" in item ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number }] : []));
      text += ` ${words.map((word) => word.text).join(" ")}`;
      // Semaine des élèves : le départ sur sa propre ligne, jamais collé à « Présente » ou « Retard ».
      if (role === "dd") for (const mark of words.filter((word) => word.text.includes("Départ"))) expect(words.filter((word) => /Présent|Retard/.test(word.text) && Math.abs(word.y - mark.y) < 4 && Math.abs(word.x - mark.x) < 90)).toEqual([]);
      await sheet.render({ canvasContext: canvas.getContext("2d") as never, viewport, canvas: canvas as never }).promise;
      await writeFile(join(OUT, `pdf-${label}-page-${number}.png`), canvas.toBuffer("image/png"));
    }
    text = text.replace(/\s+/g, " ");
    expect((text.match(/10 h 40/g) ?? []).length).toBeGreaterThanOrEqual(left);
    if (role === "dd") expect(text).toMatch(/Absence justifiée/);
    expect(text).not.toMatch(/Malade|Rendez-vous|hôpital|tante|cardiologue|Paludisme|Autre|Motif/i);
  });

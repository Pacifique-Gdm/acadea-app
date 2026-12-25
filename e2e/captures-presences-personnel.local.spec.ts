import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { readBiometricOverview } from "../api/_lib/biometricSync.js";
import { recordStaffManualAttendance } from "../api/_lib/staffManualAttendance.js";
import { readStaffSchedule, saveStaffSchedule } from "../api/_lib/staffSchedule.js";

// 25/12/2026 (Pacifique) : présences du personnel. Les écrans réels parlent au VRAI code du serveur, sur une base en mémoire fictive.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = join(process.env.ACADEA_CAPTURES_DIR || "captures", "presences-personnel");
const DAY = "2026-12-15", NOW = Date.parse(`${DAY}T17:30:00Z`); // mardi, 18 h 30 à Kinshasa
type Row = Record<string, unknown>;

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}
const year = { schoolId: "a", schoolYearId: "y" };
const period = (startTime: string, endTime: string, vacation: string) => ({ ...year, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const passage = (personId: string, localTime: string) => ({ id: personId, ...year, terminalId: "t", personNumber: "1", personType: "staff", personId, localDate: DAY, localTime, occurredAt: `${DAY}T${localTime}`, outcome: "present", verification: "fingerprint", flags: [] });
const account = (role: string, name: string, gender = "M") => ({ role, name, gender, schoolId: "a", status: "active" });
const seeded = () => fakeDb({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/admin": account("school_admin", "Kasongo Mwamba Alice", "F"), "users/sec": account("secretary", "Ngalula Kapinga Rose", "F"),
  "users/caisse": account("cashier", "Ilunga Tshibanda Paul"), "users/caisse2": account("cashier", "Mbuyi Kalala Jeanne", "F"), "users/etudes": account("study_director", "Tshimanga Kabongo Marc"),
  "personnelProfiles/garde": { personnelId: "garde", schoolId: "a", name: "Mutombo Banza Pierre", jobTitle: "Sentinelle" },
  "classes/p": { ...year, name: "1ère Primaire", section: "Primaire", vacation: "morning" }, "classes/s": { ...year, name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" },
  "schedulePeriods/m1": period("07:30", "12:30", "morning"), "schedulePeriods/a1": period("13:00", "17:00", "afternoon"),
  "biometricTerminals/t": { schoolId: "a", name: "Entrée", status: "connected", lastSyncAt: `${DAY}T17:20:00Z`, firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } },
  "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
  "biometricTerminalCoverage/t": { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: `${DAY}T17:20:00.000Z` }], unreachable: [], state: "ok" },
  "biometricPassages/1": passage("caisse", "07:55"), "biometricPassages/2": passage("sec", "07:41"), "biometricPassages/3": passage("garde", "18:05"),
});
const ACTIONS = { "staff-schedule": readStaffSchedule, "save-staff-schedule": saveStaffSchedule, "biometric-overview": readBiometricOverview, "record-staff-manual-attendance": recordStaffManualAttendance } as const;
const call = (db: unknown, action: keyof typeof ACTIONS, body: Row) => ACTIONS[action]({ db, caller: { uid: "admin", role: "school_admin", schoolId: "a" }, body: { schoolId: "a", ...body }, nowMs: NOW } as never) as Promise<unknown>;

/** Le vrai fichier est gardé ; seul l'appel au serveur est remplacé, erreurs comprises. */
async function open(page: Page, db: unknown, ecran: string, width: number, height: number, theme: string) {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date(NOW));
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch(), source = await response.text();
    expect(source).toContain("async function provisionSchoolAccount(");
    await route.fulfill({ response, body: `${source.replace("async function provisionSchoolAccount(", "async function provisionSchoolAccountServeur(")}\nasync function provisionSchoolAccount(input) { const r = await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) }); const p = await r.json(); if (!r.ok) throw new Error(p.error); return p; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row & { action: keyof typeof ACTIONS };
    try { await route.fulfill({ json: await call(db, action, body) }); }
    catch (error) { const failure = error as { statusCode?: number; message: string }; await route.fulfill({ status: failure.statusCode ?? 500, json: { error: failure.message } }); }
  });
  await page.goto(`/e2e/fixtures/presences-personnel.html?ecran=${ecran}&theme=${theme}`);
}
async function check(page: Page, name: string) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  const seen = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - window.innerWidth, text: document.body.innerText,
    pairs: [...document.querySelectorAll("[data-staff-schedule-editor] [data-button-bar], [data-staff-manual] [data-button-bar]")].map((bar) => [...bar.children].map((el) => el.getBoundingClientRect())).filter((items) => items.length === 2).map(([left, right]) => Math.abs(left.width - right.width) + Math.abs(left.top - right.top)) }));
  expect(seen.page, `${name} : rien ne dépasse`).toBeLessThanOrEqual(0);
  for (const pair of seen.pairs) expect(pair, `${name} : boutons 50/50`).toBeLessThanOrEqual(2);
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|null|NaN|full_day|own_hours|manual_only|school_admin|\d{4}-\d{2}-\d{2}/);
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const row = (page: Page, name: string) => page.locator("[data-schedule-row]").filter({ hasText: name });

for (const [width, height, theme] of [[320, 720, "clair"], [320, 720, "sombre"], [768, 1024, "clair"], [1440, 900, "clair"], [1440, 900, "sombre"]] as const) {
  test(`Horaires du personnel, ${width}, ${theme}`, async ({ page }) => {
    const { db, rows } = seeded(), name = `horaires-${width}-${theme}`;
    await open(page, db, "horaires", width, height, theme);
    await expect(page.getByText("Journée complète : 07 h 30 – 17 h 00")).toBeVisible({ timeout: 60_000 });
    await expect(row(page, "Sentinelle")).toContainText("Présence manuelle seulement");
    // Caissier : lundi à samedi, 08 h 00 à 15 h 00.
    await row(page, "Caissier").click();
    await page.getByLabel(/^Heures propres/).check();
    await page.getByLabel("Arrivée", { exact: true }).fill("08:00"); await page.getByLabel("Fin", { exact: true }).fill("15:00");
    await page.getByLabel("Jours choisis", { exact: true }).check(); await page.getByLabel("Samedi", { exact: true }).check();
    await check(page, `${name}-2-fonction`);
    await button(page, "Enregistrer").click();
    await expect(row(page, "Caissier")).toContainText("Lundi à samedi");
    // Exception d'une seule personne.
    await button(page, "Ajouter une exception").click();
    await page.getByRole("combobox").selectOption({ label: "Mbuyi Kalala Jeanne · Caissier" });
    await page.getByLabel(/^Heures propres/).check();
    await page.getByLabel("Arrivée", { exact: true }).fill("15:00"); await page.getByLabel("Fin", { exact: true }).fill("08:00");
    await button(page, "Enregistrer").click();
    await expect(page.getByText("L'heure de fin doit être après l'heure d'arrivée.")).toBeVisible();
    await page.getByLabel("Arrivée", { exact: true }).fill("07:30"); await page.getByLabel("Fin", { exact: true }).fill("12:30");
    // Le message part dès que l'heure est corrigée.
    await expect(page.getByText("L'heure de fin doit être après l'heure d'arrivée.")).toHaveCount(0);
    await check(page, `${name}-3-exception`);
    await button(page, "Enregistrer").click();
    await expect(row(page, "Caissier").first()).toContainText("2 personnes · 1 exception");
    await expect(row(page, "Mbuyi Kalala Jeanne")).toContainText("07 h 30 – 12 h 30");
    await check(page, `${name}-1-liste`);
    expect(rows.get("staffSchedules/a")).toMatchObject({ functions: { caissier: [{ mode: "own_hours", start: "08:00", end: "15:00", days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] }] }, people: { caisse2: [{ start: "07:30", end: "12:30" }] } });
    await row(page, "Mbuyi Kalala Jeanne").click();
    await button(page, "Retirer l'exception").click();
    await expect(page.getByText("Aucune exception : chacun suit l'horaire de sa fonction.")).toBeVisible();
  });

  test(`Fiche de présence, ${width}, ${theme}`, async ({ page }) => {
    const { db, rows } = seeded(), name = `fiche-${width}-${theme}`;
    await call(db, "save-staff-schedule", { functionName: "Caissier", rule: { mode: "own_hours", start: "08:00", end: "15:00" } });
    await open(page, db, "fiche", width, height, theme);
    await expect(page.getByText("À noter à la main").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Passage à 18 h 05, pour information").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("En retard").filter({ visible: true }).first()).toBeVisible();
    await check(page, `${name}-1`);
    await button(page, "Présence manuelle").click();
    await page.locator("label").filter({ hasText: "Mutombo Banza Pierre" }).getByRole("checkbox").check();
    await page.getByLabel("Statut").selectOption("present");
    await page.getByLabel(/^Motif/).selectOption("Oubli de pointer");
    await check(page, `${name}-2-manuelle`);
    await button(page, "Enregistrer").click();
    await expect(page.getByText("saisie par Kasongo Mwamba Alice").filter({ visible: true }).first()).toBeVisible();
    await check(page, `${name}-3-apres`);
    expect(rows.get(`staffAttendance/a__${DAY}__garde`)).toMatchObject({ status: "present", source: "manual" });
  });
}

for (const [width, height] of [[320, 720], [1440, 900]] as const) test(`Présence du personnel hors ligne, ${width}`, async ({ page }) => {
  await open(page, seeded().db, "hors-ligne", width, height, "clair");
  await page.getByLabel("Opération à préparer").selectOption("staff", { timeout: 60_000 });
  await page.getByLabel("Membre du personnel").selectOption({ label: "Ilunga Tshibanda Paul" });
  await page.getByLabel("Statut").selectOption("absent");
  await page.getByLabel("Motif obligatoire").fill("Malade");
  await page.screenshot({ path: join(OUT, `hors-ligne-${width}.png`), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

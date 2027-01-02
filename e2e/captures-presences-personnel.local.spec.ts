import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { readBiometricOverview } from "../api/_lib/biometricSync.js";
import { recordStaffManualAttendance } from "../api/_lib/staffManualAttendance.js";
import { readDepartures } from "../api/_lib/manualDeparture.js";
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
const ACTIONS = { "staff-schedule": readStaffSchedule, "save-staff-schedule": saveStaffSchedule, "biometric-overview": readBiometricOverview, "record-staff-manual-attendance": recordStaffManualAttendance, "early-departures": readDepartures } as const;
const call = (db: unknown, action: keyof typeof ACTIONS, body: Row, nowMs = NOW) => ACTIONS[action]({ db, caller: { uid: "admin", role: "school_admin", schoolId: "a" }, body: { schoolId: "a", ...body }, nowMs } as never) as Promise<unknown>;

/** Le vrai fichier est gardé ; seul l'appel au serveur est remplacé, erreurs comprises. */
async function open(page: Page, db: unknown, ecran: string, width: number, height: number, theme: string, nowMs = NOW) {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date(nowMs));
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch(), source = await response.text();
    expect(source).toContain("async function provisionSchoolAccount(");
    await route.fulfill({ response, body: `${source.replace("async function provisionSchoolAccount(", "async function provisionSchoolAccountServeur(")}\nasync function provisionSchoolAccount(input) { const r = await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) }); const p = await r.json(); if (!r.ok) throw new Error(p.error); return p; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row & { action: keyof typeof ACTIONS };
    try { await route.fulfill({ json: await call(db, action, body, nowMs) }); }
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

const JOBS = ["Sentinelle", "Vigile", "Gardien", "Gardienne", "Agent de sécurité", "Entretien", "Service", "Personnel de service", "Professeure de français", ""];
const ROLES = { school_admin: "Administrateur", secretary: "Secrétaire", cashier: "Caissier", discipline_director: "Directeur de discipline", study_director: "Directeur des études", pedagogical_advisor: "Conseiller pédagogique", orientation_advisor: "Conseiller d'orientation", prefect: "Préfet", librarian: "Bibliothécaire" };

/** Mesure : aucun mot coupé entre deux lignes, aucun nom de fonction sur deux lignes, rien hors de sa carte. */
async function measure(page: Page, label: string) {
  const faults = await page.evaluate(() => {
    const found: string[] = [], range = document.createRange();
    const lines = (node: Node, start: number, end: number) => { range.setStart(node, start); range.setEnd(node, end); return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size; };
    const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement?.closest("select, option"))
      for (const word of node.data.matchAll(/[\p{L}\p{N}]+/gu)) if (lines(node, word.index, word.index + word[0].length) > 1) found.push(`mot coupé : ${word[0]}`);
    for (const name of document.querySelectorAll("[data-schedule-name]")) {
      const text = document.createRange(); text.selectNodeContents(name);
      if (new Set([...text.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) found.push(`sur deux lignes : ${name.textContent}`);
    }
    for (const card of document.querySelectorAll("[data-schedule-row]")) {
      const box = card.getBoundingClientRect(); const text = document.createRange(); text.selectNodeContents(card);
      if ([...text.getClientRects()].some((rect) => rect.left < box.left || rect.right > box.right || rect.bottom > box.bottom + 1)) found.push(`hors de la carte : ${card.textContent}`);
    }
    return found;
  });
  expect(faults, label).toEqual([]);
}

/** Toutes les fonctions du code et des fiches, et la date du jour à l'heure de l'école (le jour change selon le fuseau). */
async function everyFunction(page: Page, width: number, height: number, theme: string) {
  const { db, rows } = seeded(), name = `horaires-${width}-${theme}-4-toutes-les-fonctions`;
  for (const key of [...rows.keys()]) if (key.startsWith("users/") || key.startsWith("personnelProfiles/")) rows.delete(key);
  rows.set("users/admin", account("school_admin", "Kasongo Mwamba Alice", "F"));
  for (const role of Object.keys(ROLES)) for (const rank of [1, 2]) rows.set(`users/${role}${rank}`, account(role, `Tshimanga Kabongo Marc ${rank}`));
  JOBS.forEach((jobTitle, index) => rows.set(`personnelProfiles/p${index}`, { personnelId: `p${index}`, schoolId: "a", name: `Mutombo Banza Pierre ${index}`, jobTitle }));
  await call(db, "save-staff-schedule", { personId: "study_director2", rule: { mode: "own_hours", start: "07:30", end: "12:30" } });
  rows.set("schools/a", { ...rows.get("schools/a"), timeZone: "Africa/Lubumbashi" });
  await open(page, db, "horaires", width, height, theme, Date.parse("2026-12-28T22:30:00Z"));
  await expect(page.locator("[data-schedule-today]")).toContainText("Aujourd'hui, mardi 29/12/2026", { timeout: 60_000 });
  for (const label of [...Object.values(ROLES), ...JOBS.filter(Boolean), "Autre fonction"]) await expect(page.locator("[data-schedule-row] [data-schedule-name]").getByText(label, { exact: true })).toHaveCount(1);
  await expect(page.getByText("2 personnes, dont 1 avec un horaire spécial")).toHaveCount(1);
  await measure(page, name);
  await check(page, name);
  for (const label of Object.values(ROLES)) {
    await page.locator("[data-schedule-row]").filter({ has: page.getByText(label, { exact: true }) }).first().click();
    await measure(page, `${name}, formulaire ${label}`);
    await button(page, "Annuler").click();
  }
}

for (const [width, height, theme] of [[320, 720, "clair"], [320, 720, "sombre"], [390, 844, "clair"], [768, 1024, "clair"], [1440, 900, "clair"], [1440, 900, "sombre"]] as const) {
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
    // Horaire spécial d'une seule personne.
    await button(page, "Ajouter un horaire spécial").click();
    await page.getByRole("combobox").selectOption({ label: "Mbuyi Kalala Jeanne · Caissier" });
    await page.getByLabel(/^Heures propres/).check();
    await page.getByLabel("Arrivée", { exact: true }).fill("15:00"); await page.getByLabel("Fin", { exact: true }).fill("08:00");
    await button(page, "Enregistrer").click();
    await expect(page.getByText("L'heure de fin doit être après l'heure d'arrivée.")).toBeVisible();
    await page.getByLabel("Arrivée", { exact: true }).fill("07:30"); await page.getByLabel("Fin", { exact: true }).fill("12:30");
    // Le message part dès que l'heure est corrigée.
    await expect(page.getByText("L'heure de fin doit être après l'heure d'arrivée.")).toHaveCount(0);
    await check(page, `${name}-3-horaire-special`);
    await button(page, "Enregistrer").click();
    await expect(row(page, "Caissier").first()).toContainText("2 personnes, dont 1 avec un horaire spécial");
    await expect(row(page, "Mbuyi Kalala Jeanne")).toContainText("07 h 30 – 12 h 30");
    await measure(page, `${name}-1-liste`);
    await check(page, `${name}-1-liste`);
    expect(rows.get("staffSchedules/a")).toMatchObject({ functions: { caissier: [{ mode: "own_hours", start: "08:00", end: "15:00", days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] }] }, people: { caisse2: [{ start: "07:30", end: "12:30" }] } });
    await row(page, "Mbuyi Kalala Jeanne").click();
    await button(page, "Retirer l'horaire spécial").click();
    await expect(page.getByText("Aucun horaire spécial : chacun suit l'horaire de sa fonction.")).toBeVisible();
  });

  test(`Horaires du personnel, tous les noms de fonctions, ${width}, ${theme}`, async ({ page }) => await everyFunction(page, width, height, theme));

  test(`Fiche de présence, ${width}, ${theme}`, async ({ page }) => {
    const { db, rows } = seeded(), name = `fiche-${width}-${theme}`;
    await call(db, "save-staff-schedule", { functionName: "Caissier", rule: { mode: "own_hours", start: "08:00", end: "15:00" } });
    await open(page, db, "fiche", width, height, theme);
    await expect(page.getByText("À noter à la main").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Passage à 18 h 05, pour information").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("En retard").filter({ visible: true }).first()).toBeVisible();
    await check(page, `${name}-1`);
    // 26/12/2026 (Pacifique) : « sans matricule » qui passe à la ligne garde l'interligne de son petit texte.
    if (width === 320) {
      const steps = await page.locator("[data-sheet-list] small").filter({ hasText: "sans matricule" }).evaluateAll((items) => items.map((item) => {
        const words = document.createRange(); words.selectNodeContents(item);
        const tops = [...new Set([...words.getClientRects()].map((rect) => Math.round(rect.top)))];
        return { height: Math.round(item.getBoundingClientRect().height), lines: tops.length, step: tops.length > 1 ? tops[1] - tops[0] : 0 };
      }));
      expect(steps.some((item) => item.lines > 1), JSON.stringify(steps)).toBe(true);
      for (const item of steps) expect(item.height, JSON.stringify(item)).toBe(item.lines * 16);
      await page.locator("[data-sheet-list]").screenshot({ path: join(OUT, `${name}-1-sans-matricule.png`) });
    }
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

// Alertes du terminal (règle 6, 25/12/2026) : message simple pour l'école, tableau vert ou rouge pour le Super admin.
const COVER = { terminalId: "t", schoolId: "a", covered: [], unreachable: [] };
const ALERTS: [string, Row, Row, RegExp][] = [
  ["injoignable", {}, { state: "unreachable" }, /Le terminal « Entrée » ne répond pas\. Vérifiez/],
  ["mot-de-passe", {}, { state: "password-refused" }, /refuse le mot de passe d'Acadéa Sync\. Prévenez/],
  ["horloge", {}, { state: "clock-wrong" }, /n'est pas à l'heure\. Réglez/],
  ["muet", { lastSyncAt: "2026-12-14T07:00:00Z" }, { state: "ok" }, /n'a rien envoyé depuis le/],
];
for (const [width, height] of [[320, 720], [390, 844], [1440, 900]] as const) {
  for (const [name, terminal, coverage, text] of ALERTS) test(`Alerte du terminal, ${name}, ${width}`, async ({ page }) => {
    const { db, rows } = seeded(), morning = Date.parse(`${DAY}T09:00:00Z`);
    rows.set("biometricTerminals/t", { ...rows.get("biometricTerminals/t"), lastSyncAt: `${DAY}T08:55:00Z`, ...terminal });
    rows.set("biometricTerminalCoverage/t", { ...COVER, ...coverage });
    await open(page, db, "fiche", width, height, "clair", morning);
    await expect(page.locator("[data-terminal-alerte]")).toHaveCount(1, { timeout: 60_000 });
    await expect(page.locator("[data-terminal-alerte]")).toHaveText(text);
    await check(page, `alerte-${name}-${width}`);
  });
  test(`Alerte du terminal, jamais la nuit, ${width}`, async ({ page }) => {
    const { db, rows } = seeded();
    rows.set("biometricTerminalCoverage/t", { ...COVER, state: "unreachable" });
    await open(page, db, "fiche", width, height, "clair", Date.parse(`${DAY}T22:00:00Z`));
    await expect(page.locator("[data-sheet-totals]")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("[data-terminal-alerte]")).toHaveCount(0);
  });
  test(`Super admin, terminaux en vert ou en rouge, ${width}`, async ({ page }) => {
    await open(page, seeded().db, "terminaux", width, height, "clair", Date.parse(`${DAY}T09:00:00Z`));
    await expect(page.getByText("2 en rouge")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("1 en vert")).toBeVisible();
    await expect(page.getByText(/orange/i)).toHaveCount(0);
    await check(page, `super-admin-terminaux-${width}`);
  });
}

// Décision de Pacifique (31/12/2026) : aucun motif dans le PDF des présences ; à l'écran, l'Administrateur le voit toujours.
test("PDF « Présence du personnel » : le vrai fichier, sans motif", async ({ page }) => {
  test.setTimeout(180_000);
  const { db } = seeded();
  await call(db, "save-staff-schedule", { functionName: "Caissier", rule: { mode: "own_hours", start: "08:00", end: "15:00" } });
  await open(page, db, "fiche", 1440, 900, "clair");
  await button(page, "Présence manuelle").click({ timeout: 60_000 });
  await page.locator("label").filter({ hasText: "Mutombo Banza Pierre" }).getByRole("checkbox").check();
  await page.getByLabel("Statut").selectOption("present");
  await page.getByLabel(/^Motif/).selectOption("Oubli de pointer");
  await button(page, "Enregistrer").click();
  await expect(page.getByText(/Oubli de pointer/).filter({ visible: true }).first()).toBeVisible();
  // Ce qui est donné à fabriquer : le tableau du PDF, lu pendant sa préparation.
  await page.evaluate(() => { const seen = ((window as unknown as { __pdf: string[] }).__pdf = []) as string[]; new MutationObserver(() => { const text = document.querySelector(".acadea-pdf")?.textContent; if (text) seen.push(text); }).observe(document.body, { childList: true, subtree: true }); });
  await page.locator("[data-pdf-du-jour]").click();
  const link = page.locator(".acadea-pdf-viewer [data-pdf-download]");
  await expect(link).toHaveAttribute("href", /^blob:/, { timeout: 90_000 });
  const texts = await page.evaluate(() => (window as unknown as { __pdf: string[] }).__pdf);
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) expect(text).not.toMatch(/oubli|motif/i);
  expect(texts.at(-1)).toContain("(manuelle)");
  const bytes = await link.evaluate(async (el: HTMLAnchorElement) => [...new Uint8Array(await (await fetch(el.href)).arrayBuffer())]);
  await writeFile(join(OUT, "presence-personnel.pdf"), Buffer.from(bytes));
});

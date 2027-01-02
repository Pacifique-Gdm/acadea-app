import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readStaffSchedule, saveStaffSchedule } from "../api/_lib/staffSchedule.js";
import { outilBarres } from "./support/controleBarres";
import { releverMouvements, suivreBoutons } from "./support/mouvements";

// 01/01/2027 : l'horloge d'Android est remplacée par deux listes « Heure » et « Minutes » dans 7 écrans, et toutes les dates
// s'écrivent « jj/mm/aaaa ». Composants réels, données fictives.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = join(process.env.ACADEA_CAPTURES_DIR || "captures", "horloge-deux-listes");
test.describe.configure({ timeout: 120_000 });
type Row = Record<string, unknown>;
const ALL_MINUTES = ["", ...Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"))];

const group = (root: Page | Locator, name: string, rank = 0) => root.getByRole("group", { name, exact: true }).nth(rank);
const hour = (box: Locator) => box.getByLabel("Heure", { exact: true });
const minutes = (box: Locator) => box.getByLabel("Minutes", { exact: true });
async function shows(box: Locator, h: string, m: string) { await expect(hour(box)).toHaveValue(h); await expect(minutes(box)).toHaveValue(m); }
async function choose(box: Locator, time: string) { await hour(box).selectOption(time.slice(0, 2)); await minutes(box).selectOption(time.slice(3)); await shows(box, time.slice(0, 2), time.slice(3)); }
/** Heure absente : « -- » des deux côtés, toutes les minutes proposées, et une moitié d'heure est signalée. */
async function startsEmpty(box: Locator) {
  await shows(box, "", "");
  expect(await minutes(box).locator("option").evaluateAll((items) => items.map((item) => (item as HTMLOptionElement).value))).toEqual(ALL_MINUTES);
  await expect(hour(box).locator("option")).toHaveCount(25);
  await hour(box).selectOption("08");
  await expect(box.getByText("Choisissez aussi les minutes.")).toBeVisible();
  await shows(box, "08", "");
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __enregistre: Row[] }).__enregistre);

async function open(page: Page, ecran: string, width: number, height: number, theme: string, more = "") {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.goto(`/e2e/fixtures/horloge-deux-listes.html?ecran=${ecran}&theme=${theme}${more}`);
}
/** La mesure de « boutons-stables » sur ces écrans : listes d'heure et bouton sur deux lignes. */
const bars = (page: Page) => page.evaluate(`(() => { window.__espace ||= { origin: () => "" }; (${outilBarres.toString()})(); return window.__barres().defauts.filter((item) => /Heure \\| Minutes|Enregistrer les vacations/.test(item.texte)).map((item) => [item.sorte, item.texte, item.detail].join(" : ")); })()`) as Promise<string[]>;
async function check(page: Page, name: string, target?: Locator, hours = true) {
  await target?.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  const seen = await page.evaluate(() => {
    const groups = [...document.querySelectorAll("[data-heure-minutes]")].filter((item) => item.getBoundingClientRect().width > 0);
    return { clocks: document.querySelectorAll('input[type="time"]').length, groups: groups.length, dates: document.querySelectorAll('input[type="date"]').length,
      wide: groups.map((item) => item.querySelector("select")!.getBoundingClientRect().width).filter((width) => width > 105 || width < 72), over: document.documentElement.scrollWidth - innerWidth, text: document.body.innerText,
      wrong: groups.flatMap((item) => { const [left, right] = [...item.querySelectorAll("select")].map((list) => list.getBoundingClientRect());
        return left!.width < 56 || Math.abs(left!.width - right!.width) > 1 || Math.abs(left!.top - right!.top) > 1 || left!.left < 0 || right!.right > innerWidth ? [`${item.getAttribute("aria-label")} ${left!.width} ${right!.width} ${right!.right}`] : []; }) };
  });
  expect(seen.clocks, `${name} : plus d'horloge`).toBe(0);
  if (hours) expect(seen.groups, `${name} : deux listes`).toBeGreaterThan(0);
  expect(seen.dates, `${name} : jamais le champ de date du navigateur`).toBe(0);
  // Tablette et ordinateur : 6,5 rem au plus (104 px), 4,5 rem au moins.
  if (page.viewportSize()!.width >= 640) expect(seen.wide, `${name} : largeur des listes d'heure`).toEqual([]);
  expect(seen.wrong, `${name} : listes de même largeur, dans l'écran`).toEqual([]);
  expect(seen.over, `${name} : rien ne dépasse`).toBeLessThanOrEqual(0);
  expect(await bars(page), `${name} : barres de boutons`).toEqual([]);
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|null|NaN|lateAfter|own_hours|TIME_RANGE|\d{4}-\d{2}-\d{2}/);
}
/** Une fonction de l'application répond sur place : sans serveur, et ce qui lui est envoyé est gardé pour l'essai. */
async function answer(page: Page, file: string, name: string, body: string) {
  await page.route((url) => url.pathname.endsWith(`/src/services/${file}.ts`), async (route) => {
    const response = await route.fetch(), source = await response.text(), start = `export async function ${name}(`;
    expect(source).toContain(start);
    await route.fulfill({ response, body: `${source.replace(start, `async function ${name}Reel(`)}\nexport async function ${name}(...sent) { ${body} }` });
  });
}
/** La date entière se lit dans sa case, sans passer sous le petit calendrier. */
const whole = async (date: Locator) => expect(await date.evaluate((input: HTMLInputElement) => input.scrollWidth - input.clientWidth), "date entière").toBeLessThanOrEqual(1);
/** Aucun champ ni bouton n'a bougé sans geste depuis l'ouverture (même mesure que « boutons-stables »). */
const still = async (page: Page) => expect((await releverMouvements(page)).map((item) => `${item.sorte} ${item.avant} → ${item.apres} : ${item.de} → ${item.a}`)).toEqual([]);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Base en mémoire fictive pour le VRAI code du serveur des horaires du personnel. */
async function serveStaff(page: Page) {
  const year = { schoolId: "a", schoolYearId: "y" };
  const rows = new Map<string, Row>(Object.entries({
    "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire"] },
    "users/admin": { role: "school_admin", name: "Kasongo Mwamba Alice", gender: "F", schoolId: "a", status: "active" }, "users/caisse": { role: "cashier", name: "Ilunga Tshibanda Paul", gender: "M", schoolId: "a", status: "active" },
    "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  }));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]): unknown => ({ where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]), limit: () => query(name, filters), doc: () => doc(`${name}/auto-${rows.size}`),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }) });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  const db = { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) };
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch(), source = await response.text();
    expect(source).toContain("async function provisionSchoolAccount(");
    await route.fulfill({ response, body: `${source.replace("async function provisionSchoolAccount(", "async function provisionSchoolAccountServeur(")}\nasync function provisionSchoolAccount(input) { const r = await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) }); const p = await r.json(); if (!r.ok) throw new Error(p.error); return p; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row;
    const run = (action === "save-staff-schedule" ? saveStaffSchedule : readStaffSchedule) as unknown as (input: unknown) => Promise<unknown>;
    try { await route.fulfill({ json: await run({ db, caller: { uid: "admin", role: "school_admin", schoolId: "a" }, body, nowMs: Date.parse("2026-12-15T09:00:00Z") }) }); }
    catch (error) { const failure = error as { statusCode?: number; message: string }; await route.fulfill({ status: failure.statusCode ?? 500, json: { error: failure.message } }); }
  });
}

for (const [width, height, theme] of [[320, 720, "clair"], [320, 720, "sombre"], [390, 844, "clair"], [1440, 900, "clair"]] as const) {
  const size = `${width}-${theme}`;
  test(`1. Réglages de présence, ${size}`, async ({ page }) => {
    await open(page, "reglages", width, height, theme);
    const monday = group(page, "Heure limite Lundi"), tuesday = group(page, "Heure limite Mardi");
    await expect(monday).toBeVisible({ timeout: 60_000 });
    await shows(monday, "07", "43"); // l'heure enregistrée, à la minute près
    await startsEmpty(tuesday);
    // Les deux choix de la semaine tiennent en entier, sans défiler.
    const week = page.getByRole("button", { name: "6 jours par semaine" });
    await expect(week).toBeVisible();
    expect(await week.evaluate((item) => { const bar = item.parentElement!; return bar.scrollWidth - bar.clientWidth; })).toBeLessThanOrEqual(1);
    await check(page, `1-reglages-${size}`, monday);
    if (width < 640) { await week.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(OUT, `1-semaine-${size}.png`) }); }
    // Une moitié d'heure n'est jamais enregistrée.
    await button(page, "Enregistrer les paramètres").click();
    await expect.poll(async () => (await sent(page)).length).toBe(1);
    expect((await sent(page))[0]!.defaultSchedule).toEqual({ monday: { lateAfter: "07:43" } });
    await choose(tuesday, "08:07");
    await hour(monday).selectOption("");
    await button(page, "Enregistrer les paramètres").click();
    await expect.poll(async () => (await sent(page)).length).toBe(2);
    expect((await sent(page))[1]!.defaultSchedule).toEqual({ tuesday: { lateAfter: "08:07" } });
    await open(page, "reglages", width, height, theme, "&lecture=1");
    await expect(hour(group(page, "Heure limite Lundi"))).toBeDisabled({ timeout: 60_000 });
    await expect(minutes(group(page, "Heure limite Lundi"))).toBeDisabled();
    await shows(group(page, "Heure limite Lundi"), "07", "43");
  });
  test(`2. Horaires du personnel, ${size}`, async ({ page }) => {
    await serveStaff(page);
    await open(page, "personnel", width, height, theme);
    await page.locator("[data-schedule-row]").filter({ hasText: "Caissier" }).click({ timeout: 60_000 });
    await page.getByLabel(/^Heures propres/).check();
    await startsEmpty(group(page, "Arrivée"));
    await expect(button(page, "Enregistrer")).toBeDisabled();
    await choose(group(page, "Arrivée"), "08:05"); await choose(group(page, "Fin"), "15:25");
    await check(page, `2-personnel-${size}`, group(page, "Fin"));
    await button(page, "Enregistrer").click();
    await expect(page.locator("[data-schedule-row]").filter({ hasText: "Caissier" })).toContainText(/08\sh\s05\s–\s15\sh\s25/);
    await page.locator("[data-schedule-row]").filter({ hasText: "Caissier" }).click();
    await shows(group(page, "Arrivée"), "08", "05"); await shows(group(page, "Fin"), "15", "25");
  });
  test(`3. Nouvelle réunion, ${size}`, async ({ page }) => {
    await open(page, "reunion", width, height, theme);
    await page.getByLabel("Titre").fill("Conseil des titulaires", { timeout: 60_000 });
    await page.getByLabel("Date", { exact: true }).fill("17122026");
    await startsEmpty(group(page, "Début"));
    await button(page, "Enregistrer").click();
    await expect(page.getByText("Indiquez l'heure de début et l'heure de fin.")).toBeVisible();
    expect(await sent(page)).toEqual([]);
    await choose(group(page, "Début"), "10:20"); await choose(group(page, "Fin"), "11:59");
    // Sur ordinateur, la case de la date est à la hauteur des listes d'heure.
    if (width >= 640) expect(Math.abs((await page.getByLabel("Date", { exact: true }).boundingBox())!.y - (await hour(group(page, "Début")).boundingBox())!.y)).toBeLessThanOrEqual(3);
    await check(page, `3-reunion-${size}`, group(page, "Début"));
    await button(page, "Enregistrer").click();
    expect(await sent(page)).toMatchObject([{ startTime: "10:20", endTime: "11:59" }]);
  });
  test(`4. Nouveau rapport, ${size}`, async ({ page }) => {
    await open(page, "rapport", width, height, theme);
    await button(page, "Nouveau rapport").click({ timeout: 60_000 });
    await startsEmpty(group(page, "Heure de début"));
    await choose(group(page, "Heure de début"), "14:00"); await choose(group(page, "Heure de fin"), "15:10");
    await check(page, `4-rapport-${size}`, group(page, "Heure de fin"));
  });
  test(`5. Heures de cours, ${size}`, async ({ page }) => {
    await open(page, "periode", width, height, theme);
    await button(page, "Modifier").first().click({ timeout: 60_000 });
    await shows(group(page, "Nouveau début"), "07", "30"); await shows(group(page, "Nouvelle fin"), "08", "20");
    await choose(group(page, "Nouveau début"), "07:36");
    const notice = page.locator("[data-testid=period-hour-editor] .acadea-notice__text");
    await notice.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(OUT, `5-cadre-${size}.png`) });
    // Seul cadre dont les mots se coupent : au téléphone, un mot passe vraiment à la ligne après un tiret.
    if (width === 320) expect(await notice.evaluate((box) => {
      let cuts = 0;
      for (const part of box.querySelectorAll("p")) { const text = part.firstChild as Text; for (let at = text.data.indexOf("\u00AD"); at >= 0; at = text.data.indexOf("\u00AD", at + 1)) {
        const before = document.createRange(), after = document.createRange(); before.setStart(text, at - 1); before.setEnd(text, at); after.setStart(text, at + 1); after.setEnd(text, at + 2);
        if ([...after.getClientRects()].at(-1)!.top > before.getClientRects()[0]!.top + 2) cuts += 1;
      } }
      return cuts;
    })).toBeGreaterThan(0);
    await check(page, `5-heure-utilisee-${size}`, group(page, "Nouvelle fin"));
    await button(page, "Annuler").click();
    await button(page, "Modifier").nth(1).click();
    await shows(group(page, "Heure de début"), "08", "23"); await shows(group(page, "Heure de fin"), "09", "07");
    const editor = page.getByTestId("period-editor");
    await expect(editor.getByLabel("Nom de la période")).toHaveValue("Deuxième heure"); await expect(editor.getByLabel("Ordre dans la vacation")).toHaveValue("2");
    for (const name of ["Vacation", "Jours", "Type"]) await expect(editor.locator("label, span").filter({ hasText: new RegExp(`^${name}`) }).first()).toBeVisible();
    await check(page, `5-periode-${size}`, group(page, "Heure de fin"));
    await button(page, "Annuler").click();
    // Sans classe cochée : les deux boutons répondent, rien ne s'ouvre, la phrase s'affiche.
    const all = button(page, "Toutes les classes"), none = button(page, "Aucune classe");
    for (const item of [all, none]) expect(await item.evaluate((node) => { const bar = node.closest("[data-button-bar]")!; return bar.scrollWidth - bar.clientWidth; }), "choix des classes en entier").toBeLessThanOrEqual(1);
    const refusal = page.getByText("Choisissez d’abord au moins une classe."), add = button(page, "Ajouter une période"), vacations = button(page, "Enregistrer les vacations sélectionnées");
    await expect(add).toBeEnabled(); await expect(vacations).toBeEnabled();
    await add.click(); await expect(refusal).toHaveCount(1); await expect(editor).toHaveCount(0);
    await vacations.click(); await expect(refusal).toHaveCount(2);
    // Le texte entier tient dans son bouton (deux lignes à 320), et sa barre ne défile pas.
    if (width < 640) {
      const fit = await vacations.evaluate((node) => {
        const box = node.getBoundingClientRect(), range = document.createRange(), bar = node.closest("[data-button-bar]")!; range.selectNodeContents(node);
        const lines = [...range.getClientRects()].filter((line) => line.width > 1);
        return { inside: lines.length > 0 && lines.every((line) => line.left >= box.left && line.right <= box.right && line.top >= box.top && line.bottom <= box.bottom), rows: new Set(lines.map((line) => Math.round(line.top))).size, over: bar.scrollWidth - bar.clientWidth, tall: bar.scrollHeight - bar.clientHeight };
      });
      expect(fit.inside, "texte entier dans le bouton").toBe(true); expect(fit.over).toBeLessThanOrEqual(0); expect(fit.tall).toBeLessThanOrEqual(0);
      if (width === 320) {
        expect(fit.rows, "deux lignes à 320").toBe(2);
        // Preuve : vraiment coupé, en largeur ou en hauteur, ce bouton est refusé.
        for (const cut of [["white-space", "nowrap"], ["height", "24px"]]) {
          await vacations.evaluate((node, [name, value]) => { node.style.setProperty(name!, value!, "important"); if (name === "height") node.style.setProperty("min-height", "0", "important"); }, cut);
          expect((await bars(page)).join(), cut.join(" ")).toContain("coupé : Enregistrer les vacations");
          await vacations.evaluate((node) => node.removeAttribute("style"));
        }
        expect(await bars(page)).toEqual([]);
      }
    }
    await vacations.scrollIntoViewIfNeeded();
    await check(page, `5-sans-classe-${size}`, add, false);
    await page.getByLabel(/7ème EB/).first().check(); await expect(refusal).toHaveCount(0);
    await button(page, "Ajouter une période").click();
    await startsEmpty(group(page, "Heure de début"));
    await open(page, "periode", width, height, theme, "&lecture=1");
    await button(page, "Modifier").first().click({ timeout: 60_000 });
    for (const name of ["Nouveau début", "Nouvelle fin"]) { await expect(hour(group(page, name))).toBeDisabled(); await expect(minutes(group(page, name))).toBeDisabled(); }
  });
  test(`6. Disponibilités d'un enseignant, ${size}`, async ({ page }) => {
    await open(page, "disponibilites", width, height, theme);
    await expect(group(page, "Début Lundi 1")).toBeVisible({ timeout: 60_000 });
    await shows(group(page, "Début Lundi 1"), "07", "35"); await shows(group(page, "Fin Lundi 2"), "11", "55");
    await button(page, "Ajouter une plage").first().click();
    await startsEmpty(group(page, "Début Lundi 3"));
    // Sur ordinateur, le rappel sous « Début » ne décale pas les listes de « Fin ».
    if (width >= 640) expect(Math.abs((await hour(group(page, "Début Lundi 3")).boundingBox())!.y - (await hour(group(page, "Fin Lundi 3")).boundingBox())!.y)).toBeLessThanOrEqual(1);
    await check(page, `6-disponibilites-${size}`, group(page, "Début Lundi 1"));
    // Retirer la première plage : les autres gardent leurs heures, la plage à moitié remplie aussi.
    await button(page, "Retirer la plage Lundi 1").click();
    await shows(group(page, "Début Lundi 1"), "10", "05"); await shows(group(page, "Fin Lundi 1"), "11", "55");
    await shows(group(page, "Début Lundi 2"), "08", "");
  });
  test(`7. Demande d'indisponibilité, ${size}`, async ({ page }) => {
    await open(page, "demande", width, height, theme);
    await button(page, "Nouvelle demande").click({ timeout: 60_000 });
    await page.getByLabel("Type d’indisponibilité").selectOption("TIME_RANGE");
    await startsEmpty(group(page, "Heure de début"));
    await choose(group(page, "Heure de début"), "10:00"); await choose(group(page, "Heure de fin"), "12:45");
    await check(page, `7-demande-${size}`, group(page, "Heure de fin"));
  });
  test(`8. Argent, autre entrée, ${size}`, async ({ page }) => {
    // Ce que l'écran envoie au serveur, sans serveur.
    await page.route((url) => url.pathname.endsWith("/src/services/financialTransactions.ts"), async (route) => {
      const response = await route.fetch(), source = await response.text();
      expect(source).toContain("function createCashInflowTransaction(");
      await route.fulfill({ response, body: `${source.replace("function createCashInflowTransaction(", "function envoiReel(")}\nexport async function createCashInflowTransaction(input) { window.__enregistre.push(input); return { id: "i", ...input }; }`.replace("export function envoiReel(", "function envoiReel(") });
    });
    await open(page, "recette", width, height, theme);
    const date = page.getByLabel("Date de l'entrée");
    await expect(date).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/, { timeout: 60_000 });
    await page.getByLabel("Montant").fill("25"); await page.getByLabel("Provenance des fonds").fill("Amis de l'école"); await page.getByLabel("Mode de paiement").fill("Espèces"); await page.getByLabel("Description").fill("Don pour la bibliothèque");
    // Date incomplète : dite sous la case, et rien ne part.
    await date.press("End"); await date.press("Backspace"); await date.press("Backspace"); await date.press("Tab");
    await expect(page.getByText("Date incomplète : elle n'est pas prise en compte. Écrivez jj/mm/aaaa.")).toBeVisible();
    await check(page, `8-recette-incomplete-${size}`, date, false);
    await page.locator("form button[type=submit]").click();
    expect(await sent(page)).toEqual([]);
    await date.press("Control+A"); await date.press("Backspace"); await date.pressSequentially("08122026");
    await expect(date).toHaveValue("08/12/2026");
    await check(page, `8-recette-${size}`, date, false);
    await page.locator("form button[type=submit]").click();
    await expect.poll(() => sent(page)).toMatchObject([{ entryDate: "2026-12-08", amount: 25 }]);
  });
  test(`9. Argent, rapport financier, ${size}`, async ({ page }) => {
    await page.addInitScript(`(${suivreBoutons.toString()})();`);
    await open(page, "rapports", width, height, theme);
    const from = page.getByLabel("Date début"), to = page.getByLabel("Date fin");
    await from.fill("08122026", { timeout: 60_000 }); await to.fill("08122026");
    await expect(page.getByText("Ilunga Paul").first()).toBeVisible(); await expect(page.getByText("Mbuyi Jeanne")).toHaveCount(0);
    // Une date incomplète ne change pas le filtre : l'ancienne est réécrite, avec le message.
    await from.press("End"); await from.press("Backspace"); await expect(page.getByText("Ilunga Paul").first()).toBeVisible(); await from.press("Tab");
    await expect(from).toHaveValue("08/12/2026"); await expect(page.getByText(/^Date incomplète/)).toBeVisible();
    await page.screenshot({ path: join(OUT, `9-rapports-message-${size}.png`) });
    await from.fill("07122026"); await expect(page.getByText("Mbuyi Jeanne").first()).toBeVisible(); await expect(page.getByText(/^Date incomplète/)).toHaveCount(0);
    await check(page, `9-rapports-${size}`, from, false);
    await whole(from); await whole(to); await still(page);
  });
  test(`12. Argent, paie du personnel, ${size}`, async ({ page }) => {
    await page.addInitScript(`(${suivreBoutons.toString()})();`);
    await answer(page, "feeAllocation", "allocationRequest", `return { operational: false, required: false, rubrics: [] };`);
    await answer(page, "serverRequest", "postFinancial", `const [body] = sent; if (!body.action.startsWith("list-")) window.__enregistre.push(body);
      const payload = { "list-payroll-personnel": { personnel: [{ id: "p", name: "Mbuyi Kalala Jeanne", jobTitle: "teacher", hasAccount: true }] }, "list-payroll-advances": { advances: [] },
        "list-payroll-cash-balance": { schoolId: "a", schoolYearId: "y", currency: "USD", availableCents: 90000, receivedCents: 90000, spentCents: 0 }, "create-personnel-payment": { payment: { id: "s1", reference: "PAI-0001" } } }[body.action];
      return { response: { ok: true, status: 200 }, payload };`);
    await open(page, "paie", width, height, theme);
    const date = page.getByLabel("Date réelle du paiement");
    await expect(date).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/, { timeout: 60_000 });
    await expect(page.getByText("Solde disponible")).toBeVisible();
    await page.getByLabel("Bénéficiaire").selectOption("p"); await page.getByLabel("Salaire brut").fill("125.5");
    // Date incomplète : dite sous la case, et aucun paiement ne part.
    await date.press("End"); await date.press("Backspace"); await date.press("Backspace"); await date.press("Tab");
    await expect(page.getByText(/^Date incomplète/)).toBeVisible();
    await check(page, `12-paie-incomplete-${size}`, date, false);
    await button(page, "Enregistrer le paiement personnel").click();
    expect(await sent(page)).toEqual([]);
    await date.press("Control+A"); await date.press("Backspace"); await date.pressSequentially("08122026");
    await expect(date).toHaveValue("08/12/2026"); await expect(page.getByText(/^Date incomplète/)).toHaveCount(0);
    await check(page, `12-paie-${size}`, date, false);
    await whole(date); await still(page);
    await button(page, "Enregistrer le paiement personnel").click();
    await expect.poll(() => sent(page)).toMatchObject([{ action: "create-personnel-payment", paidAt: "2026-12-08", amount: 125.5 }]);
  });
  test(`13. Courrier entrant, ${size}`, async ({ page }) => {
    await page.addInitScript(`(${suivreBoutons.toString()})();`);
    await answer(page, "secretaryCorrespondence", "createCorrespondence", `window.__enregistre.push(sent[0].input); return { id: "c", referenceNumber: "COR-2026-0001", ...sent[0].input };`);
    await open(page, "courrier", width, height, theme);
    await button(page, "Nouveau courrier").click({ timeout: 60_000 });
    await page.getByLabel("Type de courrier").selectOption("incoming");
    for (const [name, value] of [["Objet", "Visite de l'inspecteur"], ["Expéditeur", "Sous-division de l'enseignement"], ["Destinataire", "Direction de l'école"]]) await page.getByPlaceholder(name!, { exact: true }).fill(value!);
    const date = page.getByPlaceholder("jj/mm/aaaa");
    await date.press("End"); await date.press("Backspace"); await date.press("Tab");
    await expect(page.getByText(/^Date incomplète/)).toBeVisible();
    await check(page, `13-courrier-incomplete-${size}`, date, false);
    await button(page, "Enregistrer").click();
    expect(await sent(page)).toEqual([]);
    await date.press("Control+A"); await date.press("Backspace"); await date.pressSequentially("08122026");
    await expect(date).toHaveValue("08/12/2026");
    await check(page, `13-courrier-${size}`, date, false);
    await whole(date); await still(page);
    await button(page, "Enregistrer").click();
    await expect.poll(() => sent(page)).toMatchObject([{ direction: "incoming", date: "2026-12-08" }]);
  });
  test(`10. Date d'une sanction et calendrier, ${size}`, async ({ page }) => {
    await open(page, "sanction", width, height, theme);
    const date = page.getByLabel("Date de début");
    await date.fill("2026-12-24", { timeout: 60_000 }); await expect(date).toHaveValue("24/12/2026"); // date remplie « aaaa-mm-jj »
    await check(page, `10-sanction-${size}`, date, false);
    // Le calendrier de l'appareil s'ouvre, sur la même date, et sa réponse s'écrit en français.
    await page.evaluate(() => { HTMLInputElement.prototype.showPicker = function () { document.title = `calendrier ${this.type} ${this.value}`; }; });
    await date.locator("xpath=..").getByTitle("Ouvrir le calendrier").click();
    await expect(page).toHaveTitle("calendrier date 2026-12-24");
    await page.locator('[data-date-fr] input[type="date"]').evaluate((input: HTMLInputElement) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "2027-01-15"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await expect(date).toHaveValue("15/01/2027");
  });
  test(`11. Dates de l'Accueil, ${size}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.goto("/e2e/fixtures/accueil-icones.html");
    if (theme === "sombre") await page.evaluate(() => document.documentElement.classList.add("dark"));
    for (const name of ["Date de début", "Date de fin"]) {
      const date = page.getByLabel(name, { exact: true });
      await date.fill("08122026", { timeout: 60_000 });
      await expect(date).toHaveValue("08/12/2026");
      // La date se lit en entier, sans passer sous le petit calendrier.
      expect(await date.evaluate((input: HTMLInputElement) => input.scrollWidth - input.clientWidth), name).toBeLessThanOrEqual(1);
    }
    // Une date incomplète ne change pas le filtre : l'ancienne est réécrite, avec le message.
    const from = page.getByLabel("Date de début", { exact: true });
    await from.press("End"); await from.press("Backspace"); await from.press("Tab");
    await expect(from).toHaveValue("08/12/2026"); await expect(page.getByText(/^Date incomplète/)).toBeVisible();
    await page.screenshot({ path: join(OUT, `11-accueil-message-${size}.png`) });
    await from.fill("07122026"); await expect(page.getByText(/^Date incomplète/)).toHaveCount(0);
    await check(page, `11-accueil-${size}`, page.getByLabel("Date de début", { exact: true }), false);
  });
  test(`14. Menu du Conseiller pédagogique, ${size}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    await page.addInitScript(`(${suivreBoutons.toString()})();`);
    await page.setViewportSize({ width, height });
    await page.goto("/e2e/fixtures/menu-familles-roles.html?connecte=1&role=pedagogical_advisor");
    await button(page, "Menu").first().click({ timeout: 60_000 });
    // La réponse sur la Répartition des frais tarde : « Déconnexion » arrive directement à sa place.
    await expect(page.locator("[data-menu-family-list]")).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(600);
    expect((await releverMouvements(page)).filter((item) => /Déconnexion/.test(item.avant + item.apres))).toEqual([]);
    await button(page, "Déconnexion").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(OUT, `14-menu-${size}.png`) });
  });
}

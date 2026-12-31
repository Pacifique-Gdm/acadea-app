import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { deleteSchoolLeave, readSchoolLeave, saveSchoolPause, saveStaffLeave } from "../api/_lib/schoolLeave.js";

// 25/12/2026 (Pacifique) : « Vacances et congés ». L'écran réel parle au VRAI code du serveur, sur une base en mémoire fictive.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/vacances-conges";
const NOW = Date.parse("2026-12-25T09:00:00Z");
type Row = Record<string, unknown>;

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path?: string; get: () => Promise<unknown> }) => ref.path ? snap(ref.path) : ref.get(), set: write, create: write, delete: (ref: { path: string }) => { rows.delete(ref.path); } }) } };
}

const names: [string, string, string][] = [["admin", "school_admin", "Mukendi Alain"], ["sec", "secretary", "Ngalula Kapinga Rose"], ["caisse", "cashier", "Ilunga Tshibanda Paul"], ["prof", "teacher", "Mbuyi Kalala Jeanne"], ["luc", "teacher", "Kabeya Mwamba Luc"], ["etudes", "study_director", "Kasongo Marie"], ["parent", "parent", "Parent Fictif"]];
const caller = (uid: string) => ({ uid, role: names.find(([id]) => id === uid)![1], schoolId: "a", name: "" });
const ACTIONS = { "school-leave": readSchoolLeave, "save-school-pause": saveSchoolPause, "save-staff-leave": saveStaffLeave, "delete-school-leave": deleteSchoolLeave } as const;
async function seeded() {
  const base = fakeDb({ "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    ...Object.fromEntries(names.map(([id, role, name]) => [`users/${id}`, { role, name, schoolId: "a", status: "active", parentId: "par", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] }])),
    "attendanceSettings/attendance-settings__a__y": { schoolId: "a", schoolYearId: "y", schoolDays: ["monday", "tuesday", "wednesday", "thursday", "friday"] },
    "students/e1": { schoolId: "a", schoolYearId: "y", parentId: "par", status: "ACTIVE", className: "1ère année primaire" },
    "teacherAvailabilityRequests/r": { schoolId: "a", schoolYearId: "y", teacherId: "t", userId: "luc", requestedDate: "2027-01-12", requestType: "TIME_RANGE", startTime: "10:00", endTime: "12:00", reason: "rendez-vous médical", recurrence: "SINGLE_DATE", status: "APPROVED", reviewedByName: "Kasongo Marie", reviewedByFunction: "Directeur des études", reviewedAt: "2026-12-24T09:00:00Z" } });
  const add = (action: "save-school-pause" | "save-staff-leave", by: string, body: Row) => ACTIONS[action]({ db: base.db, caller: caller(by), body: { schoolId: "a", ...body }, nowMs: NOW } as never);
  await add("save-school-pause", "sec", { name: "Vacances de Noël", ranges: [{ section: "Primaire", from: "2026-12-24", to: "2027-01-04" }, { section: "Secondaire", from: "2026-12-24", to: "2027-01-02" }] });
  await add("save-school-pause", "admin", { name: "Journée pédagogique", ranges: [{ section: null, from: "2027-01-15", to: "2027-01-15" }] });
  await add("save-school-pause", "admin", { name: "Congé de la Toussaint", ranges: [{ section: "Maternelle", from: "2026-11-02", to: "2026-11-04" }, { section: "Primaire", from: "2026-11-02", to: "2026-11-04" }] });
  await add("save-staff-leave", "sec", { personId: "prof", type: "maternity", from: "2026-12-01", to: "2027-03-07" });
  await add("save-staff-leave", "admin", { personId: "caisse", type: "sickness", from: "2026-12-21", to: null });
  await add("save-staff-leave", "admin", { personId: "luc", type: "bereavement", from: "2026-12-28", to: "2026-12-28" });
  await add("save-staff-leave", "admin", { personId: "sec", type: "other", reason: "mariage", from: "2026-11-16", to: "2026-11-18" });
  return base;
}
/** Le vrai fichier est gardé ; seul l'appel au serveur est remplacé, erreurs comprises. */
async function connect(page: Page, db: unknown, uid: string) {
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/async function provisionSchoolAccount\(/, "async function provisionSchoolAccountServeur(");
    await route.fulfill({ response, body: `${body}\nasync function provisionSchoolAccount(input) { const r = await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) }); const p = await r.json(); if (!r.ok) throw new Error(p.error + " Détail serveur : " + p.code); return p; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row & { action: keyof typeof ACTIONS };
    try { await route.fulfill({ json: await ACTIONS[action]({ db, caller: caller(uid), body, nowMs: NOW } as never) }); }
    catch (error) { const failure = error as { statusCode?: number; code?: string; message: string }; await route.fulfill({ status: failure.statusCode ?? 500, json: { error: failure.message, code: failure.code } }); }
  });
}
/** Rien ne dépasse, et les paires de boutons sont bien 50/50. */
async function check(page: Page, name: string) {
  // Le serveur GitHub n'a qu'une police très large ; celle-ci a la largeur des polices de téléphone (Roboto, Arial).
  await page.addStyleTag({ content: "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }" });
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  const seen = await page.evaluate(() => {
    // Texte coupé dans un onglet, un bouton ou une étiquette.
    const cut = [...document.querySelectorAll<HTMLElement>("[data-school-leave] button, [data-leave-tabs] button, [data-leave-card] span")].filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== "inline").map((el) => el.innerText);
    const traces = [...document.querySelectorAll("[data-leave-trace]")].map((el) => getComputedStyle(el).textAlign);
    const visible = [...document.querySelectorAll<HTMLElement>("[role=dialog] *, main *")].filter((el) => el.offsetParent && el.getBoundingClientRect().width > 0);
    const tabs = [...document.querySelectorAll("[data-leave-tabs] button")].map((el) => el.getBoundingClientRect().width);
    const pairs = [...document.querySelectorAll("[data-button-bar]")].map((bar) => [...bar.children].map((el) => el.getBoundingClientRect())).filter((items) => items.length === 2);
    return { cut, traces, page: document.documentElement.scrollWidth - window.innerWidth, outside: visible.filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).map((el) => el.outerHTML.slice(0, 90)),
      tabs, pairs: pairs.map(([left, right]) => ({ width: Math.abs(left.width - right.width), row: Math.abs(left.top - right.top) })), text: document.body.innerText };
  });
  expect(seen.page, name).toBeLessThanOrEqual(0);
  expect(seen.outside, name).toEqual([]);
  expect(seen.cut, `${name} : texte coupé`).toEqual([]);
  expect(seen.traces.filter((align) => align !== "left"), `${name} : « Ajouté par » à gauche`).toEqual([]);
  if (seen.tabs.length) expect(Math.abs(seen.tabs[0] - seen.tabs[1]), `${name} : onglets 50/50`).toBeLessThanOrEqual(2);
  for (const pair of seen.pairs) { expect(pair.width, `${name} : boutons 50/50`).toBeLessThanOrEqual(2); expect(pair.row, `${name} : même ligne`).toBeLessThanOrEqual(1); }
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|null|NaN|stale-card|not-found|Détail serveur|school_admin|sickness|maternity|bereavement|\d{4}-\d{2}-\d{2}/);
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

for (const [width, height] of [[320, 720], [360, 740], [390, 844], [768, 1024], [1440, 900]] as const) for (const theme of width === 320 || width === 1440 ? ["clair", "sombre"] as const : ["clair"] as const) {
  test(`Administrateur, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded(), name = `admin-${width}-${theme}`;
    await page.setViewportSize({ width, height });
    await connect(page, db, "admin");
    await page.goto(`/e2e/fixtures/vacances-conges.html?theme=${theme}`);
    await expect(page.locator("[data-leave-card]")).toHaveCount(3, { timeout: 60_000 });
    await expect(page.getByText("24/12/2026 au 04/01/2027 · jour 2 sur 12")).toBeVisible();
    await expect(page.getByText("24/12/2026 au 02/01/2027 · jour 2 sur 10")).toBeVisible();
    await expect(page.getByText("Commence dans 21 jours")).toBeVisible();
    await expect(page.getByText("Ajouté par Ngalula Kapinga Rose, Secrétaire, le 25/12/2026")).toBeVisible();
    await check(page, `${name}-1-pauses`);
    await page.getByRole("tab", { name: "Congés du personnel" }).click();
    await expect(page.getByText("Jour 25 sur 97")).toBeVisible();
    await expect(page.getByText("Secrétaire · Autre : mariage")).toBeVisible();
    await expect(page.getByText("Validée par Kasongo Marie, Directeur des études, le 24/12/2026")).toBeVisible();
    await expect(page.locator('[data-leave-card="r"]').getByRole("button")).toHaveCount(0);
    await expect(page.locator('[data-leave-state="ended"]').getByRole("button", { name: "Supprimer" })).toHaveCount(0);
    await check(page, `${name}-2-conges`);
    // 26/12/2026 (Pacifique) : au téléphone, dès 360, le trait de l'onglet s'arrête au bord du contenu et les deux textes tiennent sans défiler.
    if (width >= 360 && width < 640) {
      const bar = await page.evaluate(() => { const box = document.querySelector<HTMLElement>("[data-leave-tabs]")!, side = box.getBoundingClientRect(), content = document.querySelector("[data-school-leave]")!.getBoundingClientRect(); return { left: side.left - content.left, right: side.right - content.right, hidden: box.scrollWidth - box.clientWidth }; });
      expect(Math.abs(bar.left), `${name} : bord gauche`).toBeLessThanOrEqual(1);
      expect(Math.abs(bar.right), `${name} : bord droit`).toBeLessThanOrEqual(1);
      expect(bar.hidden, `${name} : onglets entiers`).toBeLessThanOrEqual(0);
    }
    await button(page, "Fixer la fin").click();
    await check(page, `${name}-3-fixer-la-fin`);
    await page.getByLabel("Au", { exact: true }).fill("28122026");
    await button(page, "Enregistrer").click();
    await expect(page.getByRole("dialog")).toContainText("Jour 5 sur 8");
    await expect(page.getByText("Modifié par Mukendi Alain, Administrateur, le 25/12/2026")).toBeVisible();
    await button(page, "+ Ajouter").click();
    await page.getByLabel("Personne").selectOption({ label: "Kasongo Marie · Directeur des études" });
    await page.getByRole("combobox", { name: /^Type/ }).selectOption({ label: "Autre" });
    await page.getByLabel("Du", { exact: true }).fill("16112026");
    await page.getByLabel("Au", { exact: true }).fill("18112026");
    await button(page, "Enregistrer").click();
    await expect(page.getByText("Pour « Autre », écrivez le motif.")).toBeVisible();
    await check(page, `${name}-4-ajouter-conge`);
    await page.getByLabel(/^Motif/).fill("Examen universitaire");
    await button(page, "Enregistrer").click();
    await expect(page.locator("[data-leave-card]")).toHaveCount(6);
    await page.getByRole("tab", { name: "Pauses de l'école" }).click();
    await button(page, "+ Ajouter").click();
    await page.getByLabel("Nom").fill("Vacances de Pâques");
    await page.getByLabel("Primaire").check();
    await page.getByLabel("Secondaire").check();
    await page.getByLabel("Dates différentes selon la section").check();
    for (const [section, from, to] of [["Primaire", "29032027", "05042027"], ["Secondaire", "29032027", "03042027"]]) { const box = page.locator(`[data-pause-section="${section}"]`); await box.getByLabel("Du").fill(from); await box.getByLabel("Au").fill(to); }
    await expect(page.locator('[data-pause-section="Primaire"]')).toContainText("8 jours");
    await check(page, `${name}-5-ajouter-pause`);
    await button(page, "Enregistrer").click();
    await expect(page.locator("[data-leave-card]")).toHaveCount(4);
    const card = page.locator("[data-leave-card]").filter({ hasText: "Vacances de Pâques" });
    await card.getByRole("button", { name: "Supprimer" }).click();
    await check(page, `${name}-6-supprimer`);
    await card.getByRole("button", { name: "Supprimer" }).click();
    await expect(page.locator("[data-leave-card]")).toHaveCount(3);
  });
}

test("Secrétaire et Administrateur en même temps : rien n'est effacé en silence", async ({ page }) => {
  await mkdir(OUT, { recursive: true });
  const { db, rows } = await seeded();
  await page.setViewportSize({ width: 320, height: 720 });
  await connect(page, db, "sec");
  await page.goto("/e2e/fixtures/vacances-conges.html");
  await page.locator("[data-leave-card]").filter({ hasText: "Journée pédagogique" }).getByRole("button", { name: "Modifier" }).click();
  await page.getByLabel("Nom").fill("Mon changement");
  const [key] = [...rows.entries()].find(([, row]) => row.name === "Journée pédagogique")!;
  await saveSchoolPause({ db, caller: caller("admin"), body: { schoolId: "a", id: key.split("/")[1], version: 1, name: "Journée des enseignants", ranges: [{ section: null, from: "2027-01-15", to: "2027-01-15" }] }, nowMs: NOW } as never);
  await button(page, "Enregistrer").click();
  await expect(page.getByText(/Mukendi Alain \(Administrateur\) vient de modifier cette carte/)).toBeVisible();
  await expect(page.getByLabel("Nom")).toHaveValue("Journée des enseignants");
  await check(page, "secretaire-320-conflit");
  expect(rows.get(key)).toMatchObject({ name: "Journée des enseignants", version: 2 });
});

// Qui voit quoi (Pacifique, 25/12/2026, VC3 à VC8), à 320, 390 et 1440.
const EDIT = /\+ Ajouter|Modifier|Supprimer|Fixer/, SECRET = /Maternité|Maladie|Autre|mariage|reconstruction|rendez-vous|Ajouté par/;
for (const [width, height] of [[320, 720], [390, 844], [1440, 900]] as const) {
  test(`Secrétaire, mêmes droits, ${width}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded();
    await page.setViewportSize({ width, height });
    await connect(page, db, "sec");
    await page.goto("/e2e/fixtures/vacances-conges.html");
    await expect(button(page, "+ Ajouter")).toBeVisible({ timeout: 60_000 });
    await check(page, `role-secretaire-${width}-1-pauses`);
    await page.getByRole("tab", { name: "Congés du personnel" }).click();
    await expect(page.getByText("Caissier · Maladie")).toBeVisible();
    await expect(button(page, "Fixer la fin")).toBeVisible();
    await check(page, `role-secretaire-${width}-2-conges`);
  });
  for (const [uid, label] of [["etudes", "directeur-etudes"], ["caisse", "caissier"]] as const) test(`${label}, lecture seule sans motif, ${width}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded();
    await page.setViewportSize({ width, height });
    await connect(page, db, uid);
    await page.goto("/e2e/fixtures/vacances-conges.html");
    await expect(page.locator("[data-leave-card]")).toHaveCount(3, { timeout: 60_000 });
    await expect(page.getByText(EDIT)).toHaveCount(0);
    await check(page, `role-${label}-${width}-1-pauses`);
    await page.getByRole("tab", { name: "Congés du personnel" }).click();
    await expect(page.locator("[data-leave-card]")).toHaveCount(5);
    await expect(page.getByText("Caissier · En congé")).toBeVisible();
    await expect(page.getByText(EDIT)).toHaveCount(0);
    await expect(page.getByText(SECRET)).toHaveCount(0);
    await expect(button(page, "PDF")).toBeVisible();
    await check(page, `role-${label}-${width}-2-conges`);
  });
  for (const [uid, own, label] of [["prof", "Enseignant · Maternité", "enseignant-conge"], ["luc", "Enseignant · Indisponibilité : rendez-vous médical", "enseignant-indisponible"]] as const) test(`${label}, ses propres congés, ${width}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded();
    await page.setViewportSize({ width, height });
    await connect(page, db, uid);
    await page.goto("/e2e/fixtures/vacances-conges.html");
    await page.getByRole("tab", { name: "Congés du personnel" }).click({ timeout: 60_000 });
    await expect(page.getByText(own)).toBeVisible();
    await expect(page.getByText(/Ilunga|Ngalula/)).toHaveCount(0);
    await expect(page.getByText(EDIT)).toHaveCount(0);
    await check(page, `role-${label}-${width}`);
  });
  test(`parent, seulement les pauses de ses enfants, ${width}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded();
    await page.setViewportSize({ width, height });
    await connect(page, db, "parent");
    await page.goto("/e2e/fixtures/vacances-conges.html");
    await expect(page.locator("[data-leave-card]")).toHaveCount(3, { timeout: 60_000 });
    await expect(page.getByRole("tab")).toHaveCount(0);
    await expect(page.getByText(/Congés du personnel|Secondaire|Maternelle/)).toHaveCount(0);
    await expect(page.getByText(EDIT)).toHaveCount(0);
    await check(page, `role-parent-${width}-menu`);
    await page.goto("/e2e/fixtures/vacances-conges.html?vue=parent");
    await expect(page.getByText("Du 24/12/2026 au 04/01/2027, reprise le 05/01/2027")).toBeVisible();
    await expect(page.getByText("Le 15/01/2027, reprise le 18/01/2027")).toBeVisible(); // jamais un samedi pour une école à 5 jours
    await check(page, `role-parent-${width}-accueil`);
  });
  test(`horaire : « Enseignant en congé », ${width}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded();
    await page.setViewportSize({ width, height });
    await connect(page, db, "etudes");
    await page.goto("/e2e/fixtures/vacances-conges.html?vue=horaire");
    await expect(page.locator("[data-teacher-absence]:visible").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Classes sans enseignant")).toBeVisible();
    await check(page, `horaire-${width}`);
  });
}

// Décision de Pacifique (31/12/2026) : aucun motif dans le PDF des congés ; à l'écran, l'Administrateur le voit toujours.
test("PDF « Congés du personnel » : le vrai fichier, sans motif", async ({ page }) => {
  test.setTimeout(180_000);
  await mkdir(OUT, { recursive: true });
  const { db } = await seeded();
  await page.setViewportSize({ width: 1440, height: 900 });
  await connect(page, db, "admin");
  await page.goto("/e2e/fixtures/vacances-conges.html");
  await page.getByRole("tab", { name: "Congés du personnel" }).click({ timeout: 60_000 });
  await expect(page.getByText("Secrétaire · Autre : mariage")).toBeVisible();
  // Ce qui est donné à fabriquer : le tableau du PDF, lu pendant sa préparation.
  await page.evaluate(() => { const seen = ((window as unknown as { __pdf: string[] }).__pdf = []) as string[]; new MutationObserver(() => { const text = document.querySelector(".acadea-pdf")?.textContent; if (text) seen.push(text); }).observe(document.body, { childList: true, subtree: true }); });
  await button(page, "PDF").click();
  const link = page.locator(".acadea-pdf-viewer [data-pdf-download]");
  await expect(link).toHaveAttribute("href", /^blob:/, { timeout: 90_000 });
  const texts = await page.evaluate(() => (window as unknown as { __pdf: string[] }).__pdf);
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) expect(text).not.toMatch(/mariage|rendez-vous|motif/i);
  expect(texts.at(-1)).toMatch(/Maternité/);
  const bytes = await link.evaluate(async (el: HTMLAnchorElement) => [...new Uint8Array(await (await fetch(el.href)).arrayBuffer())]);
  await writeFile(join(OUT, "conges-personnel.pdf"), Buffer.from(bytes));
});

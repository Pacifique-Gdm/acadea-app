import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { cancelStaffMeeting, readMeetingCourses, readStaffMeetings, saveStaffMeeting } from "../api/_lib/staffMeetings.js";

// 28/12/2026 (Pacifique) : « Réunions » à une date et une heure. L'écran réel parle au VRAI code du serveur, sur une base en mémoire fictive.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
// Navigateur en français : ses champs d'heure s'écrivent alors « 13:00 », pas « 01:00 PM ».
test.use({ locale: "fr-FR", launchOptions: { args: ["--lang=fr-FR"], env: { ...process.env, LANG: "fr_FR.UTF-8", LANGUAGE: "fr_FR" } as Record<string, string> } });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/reunions";
/** Lundi 14/12/2026, 10 h à Kinshasa. */
const NOW = Date.parse("2026-12-14T09:00:00Z");
type Row = Record<string, unknown>;

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, string, unknown][]) => ({
    where: (field: string, op: string, value: unknown) => query(name, [...filters, [field, op, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, op, value]) => op === "array-contains" ? (rows.get(key)?.[field] as unknown[] | undefined)?.includes(value) : rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}

const year = { schoolId: "a", schoolYearId: "y" };
const teachers: [string, string, string[]][] = [["mbuyi", "Mbuyi Kalala Jeanne", ["Primaire"]], ["kabeya", "Kabeya Mwamba Luc", ["Primaire"]], ["ngalula", "Ngalula Kapinga Rose-Antoinette", ["Primaire", "Secondaire"]], ["ilunga", "Ilunga Tshibanda Paul", ["Secondaire"]], ["tshala", "Tshala Mutombo Grâce", ["Secondaire"]], ["mwamba", "Mwamba Kasongo Pierre", ["Maternelle"]]];
const directors: [string, string, string, string[]][] = [["dir", "Kasongo Marie", "director_of_studies", ["Maternelle", "Primaire", "Secondaire"]], ["prefet", "Mukendi Alain", "prefect_of_studies", ["Maternelle", "Primaire", "Secondaire"]], ["primaire", "Lukusa Bernard", "primary_director", ["Primaire"]], ["maternelle", "Kanku Béatrice", "nursery_director", ["Maternelle"]]];
const caller = (uid: string) => ({ uid, role: teachers.some(([id]) => id === uid) ? "teacher" : "study_director", schoolId: "a" });
const ACTIONS = { "staff-meetings": readStaffMeetings, "staff-meeting-courses": readMeetingCourses, "save-staff-meeting": saveStaffMeeting, "cancel-staff-meeting": cancelStaffMeeting } as const;
async function seeded() {
  const base = fakeDb({
    "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"] },
    ...Object.fromEntries(directors.map(([id, name, studyFunction, sectionIds]) => [`users/${id}`, { role: "study_director", schoolId: "a", name, studyFunction, sectionIds }])),
    ...Object.fromEntries(teachers.flatMap(([id, name, sectionIds]) => [[`users/${id}`, { role: "teacher", schoolId: "a", name, sectionIds }], [`teachers/t-${id}`, { ...year, userId: id }]])),
    "classes/c3": { ...year, name: "3ème année primaire", section: "Primaire" }, "subjects/math": { ...year, name: "Mathématiques" }, "subjects/fr": { ...year, name: "Français" },
    "schedulePeriods/p1": { ...year, startTime: "10:20", endTime: "11:10" }, "timetables/h": { ...year, status: "PUBLISHED", activePublished: true },
    "timetableEntries/1": { ...year, scheduleId: "h", teacherId: "t-mbuyi", classId: "c3", periodId: "p1", subjectId: "math", dayOfWeek: "thursday", active: true },
    "timetableEntries/2": { ...year, scheduleId: "h", teacherId: "t-kabeya", classId: "c3", periodId: "p1", subjectId: "fr", dayOfWeek: "thursday", active: true },
  });
  const add = async (by: string, body: Row, nowMs = NOW - 3_600_000) => (await saveStaffMeeting({ db: base.db, caller: caller(by), body: { schoolId: "a", ...body }, nowMs } as never) as { id: string }).id;
  const council = { title: "Conseil des titulaires", place: "Salle des professeurs", date: "2026-12-17", startTime: "10:00", endTime: "11:30", audience: "chosen", teacherUserIds: ["mbuyi", "kabeya", "ngalula"] };
  const moved = await add("dir", council, NOW - 7_200_000);
  await add("prefet", { ...council, place: "Bibliothèque", startTime: "10:30", endTime: "12:00", id: moved, version: 1 });
  await add("primaire", { title: "Préparation de la fête de fin d'année et de la remise des bulletins", date: "2026-12-18", startTime: "13:00", endTime: "14:30", audience: "all" });
  const gone = await add("prefet", { title: "Réunion de section", place: "Bibliothèque", date: "2026-12-16", startTime: "14:00", endTime: "15:00", audience: "section", section: "Primaire" });
  await cancelStaffMeeting({ db: base.db, caller: caller("dir"), body: { schoolId: "a", id: gone, version: 1 }, nowMs: NOW - 1_800_000 } as never);
  await add("dir", { title: "Assemblée de rentrée", date: "2026-12-07", startTime: "08:00", endTime: "09:30", audience: "all" }, NOW - 9 * 86_400_000);
  return { ...base, moved, council };
}
/** Le vrai fichier est gardé ; seul l'appel au serveur est remplacé, erreurs comprises. */
async function connect(page: Page, db: unknown, uid: string) {
  await page.route((url) => url.pathname.endsWith("/src/services/staffMeetings.ts"), async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/async function staffMeetingRequest\(/, "async function staffMeetingRequestServeur(");
    await route.fulfill({ response, body: `${body}\nasync function staffMeetingRequest(input) { const r = await fetch("/__serveur", { method: "POST", body: JSON.stringify(input) }); const p = await r.json(); if (!r.ok) throw Object.assign(new Error(p.error), { code: p.code, status: r.status }); return p; }` });
  });
  await page.route("**/__serveur", async (route) => {
    const { action, ...body } = route.request().postDataJSON() as Row & { action: keyof typeof ACTIONS };
    try { await route.fulfill({ json: await ACTIONS[action]({ db, caller: caller(uid), body, nowMs: NOW } as never) }); }
    catch (error) { const failure = error as { status?: number; code?: string; message: string }; await route.fulfill({ status: failure.status ?? 500, json: { error: failure.message, code: failure.code } }); }
  });
}
/** Rien ne dépasse, aucune heure coupée, boutons 50/50 sur la même ligne, « Créée par » à gauche, aucun code technique. */
async function check(page: Page, name: string) {
  // Le serveur GitHub n'a qu'une police très large ; celle-ci a la largeur des polices de téléphone (Roboto, Arial).
  await page.addStyleTag({ content: "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }" });
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  const seen = await page.evaluate(() => {
    const visible = [...document.querySelectorAll<HTMLElement>("[role=dialog] *, main *")].filter((el) => el.offsetParent && el.getBoundingClientRect().width > 0);
    const hours = [...document.querySelectorAll<HTMLElement>("[data-meeting-hour]")];
    return {
      page: document.documentElement.scrollWidth - window.innerWidth, outside: visible.filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).map((el) => el.outerHTML.slice(0, 90)),
      cut: visible.filter((el) => el.matches("button, span") && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== "inline").map((el) => el.innerText),
      hours: hours.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getClientRects().length > 1 || el.getBoundingClientRect().height > 30).map((el) => el.innerText),
      traces: [...document.querySelectorAll("[data-meeting-trace]")].map((el) => getComputedStyle(el).textAlign),
      pairs: [...document.querySelectorAll("[data-button-bar]")].filter((bar) => !bar.textContent!.includes("Annuler la réunion")).map((bar) => [...bar.children].map((el) => el.getBoundingClientRect())).filter((items) => items.length === 2).map(([left, right]) => ({ width: Math.abs(left!.width - right!.width), row: Math.abs(left!.top - right!.top) })),
      text: document.body.innerText,
    };
  });
  expect(seen.page, name).toBeLessThanOrEqual(0);
  expect(seen.outside, name).toEqual([]);
  expect(seen.cut, `${name} : texte coupé`).toEqual([]);
  expect(seen.hours, `${name} : heure coupée`).toEqual([]);
  expect(seen.traces.filter((align) => align !== "left"), `${name} : « Créée par » à gauche`).toEqual([]);
  for (const pair of seen.pairs) { expect(pair.width, `${name} : boutons 50/50`).toBeLessThanOrEqual(2); expect(pair.row, `${name} : même ligne`).toBeLessThanOrEqual(1); }
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|null|NaN|stale-card|not-found|failed-precondition|permission-denied|study_director|\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/);
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cards = (page: Page) => page.locator("[data-meeting-card]");
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
/** Le formulaire à l'écran : la saisie de l'autre onglet est gardée, cachée. */
const form = (page: Page) => page.locator("[data-meeting-form]:visible");
const sizes = [[320, 720], [390, 844], [1440, 900]] as const, themes = ["clair", "sombre"] as const;

for (const [width, height] of sizes) for (const theme of width === 390 ? ["clair"] as const : themes) {
  test(`Directeur des études, ${width}, ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await mkdir(OUT, { recursive: true });
    const { db, rows } = await seeded(), name = `directeur-${width}-${theme}`;
    await page.setViewportSize({ width, height });
    await connect(page, db, "dir");
    await page.goto(`/e2e/fixtures/reunions.html?theme=${theme}`);
    await expect(cards(page)).toHaveCount(3, { timeout: 60_000 });
    const council = cards(page).filter({ hasText: "Conseil des titulaires" });
    await expect(council).toContainText("Modifiée");
    await expect(council.locator("[data-meeting-before]")).toHaveText([/^Avant : 10\sh\s00\s–\s11\sh\s30$/, "Avant : Salle des professeurs"]);
    await expect(council).toContainText(/Créée par Kasongo Marie, Directeur des études, le/);
    await expect(council).toContainText(/Modifiée par Mukendi Alain, Préfet d'études, le/);
    await expect(cards(page).filter({ hasText: "Annulée par Kasongo Marie" }).getByRole("button")).toHaveText(["Voir le détail"]);
    await expect(page.locator("[data-meeting-note]")).toHaveText("Une réunion annulée reste visible, avec la mention « Annulée ».");
    await check(page, `${name}-1-liste`);
    await button(page, "Voir les réunions passées (1)").click();
    await expect(cards(page).filter({ hasText: "Assemblée de rentrée" }).getByRole("button")).toHaveText(["Voir le détail"]);
    await check(page, `${name}-2-passees`);
    await tab(page, "Nouvelle réunion").click();
    await button(page, "Enregistrer").click();
    await expect(page.getByText("Donnez un titre à la réunion.")).toBeVisible();
    await check(page, `${name}-3-formulaire`);
    await form(page).getByLabel("Titre").fill("Conseil de fin de trimestre");
    await form(page).getByLabel("Date", { exact: true }).fill("17122026");
    await form(page).getByLabel("Début").fill("10:20");
    await form(page).getByLabel("Fin", { exact: true }).fill("11:10");
    await form(page).getByLabel(/^Lieu/).fill("Salle polyvalente");
    await button(page, "Choisis").click();
    for (const person of ["Mbuyi Kalala Jeanne", "Kabeya Mwamba Luc", "Ilunga Tshibanda Paul"]) await form(page).getByLabel(person).check();
    await check(page, `${name}-4-choisis`);
    const timetable = JSON.stringify(rows.get("timetableEntries/1"));
    // L'avertissement arrive tout seul pendant la saisie ; la saisie reste quand on regarde l'autre onglet.
    await expect(page.locator("[data-meeting-warning]")).toContainText("2 enseignants ont cours à cette heure. Vous pouvez quand même enregistrer : l'horaire des cours ne change pas.");
    await tab(page, "Réunions").click();
    await expect(cards(page).first()).toBeVisible();
    await tab(page, "Nouvelle réunion").click();
    await expect(form(page).getByLabel("Titre")).toHaveValue("Conseil de fin de trimestre");
    await expect(button(page, "Enregistrer")).toBeEnabled();
    await check(page, `${name}-5-cours-meme-heure`);
    await button(page, "Enregistrer").click();
    await expect(cards(page)).toHaveCount(5);
    expect(JSON.stringify(rows.get("timetableEntries/1"))).toBe(timetable);
    const added = cards(page).filter({ hasText: "Conseil de fin de trimestre" });
    await added.getByRole("button", { name: "Annuler la réunion" }).click();
    await check(page, `${name}-6-annuler`);
    await added.locator("[data-meeting-confirm]").getByRole("button", { name: "Annuler la réunion" }).click();
    await expect(added).toContainText("Annulée par Kasongo Marie");
  });
  test(`Enseignant, seulement ses réunions, ${width}, ${theme}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded();
    await page.setViewportSize({ width, height });
    await connect(page, db, "mbuyi");
    await page.goto(`/e2e/fixtures/reunions.html?vue=enseignant&theme=${theme}`);
    await expect(page.locator("[data-my-meeting]")).toHaveCount(3, { timeout: 60_000 });
    await expect(page.getByText("Vous avez cours à cette heure : Mathématiques, 3ème année primaire.")).toBeVisible();
    await expect(page.getByText(/Créée par|Kasongo|Mukendi|Kabeya|enseignants/)).toHaveCount(0);
    await expect(page.getByRole("button")).toHaveCount(0);
    await check(page, `enseignant-${width}-${theme}`);
  });
}

for (const [width, height] of sizes) for (const [uid, count, label] of [["prefet", 3, "prefet"], ["primaire", 3, "directeur-primaire"], ["maternelle", 0, "directrice-maternelle"]] as const) {
  test(`${label}, ${width}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const { db } = await seeded();
    await page.setViewportSize({ width, height });
    await connect(page, db, uid);
    await page.goto("/e2e/fixtures/reunions.html");
    await expect(tab(page, "Nouvelle réunion")).toBeVisible({ timeout: 60_000 });
    await expect(cards(page)).toHaveCount(count);
    if (uid === "primaire") await expect(cards(page).filter({ hasText: "Conseil des titulaires" }).getByRole("button")).toHaveCount(await canEditCouncil(db) ? 3 : 1);
    await check(page, `role-${label}-${width}`);
    await tab(page, "Nouvelle réunion").click();
    await expect(button(page, "Une section")).toHaveCount(uid === "prefet" ? 1 : 0);
    await button(page, "Choisis").click();
    await expect(page.locator("[data-meeting-people] input[type=checkbox]")).toHaveCount(uid === "prefet" ? 6 : uid === "primaire" ? 3 : 1);
    await check(page, `role-${label}-${width}-ajouter`);
  });
}
/** Ce que dit le serveur au Directeur primaire : le conseil touche aussi le Secondaire (Ngalula). */
async function canEditCouncil(db: unknown) {
  const { meetings } = await readStaffMeetings({ db, caller: caller("primaire"), body: { schoolId: "a" }, nowMs: NOW } as never) as { meetings: Row[] };
  const council = meetings.find((item) => item.title === "Conseil des titulaires")!;
  expect(council).toMatchObject({ sections: ["Primaire", "Secondaire"], canEdit: false });
  return council.canEdit;
}

test("Directeur et Préfet en même temps : rien n'est effacé en silence", async ({ page }) => {
  await mkdir(OUT, { recursive: true });
  const { db, rows, moved, council } = await seeded();
  await page.setViewportSize({ width: 320, height: 720 });
  await connect(page, db, "dir");
  await page.goto("/e2e/fixtures/reunions.html");
  await cards(page).filter({ hasText: "Conseil des titulaires" }).getByRole("button", { name: "Modifier" }).click({ timeout: 60_000 });
  await form(page).getByLabel("Titre").fill("Mon changement");
  await saveStaffMeeting({ db, caller: caller("prefet"), body: { schoolId: "a", ...council, title: "Titre du Préfet", id: moved, version: 2 }, nowMs: NOW } as never);
  await button(page, "Enregistrer").click();
  await expect(page.getByText(/Mukendi Alain \(Préfet d'études\) vient de changer cette réunion/)).toBeVisible();
  await expect(form(page).getByLabel("Titre")).toHaveValue("Titre du Préfet");
  await expect(page.getByText(/vient de changer cette réunion/)).toBeInViewport({ ratio: 1 });
  await check(page, "directeur-320-conflit");
  expect(rows.get(`staffMeetings/${moved}`)).toMatchObject({ title: "Titre du Préfet", version: 3 });
});

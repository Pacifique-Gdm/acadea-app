import { mkdir, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { serveApi } from "./support/ecolesFictives";
import { fixture, invoke } from "./support/emulatorRecipe";

// 29/12/2026 : « Réunions » dans la VRAIE page d'Acadéa (menu de gauche, ligne du haut, tous les styles), par le vrai serveur sur les émulateurs.
// Directeur des études : liste, formulaire, cours à la même heure. Enseignant : Accueil. 320 et 1440. Données fictives.
test.use({ locale: "fr-FR", launchOptions: { args: ["--lang=fr-FR"], env: { ...process.env, LANG: "fr_FR.UTF-8", LANGUAGE: "fr_FR" } as Record<string, string> } });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/reunions-page";
const DAY = 86_400_000, iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Le premier jeudi, deux jours au moins après aujourd'hui. */
function thursday() { let ms = Date.now() + 2 * DAY; while (new Date(ms).getUTCDay() !== 4) ms += DAY; return ms; }
const digits = (date: string) => date.split("-").reverse().join("");

async function shoot(page: Page, name: string, focus?: string) {
  await page.addStyleTag({ content: "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }" });
  for (const [width, height] of [[320, 720], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"]')).toHaveCount(0, { timeout: 60_000 });
    await page.waitForTimeout(500);
    if (focus) await page.locator(focus).last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/page-${name}-${width}.png` });
    const seen = await page.evaluate(() => {
      const shown = (el: Element) => el.checkVisibility() && el.getBoundingClientRect().width > 1;
      const zone = [...document.querySelectorAll("[data-drawer-panel]")].filter(shown).at(-1) ?? document.querySelector("main")!;
      const line = (selector: string) => { const el = [...document.querySelectorAll(selector)].filter(shown).at(-1); return el ? el.getBoundingClientRect().bottom : null; };
      return { page: document.documentElement.scrollWidth - innerWidth, thin: [...zone.querySelectorAll("h1, h2, h3, h4")].filter((el) => shown(el) && Number(getComputedStyle(el).fontWeight) < 700).map((el) => el.textContent),
        empty: [...document.querySelectorAll("[data-meeting-hour]")].filter((el) => shown(el) && el.parentElement!.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el.parentElement!).paddingBottom) - el.parentElement!.lastElementChild!.getBoundingClientRect().bottom > 2).map((el) => el.textContent),
        loose: [...document.querySelectorAll("[data-meeting-trace]")].filter((el) => getComputedStyle(el).textAlign === "justify").map((el) => el.textContent),
        brand: line("[data-nav-brand]"), head: line("[data-drawer-head]") ?? line("header.sticky, header.fixed") };
    });
    expect.soft(seen.page, `${name}, ${width} : rien ne dépasse`).toBeLessThanOrEqual(0);
    expect.soft(seen.thin, `${name}, ${width} : tous les titres sont en gras`).toEqual([]);
    expect.soft(seen.empty, `${name}, ${width} : aucune ligne vide sous l'heure`).toEqual([]);
    expect.soft(seen.loose, `${name}, ${width} : « Créée par… » à gauche`).toEqual([]);
    if (width === 1440) expect.soft(Math.abs(Number(seen.brand) - Number(seen.head)), `${name} : une seule ligne en haut (${seen.brand}, ${seen.head})`).toBeLessThanOrEqual(0.5);
  }
}

/** Une planche par largeur : toutes les images côte à côte. */
async function boards(page: Page) {
  for (const [width, columns] of [[320, 5], [1440, 2]] as const) {
    const pictures = await Promise.all(["directeur-liste", "directeur-formulaire", "directeur-cours-meme-heure", "enseignant-accueil", "enseignant-reunions"].map(async (name) => `<img style="width:100%;border:1px solid #94a3b8" src="data:image/png;base64,${(await readFile(`${OUT}/page-${name}-${width}.png`)).toString("base64")}">`));
    await page.setViewportSize({ width: 1700, height: 900 });
    await page.setContent(`<body style="margin:0;padding:12px;background:#fff"><div style="display:grid;gap:12px;align-items:start;grid-template-columns:repeat(${columns},1fr)">${pictures.join("")}</div></body>`);
    await page.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0));
    await page.screenshot({ path: `${OUT}/planche-${width}.png`, fullPage: true });
  }
}

test("Réunions dans la vraie page : Directeur des études et enseignant", async ({ browser }) => {
  test.setTimeout(600_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed([]);
  try {
    const base = { schoolId: f.school, schoolYearId: f.year }, id = (key: string) => `${f.tag}-${key}`, stamp = { createdAt: "2026-12-01T07:00:00.000Z", updatedAt: "2026-12-01T07:00:00.000Z", createdBy: "fixture", updatedBy: "fixture" };
    const sections = ["Primaire", "Secondaire"];
    await f.db.doc(`schools/${f.school}`).update({ schoolType: "Mixte", educationLevels: sections, timeZone: "Africa/Kinshasa", name: "Complexe Scolaire Essai" });
    const people = [["directeur", "study_director", "Kasongo Marie", { studyFunction: "director_of_studies", sectionIds: sections, section: "Primaire" }], ["prefet", "study_director", "Mukendi Alain", { studyFunction: "prefect_of_studies", sectionIds: sections, section: "Primaire" }],
      ["mbuyi", "teacher", "Mbuyi Kalala Jeanne", { sectionIds: ["Primaire"], section: "Primaire" }], ["kabeya", "teacher", "Kabeya Mwamba Luc", { sectionIds: ["Primaire"], section: "Primaire" }], ["ilunga", "teacher", "Ilunga Tshibanda Paul", { sectionIds: ["Secondaire"], section: "Secondaire" }]] as const;
    for (const [key, role, name, extra] of people) {
      const uid = id(key);
      f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
      await f.auth.createUser(f.accounts[key]);
      await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
      await f.put(`users/${uid}`, { id: uid, role, schoolId: f.school, name, ...extra, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year, createdAt: stamp.createdAt });
      if (role === "teacher") await f.put(`teachers/${id(`fiche-${key}`)}`, { ...base, id: id(`fiche-${key}`), userId: uid, fullName: name, status: "active", active: true, sectionIds: extra.sectionIds, ...stamp });
    }
    await f.put(`schedulePeriods/${id("p")}`, { ...base, id: id("p"), label: "Troisième", startTime: "10:20", endTime: "11:10", order: 3, type: "course", active: true, ...stamp });
    await f.put(`timetables/${id("horaire")}`, { ...base, id: id("horaire"), version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, persistenceState: "COMPLETE", generationMetadata: { algorithm: "deterministic-backtracking", exploredBranches: 1, durationMs: 1, maxSameAssignmentPeriodsPerDay: 2 }, publishedAt: stamp.createdAt, ...stamp });
    for (const [key, teacher, className, subject] of [["a", "mbuyi", "3ème année primaire", "Mathématiques"], ["b", "kabeya", "4ème année primaire", "Français"]] as const) {
      await f.put(`classes/${id(`classe-${key}`)}`, { ...base, id: id(`classe-${key}`), name: className, section: "Primaire", active: true, ...stamp });
      await f.put(`subjects/${id(`cours-${key}`)}`, { ...base, id: id(`cours-${key}`), name: subject, active: true, ...stamp });
      const row = { ...base, teacherId: id(`fiche-${teacher}`), classId: id(`classe-${key}`), subjectId: id(`cours-${key}`), active: true, ...stamp };
      await f.put(`pedagogicalAssignments/${id(`affectation-${key}`)}`, { ...row, id: id(`affectation-${key}`), weeklyPeriods: 1, blockSize: 1 });
      await f.put(`timetableEntries/${id(`case-${key}`)}`, { ...row, id: id(`case-${key}`), scheduleId: id("horaire"), assignmentId: id(`affectation-${key}`), dayOfWeek: "thursday", periodId: id("p"), roomId: null });
    }
    // Trois réunions, par le vrai serveur : une changée par le Préfet, une annulée, une simple.
    const day = thursday(), date = iso(day);
    const send = async (key: string, body: Record<string, unknown>) => {
      const answer = await invoke(manageTeacherGrading as never, await f.token(key), { schoolId: f.school, confirmed: true, ...body });
      expect(answer.status, JSON.stringify(answer.payload)).toBe(200);
      return String(answer.payload.id);
    };
    const council = { action: "save-staff-meeting", title: "Conseil des titulaires", place: "Salle des professeurs", date, startTime: "10:00", endTime: "11:30", audience: "chosen", teacherUserIds: [id("mbuyi"), id("kabeya")] };
    const moved = await send("directeur", council);
    await send("prefet", { ...council, id: moved, version: 1, startTime: "10:30", endTime: "12:00" });
    const gone = await send("prefet", { ...council, title: "Réunion de section", place: "Bibliothèque", date: iso(day - DAY), startTime: "14:00", endTime: "15:00", audience: "section", section: "Primaire" });
    await send("directeur", { action: "cancel-staff-meeting", id: gone, version: 1 });
    await send("directeur", { ...council, title: "Préparation de la fête de fin d'année et de la remise des bulletins", place: "", date: iso(day + DAY), startTime: "13:00", endTime: "14:30", audience: "all" });

    const open = (key: string) => f.session(browser, key, {}, undefined, (target) => serveApi(target));
    {
      const { page, context } = await open("directeur");
      await page.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).first().click();
      const family = page.locator("[data-menu-family]").filter({ has: page.locator('[data-menu-tool="staffMeetings"]') }).first();
      await expect(page.locator("[data-menu-families]")).toBeVisible({ timeout: 60_000 });
      if (!(await page.locator('[data-menu-tool="staffMeetings"]').isVisible().catch(() => false))) await (await family.count() ? family : page.locator('[data-menu-family="personnes"]')).locator("button[aria-expanded]").first().click();
      await page.locator('[data-menu-tool="staffMeetings"]').click();
      await expect(page.locator("[data-meeting-card]")).toHaveCount(3, { timeout: 60_000 });
      await shoot(page, "directeur-liste");
      await page.getByRole("button", { name: "+ Ajouter une réunion", exact: true }).click();
      await shoot(page, "directeur-formulaire");
      await page.getByLabel("Titre").fill("Conseil de fin de trimestre");
      await page.getByLabel("Date", { exact: true }).fill(digits(date));
      await page.getByLabel("Début").fill("10:20");
      await page.getByLabel("Fin", { exact: true }).fill("11:10");
      await page.getByRole("button", { name: "Choisis", exact: true }).click();
      for (const name of ["Mbuyi Kalala Jeanne", "Kabeya Mwamba Luc"]) await page.getByLabel(name).check();
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await expect(page.locator("[data-meeting-warning]")).toContainText("2 enseignants ont cours à cette heure", { timeout: 60_000 });
      await shoot(page, "directeur-cours-meme-heure", "h3:has-text('Cours à la même heure')");
      await context.close();
    }
    {
      const { page, context } = await open("mbuyi");
      await expect(page.locator("[data-my-meeting]")).toHaveCount(3, { timeout: 60_000 });
      await expect(page.getByText("Vous avez cours à cette heure : Mathématiques, 3ème année primaire.")).toBeVisible({ timeout: 60_000 });
      await shoot(page, "enseignant-accueil");
      await page.setViewportSize({ width: 320, height: 720 });
      await page.locator("[data-my-meeting]").first().scrollIntoViewIfNeeded();
      await shoot(page, "enseignant-reunions", "[data-my-meeting]");
      await context.close();
      const board = await browser.newPage();
      await boards(board);
      await board.close();
    }
  } finally {
    await f.cleanup();
  }
});

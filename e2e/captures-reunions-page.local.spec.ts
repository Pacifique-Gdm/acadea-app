import { mkdir, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { runMeetingReminders } from "../api/_lib/meetingReminders.js";
import { quietHours } from "../api/_lib/staffMeetings.js";
import { serveApi } from "./support/ecolesFictives";
import { fixture, invoke } from "./support/emulatorRecipe";

// 29/12/2026 : « Réunions » dans la VRAIE page d'Acadéa (menu de gauche, ligne du haut, tous les styles), par le vrai serveur sur les émulateurs.
// Administrateur, Secrétaire, Directeur des études : menu, liste, création, avertissement, détail, modification, annulation. Enseignant : Accueil et cloche. 320 et 1440. Données fictives.
test.use({ locale: "fr-FR", launchOptions: { args: ["--lang=fr-FR"], env: { ...process.env, LANG: "fr_FR.UTF-8", LANGUAGE: "fr_FR" } as Record<string, string> } });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/reunions-page";
const ROLES = [["school_admin", "administrateur"], ["secretary", "secretaire"], ["directeur", "directeur"]] as const;
const STEPS = ["menu", "liste", "creation", "cours-meme-heure", "detail", "modification", "annulation"];
const bell = (page: Page) => page.getByRole("button", { name: "Messagerie", exact: true });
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
    if (focus) await page.locator(focus).last().evaluate((el) => el.scrollIntoView({ block: "center" }));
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

/** Une planche par rôle et par largeur : toutes les images côte à côte. */
async function boards(page: Page) {
  const groups = [...ROLES.map(([, label]) => [label, STEPS.map((step) => `${label}-${step}`)] as const), ["enseignant", ["enseignant-accueil", "enseignant-reunions", "enseignant-cloche"]] as const];
  for (const [label, names] of groups) for (const [width, columns] of [[320, 4], [1440, 2]] as const) {
    const pictures = await Promise.all(names.map(async (name) => `<img style="width:100%;border:1px solid #94a3b8" src="data:image/png;base64,${(await readFile(`${OUT}/page-${name}-${width}.png`)).toString("base64")}">`));
    await page.setViewportSize({ width: 1700, height: 900 });
    await page.setContent(`<body style="margin:0;padding:12px;background:#fff"><div style="display:grid;gap:12px;align-items:start;grid-template-columns:repeat(${columns},1fr)">${pictures.join("")}</div></body>`);
    await page.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0));
    await page.screenshot({ path: `${OUT}/planche-${label}-${width}.png`, fullPage: true });
  }
}

test("Réunions dans la vraie page : Administrateur, Secrétaire, Directeur des études et enseignant", async ({ browser }) => {
  test.setTimeout(1_200_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary"]);
  try {
    const base = { schoolId: f.school, schoolYearId: f.year }, id = (key: string) => `${f.tag}-${key}`, stamp = { createdAt: "2026-12-01T07:00:00.000Z", updatedAt: "2026-12-01T07:00:00.000Z", createdBy: "fixture", updatedBy: "fixture" };
    const sections = ["Primaire", "Secondaire"];
    await f.db.doc(`schools/${f.school}`).update({ schoolType: "Mixte", educationLevels: sections, timeZone: "Africa/Kinshasa", name: "Complexe Scolaire Essai" });
    for (const [key, name] of [["school_admin", "Tshibola Anne"], ["secretary", "Kapinga Rose"]] as const) await f.db.doc(`users/${f.accounts[key].uid}`).update({ name, displayName: name });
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
      const answer = await invoke(manageTeacherGrading as never, await f.token(key), { schoolId: f.school, ...body });
      expect(answer.status, JSON.stringify(answer.payload)).toBe(200);
      return String(answer.payload.id);
    };
    const council = { action: "save-staff-meeting", title: "Conseil des titulaires", place: "Salle des professeurs", date, startTime: "10:00", endTime: "11:30", audience: "chosen", teacherUserIds: [id("mbuyi"), id("kabeya")] };
    // Essai lancé la nuit (22 h – 5 h) : les messages gardés partent comme au premier passage du matin. Fait aussi entre l'ajout et le
    // changement ou l'annulation : sinon l'enseignant ne reçoit, comme prévu, qu'un seul message « Nouvelle réunion » avec la dernière heure.
    const morning = async () => {
      const meetings = await f.db.collection("staffMeetings").where("schoolId", "==", f.school).get();
      if (!meetings.docs.some((doc) => doc.data().hasWaiting)) return;
      let nowMs = Date.now();
      while (quietHours(nowMs, "Africa/Kinshasa")) nowMs += 600_000;
      await runMeetingReminders({ db: f.db, nowMs } as never);
    };
    const moved = await send("directeur", council);
    await morning();
    await send("prefet", { ...council, id: moved, version: 1, place: "Bibliothèque", startTime: "10:30", endTime: "12:00" });
    const gone = await send("prefet", { ...council, title: "Réunion de section", place: "Bibliothèque", date: iso(day - DAY), startTime: "14:00", endTime: "15:00", audience: "section", section: "Primaire" });
    await morning();
    await send("directeur", { action: "cancel-staff-meeting", id: gone, version: 1 });
    await send("directeur", { ...council, title: "Préparation de la fête de fin d'année et de la remise des bulletins", place: "", date: iso(day + DAY), startTime: "13:00", endTime: "14:30", audience: "all" });
    await morning();

    const open = (key: string) => f.session(browser, key, {}, undefined, (target) => serveApi(target));
    for (const [key, label] of ROLES) {
      const { page, context } = await open(key), form = page.locator("[data-meeting-form]:visible"), back = () => form.getByRole("button", { name: "Retour", exact: true }).click();
      await page.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).first().click();
      const tool = page.locator('[data-menu-tool="staffMeetings"]'), family = page.locator("[data-menu-family]").filter({ has: tool }).first();
      await expect(page.locator("[data-menu-families]")).toBeVisible({ timeout: 60_000 });
      if (!(await tool.isVisible().catch(() => false))) await (await family.count() ? family : page.locator('[data-menu-family="personnes"]')).locator("button[aria-expanded]").first().click();
      await expect(tool).toBeVisible();
      await shoot(page, `${label}-menu`, '[data-menu-tool="staffMeetings"]');
      await tool.click();
      const card = page.locator("[data-meeting-card]").filter({ hasText: "Conseil des titulaires" });
      await expect(page.locator("[data-meeting-card]")).toHaveCount(3, { timeout: 60_000 });
      await shoot(page, `${label}-liste`);
      await page.getByRole("tab", { name: "Nouvelle réunion", exact: true }).click();
      await shoot(page, `${label}-creation`);
      await form.getByLabel("Titre").fill("Conseil de fin de trimestre");
      await form.getByLabel("Date", { exact: true }).fill(digits(date));
      await form.getByLabel("Début").fill("10:20");
      await form.getByLabel("Fin", { exact: true }).fill("11:10");
      await form.getByRole("button", { name: "Choisis", exact: true }).click();
      for (const name of ["Mbuyi Kalala Jeanne", "Kabeya Mwamba Luc"]) await form.getByLabel(name).check();
      // L'avertissement arrive pendant la saisie ; « Enregistrer » reste actif.
      await expect(page.locator("[data-meeting-warning]")).toContainText("2 enseignants ont cours à cette heure", { timeout: 60_000 });
      await expect(form.getByRole("button", { name: "Enregistrer", exact: true })).toBeEnabled();
      await shoot(page, `${label}-cours-meme-heure`, "h3:has-text('Cours à la même heure')");
      await back();
      await card.getByRole("button", { name: "Voir le détail" }).click();
      await expect(page.locator("[data-meeting-detail]")).toContainText("Enseignants invités (2)");
      await shoot(page, `${label}-detail`);
      await page.locator("[data-meeting-detail]").getByRole("button", { name: "Modifier", exact: true }).click();
      await expect(form.getByLabel("Titre")).toHaveValue("Conseil des titulaires");
      await shoot(page, `${label}-modification`);
      await back();
      await card.getByRole("button", { name: "Annuler la réunion" }).click();
      await shoot(page, `${label}-annulation`, "[data-meeting-confirm]");
      await card.getByRole("button", { name: "Non", exact: true }).click();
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
      await bell(page).click();
      await expect(page.getByText(/^Maintenant prévue le/).first()).toBeVisible({ timeout: 60_000 });
      await shoot(page, "enseignant-cloche");
      await context.close();
      const board = await browser.newPage();
      await boards(board);
      await board.close();
    }
  } finally {
    await f.cleanup();
  }
});

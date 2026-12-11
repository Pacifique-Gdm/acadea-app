import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import availabilityHandler from "../api/_lib/teacherAvailabilityHandler.js";
import { fixture } from "./support/emulatorRecipe";

// 11/12/2026 (lot « sections des classes et Conseillers ») : école comme C.S LUMBULA, 4 sections, classes SANS champ
// `section` (noms réels). Chaque Directeur et chaque Conseiller ne voit que ses sections ; « 1ère » et « 2ème »
// (ambiguës) ne sont vues que d'un compte de toute l'école. Données fictives ; captures à 320 px.
const now = "2026-12-11T08:00:00.000Z";
const CLASSES = [
  ["c-amb1", "1ère", ""], ["c-amb2", "2ème", ""], ["c-cteb", "7ème CTEB - A", "CTEB"], ["c-lit", "1ère Littéraire", "Secondaire"],
  ["c-hum", "1ère Humanité", "Secondaire"], ["c-cc", "1ère Coupe et Couture", "Secondaire"], ["c-mat", "2ème maternelle", "Maternelle"], ["c-pri", "3ème Primaire", "Primaire"],
] as const;
const TEACHERS = [
  ["t-pri", "Mwamba Primaire", "c-pri"], ["t-mat", "Kasongo Maternelle", "c-mat"], ["t-sec", "Tamufu Tamufu Raphaël", "c-lit"],
  ["t-cteb", "Ngoy Cteb", "c-cteb"], ["t-amb", "Kabongo Ambigu", "c-amb1"],
] as const;
const SECTION_OF = Object.fromEntries(CLASSES.map(([id, , section]) => [id, section]));
const PERIOD_LABEL: Record<string, string> = { "": "Période AMBIGUË", Maternelle: "Période MAT", Primaire: "Période PRI", CTEB: "Période CTEB", Secondaire: "Période SEC" };

/** Textes qui ne doivent jamais apparaître pour un compte limité à `sections`. */
function forbidden(sections: string[]) {
  const classNames = CLASSES.filter(([, , section]) => section && !sections.includes(section)).map(([, name]) => name);
  const teacherNames = TEACHERS.filter(([, , classId]) => !sections.includes(SECTION_OF[classId])).map(([, name]) => name);
  const periods = Object.entries(PERIOD_LABEL).filter(([section]) => !sections.includes(section)).map(([, label]) => label);
  return [...classNames, ...teacherNames, ...periods];
}

async function check(page: Page, sections: string[], name: string) {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: test.info().outputPath(`${name}-320.png`), fullPage: true });
  const text = await page.locator("body").innerText();
  for (const token of forbidden(sections)) expect.soft(text.includes(token), `${name} : « ${token} » ne doit pas apparaître`).toBe(false);
  // Classes ambiguës « 1ère » / « 2ème » : jamais seules sur une ligne pour un compte limité.
  expect.soft(/(^|\n)\s*(1ère|2ème)\s*(\n|$)/.test(text), `${name} : classe ambiguë visible`).toBe(false);
}

async function bottomTab(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).last().click();
}

async function openMenuDrawer(page: Page, entry: string) {
  await bottomTab(page, "Menu");
  await page.getByRole("button", { name: entry }).first().click();
  await expect(page.getByRole("dialog").last()).toBeVisible({ timeout: 30_000 });
}

async function closeDrawer(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}

const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;

// PC lent : le serveur local compile les pages au premier passage ; on les charge une fois avant l'essai.
test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.waitForLoadState("networkidle", { timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

test("sections des classes : Directeurs et Conseillers ne voient que leurs sections", async ({ browser }) => {
  test.setTimeout(900_000);
  const f = fixture();
  await f.seed([]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  await f.db.doc("schools/" + f.school).update({ schoolType: "Complet", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  for (const [id, name] of CLASSES) await f.put(`classes/${id}-${f.tag}`, { ...base, id: `${id}-${f.tag}`, name, active: true, createdAt: now });
  const classId = (id: string) => `${id}-${f.tag}`;
  await f.put(`subjects/fr-${f.tag}`, { ...base, id: `fr-${f.tag}`, name: "Français", active: true, createdAt: now });
  for (const [id, name, cls] of TEACHERS) {
    const uid = `${f.tag}-${id}`;
    await f.put(`users/${uid}`, { id: uid, role: "teacher", schoolId: f.school, name, email: `${uid}@example.invalid`, status: "active", active: true });
    await f.put(`teachers/${id}-${f.tag}`, { ...base, id: `${id}-${f.tag}`, userId: uid, status: "active", active: true, createdAt: now, updatedAt: now });
    await f.put(`pedagogicalAssignments/a-${id}-${f.tag}`, { ...base, id: `a-${id}-${f.tag}`, teacherId: `${id}-${f.tag}`, subjectId: `fr-${f.tag}`, classId: classId(cls), weeklyPeriods: 4, blockSize: 1, active: true, createdAt: now, updatedAt: now });
  }
  // Élèves : seulement dans les classes dont la section est certaine (les élèves portent toujours leur section).
  for (const [id, name, section] of CLASSES) if (section) {
    await f.put(`students/e-${id}-${f.tag}`, { ...base, id: `e-${id}-${f.tag}`, matricule: `M-${id}`, nom: "Ilunga", postnom: "Ilunga", prenom: `Élève ${name}`, sexe: "F", className: name, classId: classId(id), section, status: "ACTIVE", birthDate: "2014-01-01", address: "", phone: "" });
  }
  const periodIds: Record<string, string> = {};
  let order = 1;
  for (const [id, , section] of CLASSES) {
    if (periodIds[section]) continue;
    periodIds[section] = `p-${section || "amb"}-${f.tag}`;
    const targets = CLASSES.filter(([, , s]) => s === section).map(([cid]) => `${classId(cid)}|monday`);
    await f.put(`schedulePeriods/${periodIds[section]}`, { ...base, id: periodIds[section], label: PERIOD_LABEL[section], startTime: `0${7 + order}:00`.slice(-5), endTime: `0${7 + order}:50`.slice(-5), order, type: "course", vacation: "morning", dayScope: "weekdays", targetPairs: targets, active: true, createdBy: "fixture", createdAt: now, updatedAt: now });
    order += 1;
    void id;
  }
  for (const [version, status, published] of [[5, "PUBLISHED", true], [7, "VALID", false]] as const) {
    const scheduleId = `tt-v${version}-${f.tag}`;
    await f.put(`timetables/${scheduleId}`, { ...base, id: scheduleId, version, status, activeDraft: false, activePublished: published, persistenceState: "COMPLETE", workflowVersion: 1, createdBy: "fixture", createdAt: now, updatedAt: now, generationMetadata: { generatedAt: now, entryCount: TEACHERS.length } });
    for (const [id, , cls] of TEACHERS) {
      await f.put(`timetableEntries/${scheduleId}-${id}`, { ...base, id: `${scheduleId}-${id}`, scheduleId, classId: classId(cls), teacherId: `${id}-${f.tag}`, subjectId: `fr-${f.tag}`, assignmentId: `a-${id}-${f.tag}`, periodId: periodIds[SECTION_OF[cls]], dayOfWeek: "monday", active: true, createdAt: now, updatedAt: now });
    }
  }
  const accounts = [
    ["dirprim", "study_director", { studyFunction: "primary_director", sectionIds: ["Primaire"], section: "Primaire" }],
    ["dirmat", "study_director", { studyFunction: "nursery_director", sectionIds: ["Maternelle"], section: "Maternelle" }],
    ["dirsec", "study_director", { studyFunction: "director_of_studies", sectionIds: ["CTEB", "Secondaire"], section: "CTEB" }],
    ["pedago", "pedagogical_advisor", { sectionIds: ["CTEB", "Secondaire"], section: "CTEB" }],
    ["orient", "orientation_advisor", { sectionIds: ["CTEB", "Secondaire"], section: "CTEB" }],
  ] as const;
  for (const [key, role, extra] of accounts) {
    const uid = `${f.tag}-${key}`;
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role, schoolId: f.school, name: `Compte fictif ${key}`, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year, ...extra });
  }
  // L'horaire publié se lit en GET avec des paramètres : petit relais local vers le vrai code du serveur.
  const prepare = async (context: import("@playwright/test").BrowserContext) => {
    await context.route("**/api/manage-teacher-availability-request**", async (route) => {
      const url = new URL(route.request().url());
      let status = 200, body = "{}";
      await availabilityHandler({ method: "GET", headers: { authorization: route.request().headers().authorization || "" }, query: Object.fromEntries(url.searchParams) } as never, {
        set statusCode(value: number) { status = value; }, setHeader() {}, end(value: string) { body = value; },
      } as never);
      await route.fulfill({ status, contentType: "application/json", body });
    });
  };
  try {
    for (const [key, , extra] of accounts.slice(0, 3)) {
      const sections = [...extra.sectionIds];
      const { page, context } = await f.session(browser, key, handlers, undefined, prepare);
      try {
        page.setDefaultTimeout(60_000);
        await expect(page.getByRole("heading", { name: "Direction des études" })).toBeVisible({ timeout: 90_000 });
        await check(page, sections, `${key}-accueil`);
        await bottomTab(page, "Enseignants");
        await expect(page.getByText("Chargement", { exact: false }).first()).toBeHidden({ timeout: 60_000 }).catch(() => undefined);
        await check(page, sections, `${key}-enseignants`);
        await bottomTab(page, "Horaires");
        await check(page, sections, `${key}-horaires`);
        await openMenuDrawer(page, "Publication des cotes");
        await check(page, sections, `${key}-publication-cotes`);
        await closeDrawer(page);
        await openMenuDrawer(page, "Périodes & tranches horaires");
        await check(page, sections, `${key}-periodes`);
        await closeDrawer(page);
      } finally { await context.close(); }
    }
    {
      const { page, context } = await f.session(browser, "pedago", handlers, undefined, prepare);
      try {
        page.setDefaultTimeout(60_000);
        await bottomTab(page, "Enseignants");
        await expect(page.getByText("Tamufu Tamufu Raphaël").first()).toBeVisible({ timeout: 60_000 });
        await expect.soft(page.getByText("0 cours", { exact: false })).toHaveCount(0);
        await check(page, ["CTEB", "Secondaire"], "pedago-enseignants");
        await bottomTab(page, "Horaires");
        await expect(page.getByText("non autorisée", { exact: false })).toHaveCount(0, { timeout: 30_000 });
        await expect(page.getByText("Ngoy Cteb").first()).toBeVisible({ timeout: 60_000 });
        await check(page, ["CTEB", "Secondaire"], "pedago-horaires");
        await bottomTab(page, "Accueil");
        await check(page, ["CTEB", "Secondaire"], "pedago-accueil");
      } finally { await context.close(); }
    }
    {
      const { page, context } = await f.session(browser, "orient", handlers, undefined, prepare);
      try {
        page.setDefaultTimeout(60_000);
        await bottomTab(page, "Élèves");
        await expect(page.getByText("Ilunga Ilunga Élève 1ère Littéraire").first()).toBeVisible({ timeout: 60_000 });
        await check(page, ["CTEB", "Secondaire"], "orient-eleves");
        await bottomTab(page, "Résultats");
        await check(page, ["CTEB", "Secondaire"], "orient-resultats");
      } finally { await context.close(); }
    }
  } finally {
    await f.cleanup();
  }
});

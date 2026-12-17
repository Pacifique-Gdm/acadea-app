import { mkdir } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import teacherAvailabilityHandler from "../api/_lib/teacherAvailabilityHandler.js";
import { fixture } from "./support/emulatorRecipe";

// 17/12/2026 (lot 4, décision de Pacifique) : un seul horaire « CTEB + Secondaire ».
// Captures 320, 430 et 1366 de l'onglet Horaires (Directeur des études, Préfet, Administrateur, compte CTEB seul).
// Émulateur local seulement, données fictives. Images dans captures/lot4/ (jamais enregistrées dans Git).
const now = "2026-12-17T08:00:00.000Z";
const OUT = "captures/lot4";
const CLASSES = [
  { key: "p", name: "1ère Primaire", section: "Primaire", teacher: "tb", subject: "Calcul", period: "p8" },
  { key: "c", name: "7ème EB", section: "CTEB", teacher: "ta", subject: "Mathématiques", period: "p9" },
  { key: "h", name: "1ère Humanité Scientifique", section: "Secondaire", teacher: "ta", subject: "Physique", period: "p10" },
] as const;
const TEACHERS = { ta: "Mwamba Kabongo Jean-Pierre", tb: "Tshibola Ngalula Marie" } as const;
const ACCOUNTS = [
  ["directeur", "study_director", {}, ["CTEB", "Secondaire"]],
  ["prefet", "study_director", { studyFunction: "prefect_of_studies" }, ["CTEB", "Secondaire"]],
  ["administrateur", "school_admin", {}, []],
  ["directeur-cteb", "study_director", {}, ["CTEB"]],
] as const;

async function shoot(page: Page, name: string, widths: readonly number[] = [320, 430, 1366]) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse, [data-testid="value-skeleton"]');
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 90_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: true });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${name} : débordement à ${width}`).toBeLessThanOrEqual(width);
    const text = await page.locator("body").innerText();
    expect.soft(text, `${name} : bouton Actualiser`).not.toMatch(/\bActualiser\b/);
  }
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await context.close();
});

test("lot 4 : horaire CTEB + Secondaire (captures 320, 430, 1366)", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed([]);
  await f.db.doc(`schools/${f.school}`).update({ schoolType: "Complexe scolaire", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  const base = { schoolId: f.school, schoolYearId: f.year };
  const stamp = { createdAt: now, updatedAt: now, createdBy: "fixture" };
  for (const [key, label, start, end, order] of [["p8", "Première", "08:00", "09:00", 1], ["p9", "Deuxième", "09:00", "10:00", 2], ["p10", "Troisième", "10:00", "11:00", 3]] as const) {
    await f.put(`schedulePeriods/${key}-${f.tag}`, { ...base, id: `${key}-${f.tag}`, label, startTime: start, endTime: end, order, type: "course", active: true, ...stamp });
  }
  for (const [key, fullName] of Object.entries(TEACHERS)) await f.put(`teachers/${key}-${f.tag}`, { ...base, id: `${key}-${f.tag}`, fullName, status: "active", active: true, ...stamp });
  const metadata = { algorithm: "deterministic-backtracking", exploredBranches: 1, durationMs: 1, maxSameAssignmentPeriodsPerDay: 2 };
  const timetable = (id: string, extra: Record<string, unknown>) => ({ ...base, id, version: 2, status: "PUBLISHED", activeDraft: false, activePublished: true, persistenceState: "COMPLETE", generationMetadata: metadata, publishedAt: now, ...stamp, ...extra });
  await f.put(`timetables/${f.tag}-ecole`, timetable(`${f.tag}-ecole`, { version: 1 }));
  await f.put(`timetables/${f.tag}-cteb`, timetable(`${f.tag}-cteb`, { sectionId: "CTEB", sectionGroup: "CTEB+Secondaire" }));
  await f.put(`timetables/${f.tag}-sec`, timetable(`${f.tag}-sec`, { sectionId: "Secondaire", sectionGroup: "CTEB+Secondaire" }));
  for (const row of CLASSES) {
    const classId = `c-${row.key}-${f.tag}`, subjectId = `s-${row.key}-${f.tag}`, assignmentId = `a-${row.key}-${f.tag}`, teacherId = `${row.teacher}-${f.tag}`;
    await f.put(`subjects/${subjectId}`, { ...base, id: subjectId, name: row.subject, active: true, createdAt: now });
    await f.put(`classes/${classId}`, { ...base, id: classId, name: row.name, section: row.section, active: true, createdAt: now });
    await f.put(`pedagogicalAssignments/${assignmentId}`, { ...base, id: assignmentId, teacherId, subjectId, classId, weeklyPeriods: 1, blockSize: 1, active: true, ...stamp });
    const scheduleId = row.section === "CTEB" ? `${f.tag}-cteb` : row.section === "Secondaire" ? `${f.tag}-sec` : `${f.tag}-ecole`;
    for (const id of [scheduleId, `${f.tag}-ecole`].filter((item, index, all) => all.indexOf(item) === index)) {
      await f.put(`timetableEntries/${id}__${row.key}`, { ...base, id: `${id}__${row.key}`, scheduleId: id, assignmentId, teacherId, classId, subjectId, dayOfWeek: "monday", periodId: `${row.period}-${f.tag}`, roomId: null, active: true, ...stamp });
    }
  }
  // L'horaire de toute l'école n'est plus actif pour CTEB et Secondaire (le groupe a publié le sien).
  for (const [key, role, extra, sectionIds] of ACCOUNTS) {
    const uid = `${f.tag}-${key}`;
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role, ...extra, schoolId: f.school, name: `Compte fictif ${key}`, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year,
      ...(sectionIds.length ? { sectionIds: [...sectionIds], section: sectionIds[0] } : {}) });
  }
  const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;
  // Horaire publié (lecture seule) : appel GET avec paramètres, servi par le vrai code du serveur.
  const publishedRoute = async (context: BrowserContext) => context.route("**/api/manage-teacher-availability-request**", async (route) => {
    const request = route.request(), url = new URL(request.url());
    let status = 200, payload = "{}";
    await teacherAvailabilityHandler({ method: request.method(), headers: { authorization: request.headers().authorization || "" }, query: Object.fromEntries(url.searchParams), body: request.postData() ? request.postDataJSON() : {} } as never, {
      set statusCode(value: number) { status = value; }, status(value: number) { status = value; return this; }, setHeader() {},
      end(value: string) { payload = value; }, json(value: unknown) { payload = JSON.stringify(value); return this; },
    } as never);
    return route.fulfill({ status, contentType: "application/json", body: payload });
  });
  const nav = (page: Page, label: string) => page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first().click();
  try {
    for (const [key] of ACCOUNTS) {
      const { page, context } = await f.session(browser, key, handlers, undefined, publishedRoute);
      if (key === "administrateur") {
        await nav(page, "Menu");
        const tool = page.locator('[data-menu-tool="publishedTimetable"]').first();
        if (!(await tool.isVisible().catch(() => false))) {
          const family = page.getByRole("button", { name: /École/ }).first();
          if (await family.getAttribute("aria-expanded") === "false") await family.click();
        }
        await tool.click();
        await expect(page.getByRole("cell", { name: /7ème EB/ }).first()).toBeVisible({ timeout: 60_000 });
        await shoot(page, `horaires-${key}`);
      } else {
        await nav(page, "Horaires");
        await expect(page.getByRole("heading", { name: "Horaires" })).toBeVisible({ timeout: 60_000 });
        await expect(page.getByText("Horaire CTEB + Secondaire").first()).toBeVisible({ timeout: 60_000 });
        await shoot(page, `horaires-${key}`);
      }
      await context.close();
    }
  } finally {
    await f.cleanup();
  }
});

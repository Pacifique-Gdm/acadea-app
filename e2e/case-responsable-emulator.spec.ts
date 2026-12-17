import { mkdir } from "node:fs/promises";
import { Timestamp } from "firebase-admin/firestore";
import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import provision from "../api/provision-school-account.js";
import manageSchool from "../api/manage-school.js";
import { fixture } from "./support/emulatorRecipe";

// 17/12/2026 (décision de Pacifique) : plus de case « Responsable des réglages de la section ».
// Le Directeur des études ET le Préfet d'études règlent tous les deux leur section, avec « Modifié par … ».
// Captures 320 et 1366 : fiche du personnel, calendrier, heures réservées, horaire (Directeur et Préfet).
// Émulateur local seulement, données fictives. Images dans captures/case-responsable/ (jamais enregistrées dans Git).
const now = "2026-12-17T08:00:00.000Z";
const OUT = "captures/case-responsable";
const ACCOUNTS = [
  ["directeur", "study_director", {}, ["CTEB", "Secondaire"]],
  ["prefet", "study_director", { studyFunction: "prefect_of_studies" }, ["CTEB", "Secondaire"]],
  ["administrateur", "school_admin", {}, []],
] as const;

async function shoot(page: Page, name: string) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse, [data-testid="value-skeleton"]');
  for (const width of [320, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 90_000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: true });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${name} : débordement à ${width}`).toBeLessThanOrEqual(width);
    const text = await page.locator("body").innerText();
    expect.soft(text, `${name} : bouton Actualiser`).not.toMatch(/\bActualiser\b/);
    expect.soft(text, `${name} : ancienne case`).not.toMatch(/Responsable des réglages|Géré par/);
  }
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await context.close();
});

test("plus de responsable de section : captures 320 et 1366", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed([]);
  await f.db.doc(`schools/${f.school}`).update({ schoolType: "Secondaire", educationLevels: ["CTEB", "Secondaire"] });
  const base = { schoolId: f.school, schoolYearId: f.year };
  const uid = (key: string) => `${f.tag}-${key}`;
  const stamp = { createdAt: now, updatedAt: now, createdBy: "fixture" };
  for (const [key, label, start, end, order] of [["p8", "Première", "08:00", "09:00", 1], ["p9", "Deuxième", "09:00", "10:00", 2]] as const) {
    await f.put(`schedulePeriods/${key}-${f.tag}`, { ...base, id: `${key}-${f.tag}`, label, startTime: start, endTime: end, order, type: "course", active: true, ...stamp });
  }
  await f.put(`teachers/ta-${f.tag}`, { ...base, id: `ta-${f.tag}`, fullName: "Mwamba Kabongo Jean-Pierre", status: "active", active: true, ...stamp });
  // Brouillon CTEB + Secondaire commencé par le Préfet : le Directeur voit « Commencé par … » et « Continuer ».
  const metadata = { algorithm: "deterministic-backtracking", exploredBranches: 1, durationMs: 1, maxSameAssignmentPeriodsPerDay: 2 };
  for (const section of ["CTEB", "Secondaire"]) {
    const id = `${f.tag}-${section}`;
    await f.put(`timetables/${id}`, { ...base, id, version: 1, status: "DRAFT", activeDraft: true, persistenceState: "COMPLETE", sectionId: section, sectionGroup: "CTEB+Secondaire", generationMetadata: metadata, createdAt: now, updatedAt: now, createdBy: uid("prefet") });
  }
  for (const row of [{ key: "c", name: "7ème EB", section: "CTEB", subject: "Mathématiques", period: "p8" }, { key: "h", name: "1ère Humanité Scientifique", section: "Secondaire", subject: "Physique", period: "p9" }]) {
    const classId = `c-${row.key}-${f.tag}`, subjectId = `s-${row.key}-${f.tag}`, assignmentId = `a-${row.key}-${f.tag}`, scheduleId = `${f.tag}-${row.section}`;
    await f.put(`subjects/${subjectId}`, { ...base, id: subjectId, name: row.subject, active: true, createdAt: now });
    await f.put(`classes/${classId}`, { ...base, id: classId, name: row.name, section: row.section, active: true, createdAt: now });
    await f.put(`pedagogicalAssignments/${assignmentId}`, { ...base, id: assignmentId, teacherId: `ta-${f.tag}`, subjectId, classId, weeklyPeriods: 1, blockSize: 1, active: true, ...stamp });
    await f.put(`timetableEntries/${scheduleId}__${row.key}`, { ...base, id: `${scheduleId}__${row.key}`, scheduleId, assignmentId, teacherId: `ta-${f.tag}`, classId, subjectId, dayOfWeek: "monday", periodId: `${row.period}-${f.tag}`, roomId: null, active: true, ...stamp });
  }
  // Calendrier changé par le Préfet ; heure réservée changée par le Directeur.
  await f.put(`schoolCalendars/${f.year}`, { ...base, status: "draft", updatedAt: now, updatedBy: uid("prefet"), sectionStatus: { CTEB: "draft", Secondaire: "draft" } });
  const day = Timestamp.fromDate(new Date("2026-12-24T00:00:00Z"));
  await f.put(`schoolCalendars/${f.year}/events/noel-${f.tag}`, { ...base, id: `noel-${f.tag}`, title: "Congé de Noël", kind: "holiday", startsAt: day, endsAt: day, origin: "local", sectionIds: ["Secondaire"] });
  await f.put(`timetableBlocks/${f.school}__${f.year}`, { ...base, blocks: [{ id: `recre-${f.tag}`, label: "Récréation", section: "Secondaire", days: ["monday", "tuesday"], ranges: [{ startTime: "10:00", endTime: "10:15" }], updatedAt: now, updatedBy: uid("directeur") }], updatedAt: now, updatedBy: uid("directeur") });
  // Ancien responsable encore enregistré : il ne bloque plus personne et n'est pas effacé.
  const oldChoice = { schoolId: f.school, managers: { Secondaire: { userId: uid("prefet"), updatedAt: now, updatedBy: "fixture" } }, updatedAt: now, updatedBy: "fixture" };
  await f.put(`sectionSettingsManagers/${f.school}`, oldChoice);
  for (const [key, role, extra, sectionIds] of ACCOUNTS) {
    f.accounts[key] = { uid: uid(key), email: `${uid(key)}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid(key), { role, schoolId: f.school });
    await f.put(`users/${uid(key)}`, { id: uid(key), role, ...extra, schoolId: f.school, name: `Compte fictif ${key}`, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year,
      ...(sectionIds.length ? { sectionIds: [...sectionIds], section: sectionIds[0] } : {}) });
  }
  const handlers = { "/api/manage-teacher-grading": manageTeacherGrading, "/api/provision-school-account": provision, "/api/manage-school": manageSchool } as never;
  const nav = (page: Page, label: string) => page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first().click();
  const openTool = async (page: Page, key: string) => {
    await nav(page, "Menu");
    const tool = page.locator(`[data-menu-tool="${key}"]`).first();
    if (!(await tool.isVisible().catch(() => false))) {
      const family = page.getByRole("button", { name: /École et organisation/ }).first();
      if (await family.getAttribute("aria-expanded") === "false") await family.click();
    }
    await tool.click();
  };
  try {
    for (const [key] of ACCOUNTS) {
      const { page, context } = await f.session(browser, key, handlers);
      page.setDefaultTimeout(60_000);
      if (key === "administrateur") {
        await page.getByRole("button", { name: "Menu", exact: true }).last().click();
        await page.getByRole("button", { name: /^Personnes/ }).click();
        await page.getByRole("button", { name: /Personnels/ }).click();
        await page.getByRole("button", { name: "Compte fictif prefet", exact: true }).click();
        await expect(page.getByRole("dialog").last()).toBeVisible();
        await shoot(page, "fiche-personnel-prefet");
      } else {
        await nav(page, "Horaires");
        await expect(page.getByRole("heading", { name: "Horaires" })).toBeVisible();
        await page.getByLabel("Section de l’horaire").selectOption({ label: "Section CTEB + Secondaire" });
        await expect(page.locator('[data-draft-started="true"]').first()).toContainText("Commencé par Compte fictif prefet", { timeout: 90_000 });
        if (key === "directeur") await expect(page.getByRole("button", { name: "Continuer", exact: true })).toBeVisible();
        else await expect(page.getByRole("button", { name: "Continuer", exact: true })).toHaveCount(0);
        await shoot(page, `horaire-${key}`);
        await openTool(page, "calendar");
        await expect(page.locator('[data-modified-by="true"]').filter({ hasText: "Modifié par Compte fictif prefet" }).first()).toBeVisible({ timeout: 90_000 });
        await shoot(page, `calendrier-${key}`);
        await page.keyboard.press("Escape");
        await openTool(page, "periods");
        await expect(page.locator('[data-modified-by="true"]').filter({ hasText: "Modifié par Compte fictif directeur" }).first()).toBeVisible({ timeout: 90_000 });
        await shoot(page, `heures-reservees-${key}`);
      }
      await context.close();
    }
    // Rien n'a été effacé ni réécrit dans l'ancienne fiche.
    expect((await f.db.doc(`sectionSettingsManagers/${f.school}`).get()).data()).toEqual({ ...oldChoice, fixtureId: f.tag });
  } finally {
    await f.db.doc(`sectionSettingsManagers/${f.school}`).delete().catch(() => undefined);
    await f.db.doc(`timetableBlocks/${f.school}__${f.year}`).delete().catch(() => undefined);
    await f.db.doc(`schoolCalendars/${f.year}/events/noel-${f.tag}`).delete().catch(() => undefined);
    await f.db.doc(`schoolCalendars/${f.year}`).delete().catch(() => undefined);
    await f.cleanup();
  }
});

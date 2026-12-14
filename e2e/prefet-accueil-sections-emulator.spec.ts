import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { fixture } from "./support/emulatorRecipe";

// 14/12/2026 (1.74.7, Accueil du Préfet par section) : captures 320 et 1366 de l'Accueil de deux Préfets fictifs.
// Préfet limité au Primaire : jamais une classe, un élève ou un enseignant du Secondaire. Préfet de toutes les
// sections : toute l'école. Données fictives seulement.
const now = "2026-12-14T08:00:00.000Z";
const CLASSES = [
  { key: "pri", name: "3ème Primaire", section: "Primaire", nom: "Kalala", prenom: "Primaire", teacher: "Mwamba Primaire" },
  { key: "sec", name: "1ère Humanité", section: "Secondaire", nom: "Kalala", prenom: "Secondaire", teacher: "Tamufu Secondaire" },
] as const;
const PREFETS = [
  ["prefet-primaire", ["Primaire"]],
  ["prefet-tout", ["Maternelle", "Primaire", "CTEB", "Secondaire"]],
] as const;

async function capture(page: Page, name: string) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse');
  let text = "";
  for (const [width, height] of [[320, 760], [1366, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 90_000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`), fullPage: true });
    // Rien ne déborde à 320 : la page ne défile jamais de côté.
    if (width === 320) expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${name} : débordement à 320`).toBeLessThanOrEqual(320);
    text = await page.locator("body").innerText();
  }
  return text;
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.waitForLoadState("networkidle", { timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

test("Accueil du Préfet : ses sections seulement, ou toute l'école (captures 320 et 1366)", async ({ browser }) => {
  test.setTimeout(600_000);
  const f = fixture();
  await f.seed([]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  await f.db.doc("schools/" + f.school).update({ schoolType: "Complet", educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] });
  await f.put(`subjects/fr-${f.tag}`, { ...base, id: `fr-${f.tag}`, name: "Français", active: true, createdAt: now });
  for (const row of CLASSES) {
    const classId = `${row.key}-${f.tag}`;
    await f.put(`classes/${classId}`, { ...base, id: classId, name: row.name, section: row.section, active: true, createdAt: now });
    await f.put(`students/e-${row.key}-${f.tag}`, { ...base, id: `e-${row.key}-${f.tag}`, matricule: `M-${row.key}`, nom: row.nom, postnom: "", prenom: row.prenom, sexe: "F", className: row.name, classId, section: row.section, status: "ACTIVE", birthDate: "2014-01-01", address: "", phone: "" });
    const uid = `${f.tag}-t-${row.key}`;
    await f.put(`users/${uid}`, { id: uid, role: "teacher", schoolId: f.school, name: row.teacher, email: `${uid}@example.invalid`, status: "active", active: true, sectionIds: [row.section], section: row.section });
    await f.put(`teachers/t-${row.key}-${f.tag}`, { ...base, id: `t-${row.key}-${f.tag}`, userId: uid, status: "active", active: true, createdAt: now, updatedAt: now });
    await f.put(`pedagogicalAssignments/a-${row.key}-${f.tag}`, { ...base, id: `a-${row.key}-${f.tag}`, teacherId: `t-${row.key}-${f.tag}`, subjectId: `fr-${f.tag}`, classId, weeklyPeriods: 4, blockSize: 1, active: true, createdAt: now, updatedAt: now });
  }
  for (const [key, sections] of PREFETS) {
    const uid = `${f.tag}-${key}`;
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, { role: "study_director", schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role: "study_director", studyFunction: "prefect_of_studies", schoolId: f.school, name: `Préfet fictif ${key}`, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year, sectionIds: [...sections], section: sections[0] });
  }
  const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;
  try {
    for (const [key, sections] of PREFETS) {
      const { page, context } = await f.session(browser, key, handlers);
      const text = await capture(page, `accueil-${key}`);
      if (sections.length === 1) {
        for (const hidden of ["1ère Humanité", "Kalala Secondaire", "Tamufu Secondaire"]) expect.soft(text.includes(hidden), `${key} : « ${hidden} » ne doit pas apparaître`).toBe(false);
      }
      await context.close();
    }
  } finally {
    await f.cleanup();
  }
});

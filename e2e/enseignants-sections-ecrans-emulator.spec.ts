import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { fixture } from "./support/emulatorRecipe";

// 14/12/2026 : portail du Directeur (Accueil, Enseignants, Horaires) : comptes enseignants lus section par section.
// Directeur à 1 section, Directrice à 2 sections, Préfet de toutes les sections : jamais « indisponible »,
// et jamais un enseignant hors de leurs sections. Captures 320 et 1366. Données fictives, émulateur seulement.
const now = "2026-12-14T08:00:00.000Z";
const ALL = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
const TEACHERS = [
  { key: "pri", name: "Mwamba Primaire", sectionIds: ["Primaire"], section: "Primaire", className: "3ème Primaire" },
  { key: "sec", name: "Tamufu Secondaire", sectionIds: ["Secondaire"], section: "Secondaire", className: "1ère Humanité" },
  { key: "mat", name: "Kapinga Maternelle", sectionIds: [], section: "Maternelle", className: "2ème Maternelle" },
  { key: "deux", name: "Ilunga Deux", sectionIds: ["Primaire", "Secondaire"], section: "Primaire", className: "4ème Primaire" },
  // Section principale Secondaire : la section du Directeur primaire n'est que dans la liste « sectionIds ».
  { key: "liste", name: "Kabeya Liste", sectionIds: ["Primaire", "Secondaire"], section: "Secondaire", className: "2ème Humanité" },
  // Anciens comptes sans aucune section : retrouvés par les classes de leurs cours.
  { key: "sansp", name: "Mbuyi Ancien", sectionIds: [], section: undefined, classSection: "Primaire", className: "5ème Primaire" },
  { key: "sanss", name: "Ngoy Ancien", sectionIds: [], section: undefined, classSection: "Secondaire", className: "3ème Humanité" },
] as const;
const ACCOUNTS = [
  { key: "dir1", fn: "primary_director", sections: ["Primaire"], sees: ["Mwamba Primaire", "Ilunga Deux", "Kabeya Liste", "Mbuyi Ancien"], hidden: ["Ngoy Ancien", "Tamufu Secondaire", "Kapinga Maternelle"] },
  { key: "dir2", fn: "nursery_director", sections: ["Maternelle", "Primaire"], sees: ["Mwamba Primaire", "Ilunga Deux", "Kabeya Liste", "Kapinga Maternelle", "Mbuyi Ancien"], hidden: ["Ngoy Ancien", "Tamufu Secondaire"] },
  { key: "prefet", fn: "prefect_of_studies", sections: ALL, sees: ["Mwamba Primaire", "Ilunga Deux", "Kabeya Liste", "Kapinga Maternelle", "Tamufu Secondaire", "Mbuyi Ancien", "Ngoy Ancien"], hidden: [] },
] as const;
const BROKEN = /indisponible|Chargement impossible|Impossible d.actualiser|permission/i;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.waitForLoadState("networkidle", { timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

async function capture(page: Page, name: string) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse');
  let text = "";
  for (const [width, height] of [[320, 760], [1366, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 90_000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`), fullPage: true });
    text = await page.locator("main").innerText();
  }
  return text;
}

async function openTab(page: Page, label: string) {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.getByRole("button", { name: label, exact: true }).filter({ visible: true }).first().click();
}

test("Portail du Directeur : enseignants par section, sans « indisponible » (captures 320 et 1366)", async ({ browser }) => {
  test.setTimeout(900_000);
  const f = fixture();
  await f.seed([]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  await f.db.doc("schools/" + f.school).update({ schoolType: "Mixte", educationLevels: ALL });
  await f.put(`subjects/fr-${f.tag}`, { ...base, id: `fr-${f.tag}`, name: "Français", active: true, createdAt: now });
  for (const row of TEACHERS) {
    const classId = `c-${row.key}-${f.tag}`;
    const classSection = "classSection" in row ? row.classSection : row.section;
    await f.put(`classes/${classId}`, { ...base, id: classId, name: row.className, section: classSection, active: true, createdAt: now });
    const uid = `${f.tag}-t-${row.key}`;
    await f.put(`users/${uid}`, { id: uid, role: "teacher", schoolId: f.school, name: row.name, email: `${uid}@example.invalid`, status: "active", active: true,
      ...(row.sectionIds.length ? { sectionIds: [...row.sectionIds] } : {}), ...(row.section ? { section: row.section } : {}) });
    await f.put(`teachers/t-${row.key}-${f.tag}`, { ...base, id: `t-${row.key}-${f.tag}`, userId: uid, status: "active", active: true, createdAt: now, updatedAt: now });
    await f.put(`pedagogicalAssignments/a-${row.key}-${f.tag}`, { ...base, id: `a-${row.key}-${f.tag}`, teacherId: `t-${row.key}-${f.tag}`, subjectId: `fr-${f.tag}`, classId, weeklyPeriods: 4, blockSize: 1, active: true, createdAt: now, updatedAt: now });
  }
  for (const account of ACCOUNTS) {
    const uid = `${f.tag}-${account.key}`;
    f.accounts[account.key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${account.key}!` };
    await f.auth.createUser(f.accounts[account.key]);
    await f.auth.setCustomUserClaims(uid, { role: "study_director", schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role: "study_director", studyFunction: account.fn, schoolId: f.school, name: `Compte fictif ${account.key}`, email: f.accounts[account.key].email,
      status: "active", active: true, activeSchoolYearId: f.year, sectionIds: [...account.sections], section: account.sections[0] });
  }
  const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;
  try {
    for (const account of ACCOUNTS) {
      const { page, context } = await f.session(browser, account.key, handlers);
      const accueil = await capture(page, `${account.key}-accueil`);
      expect.soft(accueil, `${account.key} : Accueil`).not.toMatch(BROKEN);
      await openTab(page, "Enseignants");
      const enseignants = await capture(page, `${account.key}-enseignants`);
      expect.soft(enseignants, `${account.key} : Enseignants`).not.toMatch(BROKEN);
      for (const name of account.sees) expect.soft(enseignants, `${account.key} voit ${name}`).toContain(name);
      for (const name of account.hidden) expect.soft(enseignants, `${account.key} ne voit pas ${name}`).not.toContain(name);
      await openTab(page, "Horaires");
      const horaires = await capture(page, `${account.key}-horaires`);
      expect.soft(horaires, `${account.key} : Horaires`).not.toMatch(BROKEN);
      for (const name of account.hidden) expect.soft(horaires, `${account.key} : Horaires sans ${name}`).not.toContain(name);
      await context.close();
    }
  } finally {
    await f.cleanup();
  }
});

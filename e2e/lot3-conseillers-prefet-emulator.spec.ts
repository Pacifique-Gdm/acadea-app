import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { fixture } from "./support/emulatorRecipe";

// 16/12/2026 (revue de Pacifique, lot 3) : captures 320, 430 et 1366 de l'Accueil du Conseiller pédagogique, du Conseiller
// d'orientation et du Préfet d'études (cartes à petites icônes, 3 par rangée), des « Enseignants » des Conseillers
// (petit tableau Classe | Cours | Périodes) et des « Élèves » (recherche, Classe/Section/Option, Valeur, PDF).
// Émulateur local seulement, données fictives. Images dans captures/lot3/ (jamais enregistrées dans Git).
const now = "2026-12-16T08:00:00.000Z";
const OUT = "captures/lot3";
const CLASSES = [
  { key: "a", name: "1ère Humanité Scientifique", option: "Scientifique", teacher: "Mwamba Kabongo Jean-Pierre", subject: "Mathématiques", periods: 6 },
  { key: "b", name: "2ème Humanité Littéraire", option: "Littéraire", teacher: "Tshibola Ngalula Marie", subject: "Français", periods: 5 },
  { key: "c", name: "3ème Humanité Pédagogie générale", option: "Pédagogie générale", teacher: "Mwamba Kabongo Jean-Pierre", subject: "Physique", periods: 4 },
] as const;
const ROLES = [
  ["pedagogique", "pedagogical_advisor", {}],
  ["orientation", "orientation_advisor", {}],
  ["prefet", "study_director", { studyFunction: "prefect_of_studies" }],
  // Même écran que le Préfet pour les cartes du bas (icônes ajoutées aussi) : captures demandées par la session mère.
  ["directeur", "study_director", {}],
] as const;

async function shoot(page: Page, name: string, widths: readonly number[] = [320, 430, 1366]) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse, [data-testid="value-skeleton"]');
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 700 ? 900 : 900 });
    await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 90_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: true });
    // Rien ne déborde : la page ne défile jamais de côté.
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
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("lot 3 : Conseillers et Préfet (captures 320, 430, 1366)", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed([]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  for (const row of CLASSES) {
    const classId = `c-${row.key}-${f.tag}`, subjectId = `s-${row.key}-${f.tag}`;
    await f.put(`subjects/${subjectId}`, { ...base, id: subjectId, name: row.subject, active: true, createdAt: now });
    await f.put(`classes/${classId}`, { ...base, id: classId, name: row.name, section: "Secondaire", option: row.option, active: true, createdAt: now });
    for (let index = 1; index <= 3; index += 1) {
      const id = `e-${row.key}${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `M-${row.key}${index}`, nom: index === 1 ? "Kalombo" : "Ilunga", postnom: "Mukendi", prenom: `Élève ${row.key.toUpperCase()}${index}`, sexe: index % 2 ? "F" : "M", className: row.name, classId, section: "Secondaire", option: row.option, status: "ACTIVE", birthDate: "2010-01-01", address: "", phone: "" });
    }
    const teacherKey = row.teacher.split(" ")[0].toLowerCase();
    const uid = `${f.tag}-t-${teacherKey}`;
    const teacherId = `t-${teacherKey}-${f.tag}`;
    if (row.key !== "c") {
      await f.put(`users/${uid}`, { id: uid, role: "teacher", schoolId: f.school, name: row.teacher, email: `${uid}@example.invalid`, status: "active", active: true, sectionIds: ["Secondaire"], section: "Secondaire" });
      await f.put(`teachers/${teacherId}`, { ...base, id: teacherId, userId: uid, status: "active", active: true, createdAt: now, updatedAt: now });
    }
    await f.put(`pedagogicalAssignments/a-${row.key}-${f.tag}`, { ...base, id: `a-${row.key}-${f.tag}`, teacherId, subjectId, classId, weeklyPeriods: row.periods, blockSize: 1, active: true, createdAt: now, updatedAt: now });
  }
  for (const [key, role, extra] of ROLES) {
    const uid = `${f.tag}-${key}`;
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role, ...extra, schoolId: f.school, name: `Compte fictif ${key}`, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year, sectionIds: ["Secondaire"], section: "Secondaire" });
  }
  const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;
  const nav = (page: Page, label: string) => page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first().click();
  try {
    for (const [key] of ROLES) {
      const { page, context } = await f.session(browser, key, handlers);
      await shoot(page, `accueil-${key}`);
      if (key === "prefet" || key === "directeur") {
        // La page défile à l'intérieur : capture du bas (cartes du bas) à 320 et 430.
        for (const width of [320, 430]) {
          await page.setViewportSize({ width, height: 900 });
          await page.locator("main").evaluate((main) => main.scrollTo(0, main.scrollHeight));
          await page.waitForTimeout(500);
          await page.screenshot({ path: `${OUT}/accueil-${key}-bas-${width}.png` });
        }
      }
      if (key === "pedagogique") {
        await nav(page, "Enseignants");
        await expect(page.getByRole("columnheader", { name: "Périodes" }).first()).toBeVisible({ timeout: 60_000 });
        await shoot(page, "enseignants-pedagogique");
        await nav(page, "Menu");
        const family = page.getByRole("button", { name: /Pédagogie/ }).first();
        if (await family.getAttribute("aria-expanded") === "false") await family.click();
        await page.locator('[data-menu-tool="students"]').click();
        await expect(page.getByLabel("Valeur", { exact: true }).last()).toBeVisible({ timeout: 60_000 });
        await shoot(page, "eleves-pedagogique");
        await page.getByLabel("Filtre", { exact: true }).last().selectOption("option");
        // L'option n'arrive que si le serveur l'envoie (api/_lib/advisors.js) : sinon « Aucune option ».
        if (await page.getByLabel("Valeur", { exact: true }).last().locator("option", { hasText: "Scientifique" }).count()) await page.getByLabel("Valeur", { exact: true }).last().selectOption("Scientifique");
        await shoot(page, "eleves-pedagogique-option", [320, 1366]);
      }
      if (key === "orientation") {
        await nav(page, "Élèves");
        await expect(page.getByLabel("Valeur", { exact: true }).last()).toBeVisible({ timeout: 60_000 });
        await shoot(page, "eleves-orientation");
      }
      await context.close();
    }
  } finally {
    await f.cleanup();
  }
});

import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageTeacherGrading from "../api/manage-teacher-grading.js";
import { fixture } from "./support/emulatorRecipe";

// 17/12/2026 (lot C) : la Direction écrit aussi les fiches de visite et les notes de suivi.
// Captures 320 et 430 : Préfet (nouvelle fiche, liste avec « Créé par »), Conseiller pédagogique qui voit la fiche
// du Préfet, notes de suivi du Préfet et Conseiller d'orientation qui voit la note du Préfet.
// Émulateur local seulement, données fictives. Images dans captures/lot-c/ (jamais enregistrées dans Git).
const now = "2026-12-17T07:00:00.000Z";
const OUT = "captures/lot-c";

async function shoot(page: Page, name: string, widths: readonly number[] = [320, 430]) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse, [data-testid="value-skeleton"]');
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await expect(loading, `${name} : chargement encore affiché`).toHaveCount(0, { timeout: 90_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: true });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${name} : débordement à ${width}`).toBeLessThanOrEqual(width);
    // Aucun élément du tiroir ne dépasse à droite.
    expect.soft(await page.evaluate((w) => [...document.querySelectorAll("[role=dialog] *")].filter((el) => el.getBoundingClientRect().right > w + 1).length, width), `${name} : élément qui dépasse à ${width}`).toBe(0);
    expect.soft(await page.locator("body").innerText(), `${name} : bouton Actualiser`).not.toMatch(/\bActualiser\b/);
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

test("lot C : fiches de visite et notes de suivi écrites par la Direction (captures 320 et 430)", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed([]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  const classId = `c-a-${f.tag}`, subjectId = `s-a-${f.tag}`, teacherId = `t-a-${f.tag}`, teacherUid = `${f.tag}-t-a`;
  await f.put(`subjects/${subjectId}`, { ...base, id: subjectId, name: "Mathématiques", active: true, createdAt: now });
  await f.put(`classes/${classId}`, { ...base, id: classId, name: "1ère Humanité Scientifique", section: "Secondaire", option: "Scientifique", active: true, createdAt: now });
  await f.put(`users/${teacherUid}`, { id: teacherUid, role: "teacher", schoolId: f.school, name: "Mwamba Kabongo Jean-Pierre", email: `${teacherUid}@example.invalid`, status: "active", active: true, sectionIds: ["Secondaire"], section: "Secondaire" });
  await f.put(`teachers/${teacherId}`, { ...base, id: teacherId, userId: teacherUid, status: "active", active: true, createdAt: now, updatedAt: now });
  await f.put(`pedagogicalAssignments/a-a-${f.tag}`, { ...base, id: `a-a-${f.tag}`, teacherId, subjectId, classId, weeklyPeriods: 6, blockSize: 1, active: true, createdAt: now, updatedAt: now });
  const studentId = `e-a1-${f.tag}`;
  await f.put(`students/${studentId}`, { ...base, id: studentId, matricule: "M-A1", nom: "Kalombo", postnom: "Mukendi", prenom: "Grâce", sexe: "F", className: "1ère Humanité Scientifique", classId, section: "Secondaire", option: "Scientifique", status: "ACTIVE", birthDate: "2010-01-01", address: "", phone: "" });
  const ROLES = [
    ["prefet", "study_director", { studyFunction: "prefect_of_studies", name: "Ilunga Mbayo Patrick" }],
    ["pedagogique", "pedagogical_advisor", { name: "Mbuyi Tshilanda Agnès" }],
    ["orientation", "orientation_advisor", { name: "Tshala Ngoie Albert" }],
  ] as const;
  for (const [key, role, extra] of ROLES) {
    const uid = `${f.tag}-${key}`;
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role, ...extra, schoolId: f.school, email: f.accounts[key].email, status: "active", active: true, activeSchoolYearId: f.year, sectionIds: ["Secondaire"], section: "Secondaire" });
  }
  const handlers = { "/api/manage-teacher-grading": manageTeacherGrading } as never;
  const nav = (page: Page, label: string) => page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first().click();
  const openTool = async (page: Page, key: string) => {
    await nav(page, "Menu");
    const family = page.getByRole("button", { name: /Pédagogie/ }).first();
    if (await family.getAttribute("aria-expanded") === "false") await family.click();
    await page.locator(`[data-menu-tool="${key}"]`).click();
  };
  try {
    // 1. Préfet : nouvelle fiche de visite, puis la liste avec « Créé par ».
    {
      const { page, context } = await f.session(browser, "prefet", handlers);
      await page.waitForTimeout(3000);
      await openTool(page, "classVisits");
      const dialog = page.getByRole("dialog").last();
      await expect(dialog.getByText("Vos fiches de visite et celles du Conseiller pédagogique")).toBeVisible({ timeout: 60_000 });
      await dialog.getByRole("button", { name: "Nouvelle fiche de visite" }).click();
      await dialog.getByLabel("Classe").selectOption(classId);
      await dialog.getByLabel("Enseignant").selectOption(teacherId);
      await dialog.getByLabel("Cours").selectOption(subjectId);
      await dialog.getByLabel("Points forts").fill("Leçon bien préparée, élèves attentifs.");
      await dialog.getByLabel("Conseils").fill("Donner plus d'exercices au tableau.");
      await shoot(page, "prefet-nouvelle-fiche");
      await dialog.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await expect(dialog.getByText("Créé par Ilunga Mbayo Patrick, Préfet d'études")).toBeVisible({ timeout: 60_000 });
      await shoot(page, "prefet-liste-fiches");
      await dialog.getByRole("button", { name: "Voir la fiche" }).first().click();
      await expect(dialog.locator("[data-visit-detail]")).toBeVisible();
      await shoot(page, "prefet-detail-fiche");
      await page.keyboard.press("Escape").catch(() => undefined);
      await context.close();
    }
    // 2. Préfet : nouvelle note de suivi, puis la liste avec « Créé par ».
    {
      const { page, context } = await f.session(browser, "prefet", handlers);
      await openTool(page, "orientationNotes");
      const dialog = page.getByRole("dialog").last();
      await dialog.getByRole("button", { name: "Nouvelle note de suivi" }).click();
      await dialog.getByLabel("Élève", { exact: true }).fill("Kalombo");
      await dialog.getByRole("button", { name: /Kalombo/ }).first().click();
      await dialog.getByLabel("Note", { exact: true }).fill("Entretien : souhaite poursuivre en sciences.");
      await shoot(page, "prefet-nouvelle-note");
      await dialog.getByRole("button", { name: "Enregistrer la note" }).click();
      await expect(dialog.getByText("Créé par Ilunga Mbayo Patrick, Préfet d'études")).toBeVisible({ timeout: 60_000 });
      await shoot(page, "prefet-liste-notes");
      await context.close();
    }
    // 3. Conseiller pédagogique : il voit la fiche du Préfet.
    {
      const { page, context } = await f.session(browser, "pedagogique", handlers);
      await nav(page, "Visites");
      await expect(page.getByText("Créé par Ilunga Mbayo Patrick, Préfet d'études")).toBeVisible({ timeout: 60_000 });
      await shoot(page, "conseiller-voit-fiche-prefet");
      await context.close();
    }
    // 4. Conseiller d'orientation : il voit la note du Préfet.
    {
      const { page, context } = await f.session(browser, "orientation", handlers);
      await nav(page, "Suivi");
      await expect(page.getByText("Créé par Ilunga Mbayo Patrick, Préfet d'études")).toBeVisible({ timeout: 60_000 });
      await shoot(page, "orientation-voit-note-prefet");
      await context.close();
    }
  } finally {
    await f.cleanup();
  }
});

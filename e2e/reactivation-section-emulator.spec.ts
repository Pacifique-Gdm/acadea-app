import { expect, test, type Locator, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import { fixture, invoke } from "./support/emulatorRecipe";

// 14/12/2026 (oui de Pacifique, « Oui, code (a) ») : réactiver un compte d'un rôle à sections qui n'a aucune section
// = choisir sa section dans la fenêtre de réactivation. Données fictives, émulateur seulement.
const ALL = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.waitForLoadState("networkidle", { timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

async function settled(page: Page) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse');
  await expect(loading).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByText(/Chargement|Ouverture du/).filter({ visible: true })).toHaveCount(0, { timeout: 90_000 });
  await page.waitForTimeout(600);
}

async function shots(page: Page, scope: Locator, name: string) {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await settled(page);
    await scope.screenshot({ path: test.info().outputPath(`${name}-${width}.png`) });
  }
}

test("réactiver un Caissier sans section : la section est demandée, puis enregistrée", async ({ browser }) => {
  test.setTimeout(600_000);
  const f = fixture();
  try {
    await f.seed(["school_admin"]);
    await f.db.doc(`schools/${f.school}`).update({ educationLevels: ALL, schoolType: "Mixte" });
    const uid = `${f.tag}-caisse`;
    f.accounts.caisse = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-caisse!` };
    await f.auth.createUser({ ...f.accounts.caisse, disabled: true });
    await f.auth.setCustomUserClaims(uid, { role: "cashier", schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role: "cashier", schoolId: f.school, name: "Compte fictif caisse", email: f.accounts.caisse.email, phone: "0990000002",
      status: "inactive", active: false, archivedAt: "2026-12-01T08:00:00.000Z", activeSchoolYearId: f.year });

    // Serveur : sans section choisie, refus clair et rien ne change.
    const refused = await invoke(provision as never, await f.token("school_admin"), { action: "reactivate-personnel", schoolId: f.school, personnelId: uid });
    expect(refused.status).toBe(400);
    expect(String((refused.payload as { error?: string }).error)).toContain("Choisissez au moins une section.");
    expect((await f.db.doc(`users/${uid}`).get()).data()?.status).toBe("inactive");

    const { page, context } = await f.session(browser, "school_admin", { "/api/provision-school-account": provision });
    try {
      page.setDefaultTimeout(60_000);
      await page.getByRole("button", { name: "Menu", exact: true }).last().click();
      await page.locator('[data-menu-family="personnes"] > button').click();
      await page.getByRole("button", { name: /Personnels/ }).first().click();
      await page.getByRole("button", { name: /Statut : Actifs/ }).click();
      await page.getByRole("option", { name: "Archivés" }).click();
      await page.getByRole("button", { name: "Compte fictif caisse", exact: true }).click();
      await settled(page);
      await page.getByRole("button", { name: /^Actions/ }).click();
      await page.getByRole("menuitem", { name: /Réactiver/ }).click();
      const dialog = page.getByRole("dialog", { name: "Désarchiver ce personnel ?" });
      await expect(dialog.getByText("Ce compte n'a aucune section. Choisissez sa section avant de le réactiver.")).toBeVisible();
      await dialog.getByRole("textbox", { name: "Confirmation" }).fill("DÉSARCHIVER PERSONNEL");
      await expect(dialog.getByRole("button", { name: "Désarchiver", exact: true })).toBeDisabled();
      await shots(page, dialog, "1-reactivation-section-demandee");
      await page.setViewportSize({ width: 1440, height: 900 });
      // 16/12/2026 (Pacifique) : plus de bouton « Toutes les sections » ; les quatre sections sont cochées dans la liste.
      await expect(dialog.getByText("Sections *", { exact: true })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Toutes les sections" })).toHaveCount(0);
      await dialog.locator('button[aria-haspopup="listbox"]').click();
      for (const name of ["Maternelle", "Primaire", "CTEB", "Secondaire"]) await page.getByRole("option", { name }).click();
      await page.keyboard.press("Escape").catch(() => undefined);
      await expect(dialog.getByRole("button", { name: "Désarchiver", exact: true })).toBeEnabled();
      await shots(page, dialog, "2-reactivation-section-choisie");
      await dialog.getByRole("button", { name: "Désarchiver", exact: true }).click();
      await expect(page.getByText("Personnel réactivé avec succès.")).toBeVisible();
      await expect.poll(async () => (await f.db.doc(`users/${uid}`).get()).data()?.sectionIds).toEqual(ALL);
      expect((await f.db.doc(`users/${uid}`).get()).data()).toMatchObject({ status: "active", active: true, section: "Maternelle" });
    } finally { await context.close(); }
  } finally { await f.cleanup(); }
});

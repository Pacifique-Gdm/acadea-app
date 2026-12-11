import { expect, test } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// 11/12/2026 (accord de Pacifique) : icônes des 6 cartes de l'Accueil du Super admin ; à 1366, le nombre commence
// au pixel près au début du titre (à droite de l'icône) ; à 320, 3 cartes par ligne et rien ne déborde.
test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.getByPlaceholder("email@ecole.com").waitFor({ timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

test("Super admin : icônes de l'Accueil à 320 et 1366", async ({ browser }) => {
  test.setTimeout(240_000);
  const f = fixture();
  await f.seed(["super_admin"]);
  const { page, context } = await f.session(browser, "super_admin", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
  try {
    await expect(page.getByTestId("sphere-grid")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("[data-testid='sphere-grid'] [data-waiting='true']")).toHaveCount(0, { timeout: 60_000 });
    for (const width of [320, 1366]) {
      await page.setViewportSize({ width, height: width === 1366 ? 900 : 760 });
      await page.waitForTimeout(400);
      await expect(page.locator(".sphere-item .sphere-icone svg")).toHaveCount(6);
      const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
      expect(overflow, `rien ne déborde à ${width} px`).toBeLessThanOrEqual(0);
      if (width === 1366) {
        const gaps = await page.locator(".sphere-item").evaluateAll((items) => items.map((item) => {
          const title = item.querySelector(".sphere-label > span:last-child")!.getBoundingClientRect().left;
          const value = item.querySelector(".sphere-value")!.getBoundingClientRect().left;
          return Math.round((value - title) * 10) / 10;
        }));
        console.log("ECART titre/nombre (px) :", gaps.join(", "));
        for (const gap of gaps) expect(Math.abs(gap)).toBeLessThanOrEqual(0.5);
      }
      await page.screenshot({ path: test.info().outputPath(`super-admin-accueil-icones-${width}.png`) });
    }
  } finally {
    await context.close();
    await f.cleanup();
  }
});

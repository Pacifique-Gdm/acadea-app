import { expect, test, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// 10/12/2026 (demande de Pacifique) : Accueil (6 cartes, 3 par ligne, sans explication), Menu au style d'« Apparence »
// et barre du bas (« Coordinations » en entier) du Super admin, à 320, 360 et 1366. Rien ne déborde.
const widths = [320, 360, 1366] as const;

async function noOverflow(page: Page, width: number) {
  const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
  expect(overflow, `rien ne déborde à ${width} px`).toBeLessThanOrEqual(0);
}

test("Super admin : Accueil, Menu et barre du bas", async ({ browser }) => {
  test.setTimeout(180_000);
  const f = fixture();
  await f.seed(["super_admin"]);
  const { page, context } = await f.session(browser, "super_admin", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
  try {
    await expect(page.getByTestId("sphere-grid")).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("[data-testid='sphere-grid'] [data-waiting='true']")).toHaveCount(0, { timeout: 45_000 });
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 1366 ? 900 : 760 });
      await page.waitForTimeout(400);
      await noOverflow(page, width);
      const cards = page.locator(".sphere-item");
      await expect(cards).toHaveCount(6);
      // 3 cartes par ligne : les 3 premières à la même hauteur, la 4e en dessous.
      const tops = await cards.evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
      expect(new Set(tops.slice(0, 3)).size).toBe(1);
      expect(tops[3]).toBeGreaterThan(tops[0]);
      await expect(page.locator(".sphere-notes")).toHaveCount(0);
      if (width < 1024) {
        // « Coordinations » écrit en entier dans la barre du bas.
        const label = page.locator(".mobile-bottom-navigation__label", { hasText: "Coordinations" });
        const cut = await label.evaluate((node) => node.scrollWidth - node.clientWidth);
        expect(cut, `« Coordinations » entier à ${width} px`).toBeLessThanOrEqual(0);
      }
      await page.screenshot({ path: test.info().outputPath(`super-admin-accueil-${width}.png`) });
    }
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await expect(page.getByText("Suspendre ou réactiver les nouveaux envois de fichiers dans les Valves.")).toBeVisible();
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 1366 ? 900 : 760 });
      await page.waitForTimeout(400);
      await noOverflow(page, width);
      await page.getByText("Contrôle des pièces jointes Valves").scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath(`super-admin-menu-${width}.png`), fullPage: width !== 1366 });
    }
  } finally {
    await context.close();
    await f.cleanup();
  }
});

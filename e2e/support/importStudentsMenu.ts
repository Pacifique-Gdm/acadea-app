import { expect, type Page } from "@playwright/test";

/** « Importer les élèves » est dans le Menu depuis le 23/12/2026 (accord de Pacifique) : famille « Personnes », juste
 * après « Élèves à placer » (Administrateur et Secrétaire). Ouvre le Menu, la famille, puis la carte. */
export async function openStudentsImportFromMenu(page: Page) {
  await page.getByRole("button", { name: "Menu", exact: true }).last().click({ timeout: 60_000 });
  const card = page.locator("[data-menu-import-eleves]").first();
  if (!(await card.isVisible().catch(() => false))) await page.getByRole("button", { name: /^Personnes/ }).first().click();
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.click();
  await expect(page.getByRole("dialog", { name: "Importer des élèves depuis Excel" })).toBeVisible({ timeout: 60_000 });
}

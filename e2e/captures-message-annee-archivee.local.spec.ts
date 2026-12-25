// Écran Message d'une année archivée (25/12/2026) : Secrétaire et Administrateur, 320 et 1440 px, clair et sombre.
// Émulateurs et données fictives uniquement. Rien n'est envoyé.
import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seed, serveApi } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";

const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/message-annee-archivee";

for (const role of ["secretaire", "administrateur"]) test(`${role} : écran Message expliqué sur une année archivée`, async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture(); await seed(f);
  const { page, context } = await f.session(browser, role, {}, undefined, (target) => serveApi(target));
  await page.setViewportSize({ width: 320, height: 640 });
  const onglet = (nom: string) => page.locator(".mobile-bottom-navigation__item").filter({ hasText: nom }).filter({ visible: true }).first();
  await page.goto(`${origin}/`);
  await onglet("Message").click({ timeout: 90_000 });
  await expect(page.getByText("Envoyer un message", { exact: true })).toBeVisible();
  await onglet("Menu").click();
  // « Année scolaire » est dans la famille « École et organisation » du Menu.
  await page.getByRole("button", { name: /École et organisation/ }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: /^Année scolaire/ }).filter({ visible: true }).first().click();
  // Secrétaire : liste « Année affichée dans l'application » ; Administrateur : bouton de la ligne.
  if (role === "secretaire") {
    const liste = page.locator("[data-year-selector] select");
    await liste.selectOption((await liste.locator("option").filter({ hasText: "2025-2026" }).getAttribute("value")) ?? "");
  } else await page.locator("[data-year-row]").filter({ hasText: "2025-2026" }).getByRole("button", { name: "Afficher cette année" }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press("Escape");
  await onglet("Message").click();
  const phrase = page.locator("[data-message-annee-archivee]").filter({ visible: true });
  await expect(phrase).toContainText("aucun message ne peut être envoyé");
  await expect(page.getByText("Envoyer un message", { exact: true }).filter({ visible: true })).toHaveCount(0);
  for (const [width, height] of [[320, 640], [1440, 900]]) for (const sombre of [false, true]) {
    await page.setViewportSize({ width, height });
    await page.evaluate((dark) => { document.documentElement.classList.toggle("dark", dark); document.documentElement.classList.toggle("light", !dark); }, sombre);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "rien ne dépasse").toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${OUT}/${role}-message-archive-${width}-${sombre ? "sombre" : "clair"}.png` });
  }
  await context.close();
});

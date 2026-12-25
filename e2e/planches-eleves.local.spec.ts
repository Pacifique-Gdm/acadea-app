import { mkdir, writeFile } from "node:fs/promises";
import { test, type Page } from "@playwright/test";
import { activerRepartition, seed, serveApi } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { releverMouvements, retarderDonnees, suivreBoutons } from "./support/mouvements";
const ETAPE = process.env.ETAPE ?? "apres", OUT = "test-results/planches";
// Boutons, listes et champs au-dessus du tableau, avec leur place exacte.
const lire = (page: Page) => page.evaluate(() => {
  const nom = (e: Element) => (e.tagName === "SELECT" ? "Liste " + ((e as HTMLSelectElement).getAttribute("aria-label") || (e as HTMLSelectElement).options[0]?.textContent || "") : e.tagName === "INPUT" ? "Recherche" : (e as HTMLElement).innerText || e.getAttribute("aria-label") || "").replace(/\s*\(\d+\)/g, "").replace(/\s+/g, " ").trim();
  const table = document.querySelector("main table")?.getBoundingClientRect().top ?? 9999;
  return { lignes: document.querySelectorAll("main tbody tr").length, boutons: [...document.querySelectorAll("main button, main select, main input")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.bottom < Math.min(table, 520) && r.top > 60 && !e.closest("table, nav, aside, header.app-header"); }).map((e) => { const r = e.getBoundingClientRect(); return { nom: nom(e), gauche: Math.round(r.left * 10) / 10, largeur: Math.round(r.width * 10) / 10 }; }) };
});
for (const role of ["administrateur", "secretaire"]) for (const [w, h] of [[320, 640], [390, 760], [1440, 800]]) test(`${role} ${w}`, async ({ browser }) => {
  test.setTimeout(400_000); await mkdir(OUT, { recursive: true });
  const f = fixture(); await seed(f); await activerRepartition(f);
  const { page, context } = await f.session(browser, role, {}, undefined, async (c) => { await serveApi(c); await retarderDonnees(c, 2500); await c.addInitScript(suivreBoutons); });
  await page.setViewportSize({ width: w, height: h });
  const nav = page.locator(".mobile-bottom-navigation__item, nav button, aside button").filter({ hasText: "Élèves", visible: true }).first();
  for (let i = 0; i < 3; i++) { await page.goto(`${origin}/`); if (await nav.waitFor({ timeout: 90_000 }).then(() => true, () => false)) break; }
  await page.getByRole("button", { name: "Plus tard", exact: true }).first().click({ timeout: 1500 }).catch(() => {});
  await releverMouvements(page); await nav.click();
  await page.getByRole("button", { name: /Inscrire/ }).first().waitFor({ timeout: 60_000 });
  const ouverture = await lire(page); await page.screenshot({ path: `${OUT}/${role}-${w}-1-${ETAPE}.png` }); const juste = await lire(page);
  await page.locator("main tbody tr", { hasText: "Fictif" }).first().waitFor({ timeout: 90_000 }); await page.waitForTimeout(6000);
  const donnees = await lire(page); await page.screenshot({ path: `${OUT}/${role}-${w}-2-${ETAPE}.png` });
  const mouvements = (await releverMouvements(page)).filter((m) => m.sorte === "largeur" || m.sorte === "place" || m.sorte === "defilement");
  await writeFile(`${OUT}/${role}-${w}-${ETAPE}.json`, JSON.stringify({ ouverture, juste, donnees, mouvements }));
  console.log(`${ETAPE} ${role} ${w} : lignes ${ouverture.lignes}/${juste.lignes} → ${donnees.lignes}, mouvements ${mouvements.length}`);
  await context.close();
});

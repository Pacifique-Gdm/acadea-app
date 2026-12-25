import { mkdir } from "node:fs/promises";
import { test, type Browser, type Page } from "@playwright/test";
import { activerRepartition, seed, serveApi } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { retarderDonnees } from "./support/mouvements";
const ETAPE = process.env.ETAPE ?? "apres", OUT = "test-results/planches";
const menu = async (page: Page) => { await page.locator(".mobile-bottom-navigation__item", { hasText: "Menu" }).click(); await page.waitForTimeout(1500); await page.evaluate(() => document.querySelectorAll<HTMLButtonElement>('[data-menu-family] > button[aria-expanded="false"]').forEach((b) => b.click())); await page.waitForTimeout(500); };
const onglet = (page: Page, nom: string) => page.locator(".mobile-bottom-navigation__item", { hasText: nom }).first().click();
const outil = async (page: Page, nom: RegExp) => { await menu(page); await page.locator("[data-menu-families] button, main button").filter({ hasText: nom }).last().click(); };
const ouvrir = async (page: Page) => { for (let i = 0; i < 3; i++) { await page.goto(`${origin}/`); if (await page.locator(".mobile-bottom-navigation__item").first().waitFor({ timeout: 60000 }).then(() => true, () => false)) break; } await page.waitForTimeout(2500); await page.getByRole("button", { name: "Plus tard", exact: true }).first().click({ timeout: 3000 }).catch(() => {}); };
const CIBLES: Array<[string, string, (page: Page) => Promise<void>]> = [
  ["administrateur", "parents", (p) => outil(p, /^Parents \/ Tuteurs/)],
  ["administrateur", "eleves", (p) => onglet(p, "Élèves")],
  ["directeur-etudes", "horaires", (p) => onglet(p, "Horaires")],
  ["directeur-etudes", "publication", (p) => outil(p, /^Publication des cotes/)],
  ["directeur-etudes", "fiche-cotes", async (p) => { await outil(p, /^Publication des cotes/); await p.waitForTimeout(3000); await p.getByRole("button", { name: "Voir la fiche", exact: true }).first().click(); }],
  ["directeur-etudes", "assistant", (p) => outil(p, /^Assistant IA/)],
  ["enseignant", "cotation", (p) => outil(p, /^Fiche de cotation/)],
  ["conseiller-orientation", "suivi", (p) => onglet(p, "Suivi")],
  ["super-admin", "terminaux", (p) => outil(p, /^Passages des terminaux/)],
  ["super-admin", "image", (p) => outil(p, /^Image de connexion/)],
  ["secretaire", "courriers", (p) => onglet(p, "Courriers")],
  ["secretaire", "medicale", async (p) => { await onglet(p, "Élèves"); await p.waitForTimeout(3000); await p.getByText(/Fictif Essai/).first().click(); await p.waitForTimeout(2500); await p.getByRole("button", { name: /médical/i }).first().click(); }],
];
test("planches", async ({ browser }) => {
  test.setTimeout(1_500_000); await mkdir(OUT, { recursive: true });
  const f = fixture(); await seed(f); await activerRepartition(f);
  for (const role of [...new Set(CIBLES.map(([r]) => r))]) {
    const { page, context } = await f.session(browser, role, {}, undefined, (c) => serveApi(c)); await page.setViewportSize({ width: 390, height: 844 });
    for (const [r, nom, aller] of CIBLES) { if (r !== role) continue;
      try { await ouvrir(page); await aller(page); await page.waitForTimeout(3500); for (const [w, h] of [[320, 640], [390, 760], [1440, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${nom}-${w}-${ETAPE}.png` }); } } catch (e) { console.log(`${nom} raté : ${String(e).slice(0, 300)}`); }
      await page.setViewportSize({ width: 390, height: 844 }); }
    await context.close();
  }
});
test("video", async ({ browser }) => {
  test.setTimeout(400_000); const f = fixture(); await seed(f); await activerRepartition(f);
  const tactile = { newContext: (o: object) => browser.newContext({ ...o, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, recordVideo: { dir: `test-results/video-${ETAPE}`, size: { width: 390, height: 844 } } }) } as unknown as Browser;
  const { page, context } = await f.session(tactile, "administrateur", {}, undefined, async (c) => { await serveApi(c); await retarderDonnees(c, 900); });
  await page.addInitScript((t) => { const go = () => { const d = document.createElement("div"); d.textContent = t; d.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:99999;pointer-events:none;background:#b91c1c;color:#fff;font:700 12px sans-serif;padding:3px 6px;text-align:center"; document.documentElement.append(d); }; if (document.documentElement) go(); else addEventListener("DOMContentLoaded", go); }, `${ETAPE === "avant" ? "AVANT" : "APRÈS"} · écran tactile simulé, pas un vrai téléphone`);
  const cdp = await context.newCDPSession(page);
  const glisser = async () => { const box = await page.evaluate(() => { const top = [...document.querySelectorAll("[data-drawer-panel]")].at(-1) ?? document; const b = [...top.querySelectorAll("[data-button-bar]")].find((x) => x.scrollWidth > x.clientWidth + 1); const r = b?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }); if (!box) return; for (const d of [-260, 260]) { await cdp.send("Input.synthesizeScrollGesture", { x: box.x, y: box.y, xDistance: d, speed: 350, gestureSourceType: "touch" }); await page.waitForTimeout(700); } };
  await ouvrir(page); await page.waitForTimeout(1500); await onglet(page, "Élèves"); await page.waitForTimeout(5000); await glisser();
  await outil(page, /^Parents \/ Tuteurs/); await page.waitForTimeout(3500); await glisser(); await page.waitForTimeout(1500);
  await context.close();
});

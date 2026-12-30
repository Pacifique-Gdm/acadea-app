import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { seed, serveApi } from "./support/ecolesFictives";
import { fixture } from "./support/emulatorRecipe";
import { parcourirRangee } from "./support/rangeeBoutons";

// « PDF » défile avec les autres boutons, jamais fixé à droite (Pacifique, 30/12/2026, remplace la décision du 29/12) : sur chaque
// rangée finie par « PDF », tous les rôles, chaque bouton se voit en entier en glissant et aucun n'en cache un autre. Photos à 320,
// 360 et 1440 au début, au milieu et à la fin de la rangée. Émulateurs, données fictives.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/pdf-dans-la-rangee";
/** Boutons « PDF » du tiroir ouvert s'il y en a un, sinon de l'écran. */
const boutons = (page: Page) => page.locator("body:not(:has([role=dialog])) button.pdf-export-button, [role=dialog] button.pdf-export-button").locator("visible=true");
const onglet = (page: Page, nom: RegExp) => page.locator(".mobile-bottom-navigation__item, nav button").locator("visible=true").filter({ hasText: nom }).first().click();
async function outil(page: Page, recherche: string, nom: RegExp) {
  await onglet(page, /^Menu$/);
  await page.getByPlaceholder("Rechercher un outil…").fill(recherche);
  await page.getByRole("button", { name: nom }).locator("visible=true").first().click();
}
async function photo(page: Page, nom: string) {
  for (const [width, height] of [[1440, 900], [360, 780], [320, 720]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(900);
    const bar = page.locator("[data-button-bar]").filter({ has: boutons(page).first() }).last();
    // Sur ordinateur, une rangée réservée au téléphone n'existe pas : il n'y a rien à faire défiler.
    if (!await bar.count()) { expect.soft(width, `${nom} : rangée du téléphone`).toBeGreaterThanOrEqual(640); await page.screenshot({ path: `${OUT}/${nom}-${width}-entier.png` }); continue; }
    await bar.evaluate((node) => node.scrollIntoView({ block: "center" }));
    const vu = await parcourirRangee(bar);
    console.log(nom, width, JSON.stringify({ ...vu, boutons: vu.boutons.map((item) => item.slice(0, 24)) }));
    expect.soft(vu, `${nom} à ${width}`).toMatchObject({ jamaisEntiers: [], defauts: [], signe: true });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${nom} à ${width} : rien ne dépasse`).toBeLessThanOrEqual(1);
    for (const [place, part] of (vu.defile ? [["debut", 0], ["milieu", 0.5], ["fin", 1]] : [["entier", 0]]) as [string, number][]) {
      await bar.evaluate((node, x) => { node.scrollLeft = x; }, vu.fin * part);
      await page.screenshot({ path: `${OUT}/${nom}-${width}-${place}.png` });
    }
    await bar.evaluate((node) => { node.scrollLeft = 0; });
  }
}

test("PDF défile avec sa rangée, sur tous les écrans", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture(), erreurs: string[] = [];
  const role = async (key: string, ecrans: [string, (page: Page) => Promise<void>][]) => {
    for (let essai = 1; ; essai += 1) {
      const s = await f.session(browser, key, {}, undefined, (target) => serveApi(target)).catch((error) => { if (essai === 3) throw error; return null; });
      if (!s) continue;
      for (const [nom, ouvrir] of ecrans.filter(([nom]) => !process.env.ACADEA_ECRANS || process.env.ACADEA_ECRANS.split(",").includes(nom))) {
        try { await ouvrir(s.page); await boutons(s.page).first().waitFor({ timeout: 40_000 }); await expect(boutons(s.page).first()).toBeEnabled({ timeout: 40_000 }).catch(() => undefined); await photo(s.page, nom); }
        catch (error) { erreurs.push(`${nom} : ${String(error).slice(0, 300)}`); await s.page.screenshot({ path: `${OUT}/echec-${nom}.png` }).catch(() => undefined); }
        await s.page.setViewportSize({ width: 1440, height: 900 }); await s.page.goto("/").catch(() => undefined);
      }
      await s.context.close();
      return;
    }
  };
  try {
    await seed(f);
    await role("directeur-discipline", [["presence", (p) => onglet(p, /Présence/)], ["sanctions", async () => undefined]]);
    await role("coordination", [["coord-accueil", (p) => onglet(p, /Accueil/)], ["coord-eleves", (p) => onglet(p, /Élèves/)], ["coord-controle", (p) => onglet(p, /Contrôle/)], ["coord-historique", async (p) => { await onglet(p, /Contrôle/); await p.getByRole("button", { name: "Historique", exact: true }).locator("visible=true").first().click(); await p.getByRole("dialog", { name: "Historique du contrôle" }).waitFor(); }], ["coord-personnel", (p) => outil(p, "Personnel", /^Personnel/)]]);
    await role("directeur-etudes", [["horaires", (p) => onglet(p, /Horaires/)]]);
    await role("conseiller-pedagogique", [["horaires-conseiller", (p) => onglet(p, /Horaires/)]]);
    await role("conseiller-orientation", [["eleves-orientation", (p) => onglet(p, /Élèves/)]]);
    await role("administrateur", [["accueil", (p) => onglet(p, /Accueil/)], ["controle", (p) => onglet(p, /Contrôle/)], ["eleves", (p) => onglet(p, /Élèves/)], ["rapport", (p) => outil(p, "Rapport", /^Rapports?/)], ["parents", (p) => outil(p, "Parents", /^Parents/)], ["repartition", (p) => outil(p, "Répartition", /^Répartition/)]]);
  } finally { await f.cleanup().catch(() => undefined); }
  expect(erreurs).toEqual([]);
});

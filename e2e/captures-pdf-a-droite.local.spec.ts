import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { seed, serveApi } from "./support/ecolesFictives";
import { fixture } from "./support/emulatorRecipe";

// « PDF » toujours visible à droite d'une barre qui défile (Pacifique, 29/12/2026) : photos à 320, 390 et 1440 SANS faire glisser la
// barre, puis mesure au bout de la barre (le dernier filtre n'est jamais caché derrière « PDF »). Émulateurs, données fictives.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/pdf-a-droite";
const boutons = (page: Page) => page.locator("button.pdf-export-button").locator("visible=true");
const onglet = (page: Page, nom: RegExp) => page.locator(".mobile-bottom-navigation__item, nav button").locator("visible=true").filter({ hasText: nom }).first().click();
async function outil(page: Page, recherche: string, nom: RegExp) {
  await onglet(page, /^Menu$/);
  await page.getByPlaceholder("Rechercher un outil…").fill(recherche);
  await page.getByRole("button", { name: nom }).locator("visible=true").first().click();
}
async function photo(page: Page, nom: string) {
  for (const [width, height] of [[1440, 900], [390, 780], [320, 720]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(900);
    const bouton = boutons(page).first();
    const etat = () => bouton.evaluate((el) => {
      const bar = el.closest<HTMLElement>("[data-button-bar]"), r = el.getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(el); const texte = t.getBoundingClientRect();
      const voisins = bar ? [...bar.querySelectorAll<HTMLElement>("button, select, input, a, label")].filter((x) => x !== el && !el.contains(x) && x.getBoundingClientRect().width > 1).map((x) => x.getBoundingClientRect()) : [];
      const cadre = bar && getComputedStyle(bar).display !== "contents" ? bar.getBoundingClientRect() : undefined;
      return { glisse: bar?.scrollLeft ?? 0, defile: bar ? bar.scrollWidth > bar.clientWidth + 1 : false, fixe: bar?.hasAttribute("data-pdf-fixe") ?? false, entier: texte.left >= r.left && texte.right <= r.right && r.right <= Math.min(innerWidth, cadre?.right ?? innerWidth) + 1 && r.left >= 0, cache: Math.round(Math.max(0, ...voisins.map((x) => x.right)) - r.left), signe: voisins.some((x) => x.left < r.left - 20 && x.right > r.left - 9), debord: document.documentElement.scrollWidth - innerWidth };
    });
    const debut = await etat();
    await page.screenshot({ path: `${OUT}/${nom}-${width}.png` });
    // « Élèves » : icône seule, exception voulue par Pacifique, comme avant.
    if (nom === "eleves-exception") { expect.soft(debut.fixe).toBe(false); continue; }
    expect.soft(debut, `${nom} à ${width}, sans glisser`).toMatchObject({ glisse: 0, entier: true });
    expect.soft(debut.debord, `${nom} à ${width} : rien ne dépasse`).toBeLessThanOrEqual(1);
    if (width < 640) expect.soft(debut.fixe, `${nom} à ${width} : fixé seulement si la barre défile`).toBe(debut.defile);
    if (debut.fixe) expect.soft(debut.signe, `${nom} à ${width} : un filtre coupé par le bord montre que la barre défile`).toBe(true);
    let fin = debut;
    if (debut.fixe) {
      await bouton.evaluate((el) => { el.closest("[data-button-bar]")!.scrollLeft = 9999; });
      await page.waitForTimeout(200);
      fin = await etat();
      expect.soft(fin.cache, `${nom} à ${width}, au bout : dernier filtre visible`).toBeLessThanOrEqual(0);
      expect.soft(fin.entier).toBe(true);
      await bouton.evaluate((el) => { el.closest("[data-button-bar]")!.scrollLeft = 0; });
    }
    console.log(nom, width, JSON.stringify(debut), "au bout", fin.cache);
  }
}

test("PDF toujours visible à droite, sans glisser la barre", async ({ browser }) => {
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
    await role("directeur-discipline", [["presence", (p) => onglet(p, /Présence/)]]);
    await role("coordination", [["coord-accueil", (p) => onglet(p, /Accueil/)], ["coord-eleves", (p) => onglet(p, /Élèves/)], ["coord-controle", (p) => onglet(p, /Contrôle/)], ["coord-personnel", (p) => outil(p, "Personnel", /^Personnel/)]]);
    await role("directeur-etudes", [["horaires", (p) => onglet(p, /Horaires/)]]);
    await role("conseiller-pedagogique", [["horaires-conseiller", (p) => onglet(p, /Horaires/)]]);
    await role("administrateur", [["accueil", (p) => onglet(p, /Accueil/)], ["controle", (p) => onglet(p, /Contrôle/)], ["eleves-exception", (p) => onglet(p, /Élèves/)], ["rapport", (p) => outil(p, "Rapport", /^Rapports?/)], ["parents", (p) => outil(p, "Parents", /^Parents/)], ["repartition", (p) => outil(p, "Répartition", /^Répartition/)]]);
  } finally { await f.cleanup().catch(() => undefined); }
  expect(erreurs).toEqual([]);
});

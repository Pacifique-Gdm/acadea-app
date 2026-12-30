import { mkdir } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { seed, serveApi } from "./support/ecolesFictives";
import { fixture } from "./support/emulatorRecipe";

// Complément de captures-bouton-pdf : l'intérieur de l'aperçu dans le vrai Chrome (le navigateur d'essai n'a pas de lecteur de PDF),
// puis la fiche de présence du personnel, la Coordination et les horaires, à 320 et 1440. Émulateurs, données fictives seulement.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/bouton-pdf";
// La protection réseau des essais bloque tout ce qui n'est pas local, donc aussi ce lecteur : il est autorisé plus bas (sinon cadre gris).
const LECTEUR = "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai";
test.use({ channel: "chrome" });

const boutons = (page: Page) => page.locator("button.pdf-export-button").locator("visible=true");
const onglet = (page: Page, nom: RegExp) => page.locator(".mobile-bottom-navigation__item, nav button").locator("visible=true").filter({ hasText: nom }).first().click();
async function outil(page: Page, recherche: string, nom: RegExp) {
  await onglet(page, /^Menu$/);
  await page.getByPlaceholder("Rechercher un outil…").fill(recherche);
  await page.getByRole("button", { name: nom }).locator("visible=true").first().click();
}
async function photo(page: Page, nom: string) {
  for (const [width, height] of [[320, 720], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);
    const bouton = boutons(page).first();
    await bouton.scrollIntoViewIfNeeded();
    await expect.soft(bouton, `${nom} à ${width}`).toHaveText(/PDF/);
    const m = await bouton.evaluate((el) => { const r = el.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(el); const t = range.getBoundingClientRect(); return { icone: Boolean(el.querySelector("svg")), entier: t.left >= r.left - 1 && t.right <= r.right + 1 && r.left >= -1 && r.right <= innerWidth + 1, debord: document.documentElement.scrollWidth - innerWidth }; });
    expect.soft(m, `${nom} à ${width}`).toMatchObject({ icone: true, entier: true });
    expect.soft(m.debord, `${nom} à ${width} : rien ne dépasse`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${OUT}/${nom}-${width}.png` });
  }
}
/** Vrai Chrome : le lecteur de PDF est bien chargé dans le cadre, puis photo de l'aperçu rempli. */
async function interieur(page: Page, bouton: Locator, nom: string) {
  await bouton.click();
  await expect(page.locator("[data-pdf-download]")).toHaveAttribute("href", /^blob:/, { timeout: 60_000 });
  for (const [width, height] of [[1440, 900], [320, 720]] as const) {
    await page.setViewportSize({ width, height });
    // Chrome met quelques secondes à ouvrir son lecteur (cadre gris en attendant, même sans Acadéa) : on attend qu'il soit prêt.
    await expect.poll(async () => page.frames().find((frame) => frame.url().startsWith(LECTEUR))?.evaluate(() => Boolean(document.querySelector("pdf-viewer")?.shadowRoot?.querySelector("#toolbar"))).catch(() => false), { message: `${nom} : lecteur de PDF prêt`, timeout: 40_000 }).toBe(true);
    await page.waitForTimeout(4_000);
    await page.screenshot({ path: `${OUT}/vrai-chrome-${nom}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("[data-pdf-close]").click();
  await expect(page.locator(".acadea-pdf-viewer")).toHaveCount(0);
}

test("vrai Chrome : intérieur de l'aperçu", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture(), erreurs: string[] = [];
  const pas = async (nom: string, page: Page, action: () => Promise<void>) => { try { await action(); } catch (error) { erreurs.push(`${nom} : ${String(error).slice(0, 400)}`); await page.screenshot({ path: `${OUT}/echec-${nom}.png` }).catch(() => undefined); } await page.setViewportSize({ width: 1440, height: 900 }); await page.goto("/").catch(() => undefined); };
  const role = async (key: string, suite: (page: Page) => Promise<void>) => {
    for (let essai = 1; ; essai += 1) {
      const s = await f.session(browser, key, {}, undefined, async (target) => { await serveApi(target); await target.route((url) => url.protocol.startsWith("chrome"), (route) => route.continue()); }).catch((error) => { if (essai === 3) throw error; return null; });
      if (!s) continue;
      try { await s.page.setViewportSize({ width: 1440, height: 900 }); await suite(s.page); } finally { await s.context.close(); }
      return;
    }
  };
  try {
    await seed(f);
    const u = (key: string) => `${f.tag}-${key}`;
    await f.db.doc(`biometricTerminals/${u("terminal")}`).update({ firstSync: { schoolId: f.school, at: "2026-12-01T07:00:00.000Z", sure: true } });
    await f.put(`biometricTerminalKeys/${u("cle")}`, { schoolId: f.school, terminalId: u("terminal"), status: "active" });
    await role("administrateur", async (page) => {
      await pas("recu", page, async () => { await onglet(page, /Contrôle/); await page.getByRole("button", { name: "Historique", exact: true }).first().click(); await interieur(page, page.getByRole("dialog", { name: "Historique" }).getByTitle("Voir le reçu PDF").first(), "recu"); });
      await pas("rapport", page, async () => { await outil(page, "Rapport", /^Rapports?/); await expect(boutons(page).first()).toBeEnabled({ timeout: 40_000 }); await interieur(page, boutons(page).first(), "rapport"); });
    });
    await role("directeur-discipline", async (page) => {
      await pas("presence", page, async () => { await onglet(page, /Présence/); await interieur(page, boutons(page).first(), "presence"); });
    });
  } finally { await f.cleanup().catch(() => undefined); }
  expect(erreurs).toEqual([]);
});

test("écrans qui manquaient", async ({ browser }) => {
  test.setTimeout(900_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture(), erreurs: string[] = [];
  const pas = async (nom: string, page: Page, action: () => Promise<void>) => { try { await action(); } catch (error) { erreurs.push(`${nom} : ${String(error).slice(0, 400)}`); await page.screenshot({ path: `${OUT}/echec-${nom}.png` }).catch(() => undefined); } await page.setViewportSize({ width: 1440, height: 900 }); await page.goto("/").catch(() => undefined); };
  const role = async (key: string, suite: (page: Page) => Promise<void>) => {
    for (let essai = 1; ; essai += 1) {
      const s = await f.session(browser, key, {}, undefined, async (target) => { await serveApi(target); await target.route((url) => url.protocol.startsWith("chrome"), (route) => route.continue()); }).catch((error) => { if (essai === 3) throw error; return null; });
      if (!s) continue;
      try { await s.page.setViewportSize({ width: 1440, height: 900 }); await suite(s.page); } finally { await s.context.close(); }
      return;
    }
  };
  try {
    await seed(f);
    const u = (key: string) => `${f.tag}-${key}`;
    await f.db.doc(`biometricTerminals/${u("terminal")}`).update({ firstSync: { schoolId: f.school, at: "2026-12-01T07:00:00.000Z", sure: true } });
    await f.put(`biometricTerminalKeys/${u("cle")}`, { schoolId: f.school, terminalId: u("terminal"), status: "active" });
    await role("administrateur", async (page) => {
      await pas("presence-personnel", page, async () => { await outil(page, "Fiche de présence", /^Fiche de présence/); await boutons(page).first().waitFor({ timeout: 40_000 }); await photo(page, "presence-personnel"); });
    });
    await role("coordination", async (page) => {
      for (const [nom, tab] of [["accueil", /Accueil/], ["eleves", /Élèves/], ["controle", /Contrôle/]] as const)
        await pas(`coordination-${nom}`, page, async () => { await onglet(page, tab); await boutons(page).first().waitFor({ timeout: 40_000 }); await expect(boutons(page).first()).toBeEnabled({ timeout: 40_000 }); await photo(page, `coordination-${nom}`); });
      await pas("coordination-personnel", page, async () => { await outil(page, "Personnel", /^Personnel/); await boutons(page).first().waitFor({ timeout: 40_000 }); await photo(page, "coordination-personnel"); });
    });
    await role("directeur-etudes", async (page) => { await pas("horaires-direction", page, async () => { await onglet(page, /Horaires/); await boutons(page).first().waitFor({ timeout: 40_000 }); await photo(page, "horaires-direction"); }); });
    // « Mon horaire » de l'enseignant n'a pas de PDF : l'horaire en lecture seule est celui du conseiller pédagogique.
    await role("conseiller-pedagogique", async (page) => { await pas("horaires-conseiller", page, async () => { await onglet(page, /Horaires/); await boutons(page).first().waitFor({ timeout: 40_000 }); await photo(page, "horaires-conseiller"); }); });
  } finally { await f.cleanup().catch(() => undefined); }
  expect(erreurs).toEqual([]);
});

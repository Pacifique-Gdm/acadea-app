import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Browser } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { outilTextes, type DefautTexte } from "./support/controleTextes";
import { fixture, origin } from "./support/emulatorRecipe";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// Pacifique, 29/12/2026 : textes justifiés SANS coupure automatique des mots, pour tous les rôles. L'essai ouvre les écrans de
// chaque rôle à 320, mesure chaque texte, et photographie à 320 et 1440 l'écran qui a le plus de texte. Données fictives seulement.
const OUT = process.env.ACADEA_CAPTURES_DIR ? `${process.env.ACADEA_CAPTURES_DIR}/textes-sans-coupure` : "captures/textes-sans-coupure";
const BUDGET = Number(process.env.ACADEA_TEXTES_MS || 200_000);
const chosen = (process.env.ACADEA_TEXTES_ROLES || Object.keys(ROLES).join(",")).split(",");
type Vue = { justifies: number; defauts: DefautTexte[]; vides: { texte: string; largeur: number }[] };

async function parcourir(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  await page.setViewportSize({ width: 320, height: 720 });
  // Police proche de celle des téléphones : celle des machines de GitHub, plus large, grossit les espaces.
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { const x = document.createElement("style"); x.textContent = "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }"; document.head.append(x); }));
  await page.addInitScript(`(${outilTextes.toString()})();`);
  const defauts = new Set<string>(), vides = new Map<string, number>(); let ecrans = 0, justifies = 0, plus = 0;
  const stable = { calme: async () => undefined, releve: async () => undefined, controle: async (etape: string) => {
    const vue = await page.evaluate(() => (window as unknown as { __textes(): Vue }).__textes());
    ecrans++; justifies += vue.justifies;
    for (const item of vue.defauts) if (item.sorte === "mot coupé" || item.sorte === "nom coupé" || item.sorte === "pas justifié") defauts.add(`${item.sorte} · ${item.texte} · ${etape}`);
    for (const item of vue.vides) vides.set(item.texte, item.largeur);
    if (vue.justifies <= plus) return;
    plus = vue.justifies;
    await page.screenshot({ path: `${OUT}/${key}-320.png` });
    await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${key}-1440.png` });
    await page.setViewportSize({ width: 320, height: 720 }); await page.waitForTimeout(150);
  } };
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: "-textes", version: "textes", mesure: "stable", stable, outils: pageTools.toString(), accueil: `${origin}/`,
    noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        if (await page.locator(".mobile-bottom-navigation__item").first().waitFor({ timeout: 60_000 }).then(() => true, () => false)) { await page.waitForTimeout(1500); return; }
      }
    } });
  await context.close().catch(() => undefined);
  const trous = [...vides].map(([texte, largeur]) => ({ texte, largeur })).sort((a, b) => b.largeur - a.largeur);
  await writeFile(`${OUT}/textes-${key}.json`, JSON.stringify({ role: key, erreur: result.erreur, ecrans, justifies, defauts: [...defauts], vides: trous }, null, 1));
  return { erreur: result.erreur, ecrans, justifies, defauts: [...defauts] };
}

const results = new Map<string, Promise<Awaited<ReturnType<typeof parcourir>>>>();
test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const page = await browser.newPage();
  await page.goto(`${origin}/login`, { timeout: 280_000 }); await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await page.close();
  // Quatre rôles à la fois dans une seule école fictive : le parcours n'enregistre rien.
  const ecole = (async () => { const f = fixture(); await seed(f); await activerRepartition(f); return f; })();
  const queue = [...chosen], settled = new Map<string, (value: Awaited<ReturnType<typeof parcourir>>) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => { for (let key = queue.shift(); key; key = queue.shift()) settled.get(key)!(await ecole.then((f) => parcourir(browser, f, key)).catch((error) => ({ erreur: String(error).slice(0, 900), ecrans: 0, justifies: 0, defauts: [] }))); };
  for (let i = 0; i < 4; i++) void worker();
});

for (const key of chosen) test(`textes justifiés sans mot coupé : ${key}`, async () => {
  test.setTimeout(1_500_000);
  const result = await results.get(key)!;
  expect.soft(result.erreur, "parcours sans arrêt").toBe("");
  expect.soft(result.ecrans, "écrans ouverts").toBeGreaterThan(3);
  expect.soft(result.justifies, "textes justifiés mesurés").toBeGreaterThan(0);
  expect.soft(result.defauts, "mots coupés ou textes non justifiés").toEqual([]);
});

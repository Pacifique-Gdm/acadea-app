import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Browser } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { lireRangees, type Rangee } from "./support/mesureUneLigne";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// Rangées de boutons et de filtres sur UNE SEULE ligne, à toutes les largeurs (règle permanente de Pacifique, 30/12/2026). Pour chaque
// rôle, l'essai ouvre onglets, tiroirs et fenêtres et mesure chaque rangée à 320, 360, 768, 1024 et 1366 px : une ligne, même
// hauteur, aucun mot coupé, jamais de défilement horizontal de la page. Émulateurs et données fictives uniquement.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/rangees-une-ligne";
const BUDGET = Number(process.env.ACADEA_RANGEES_MS || 400_000);
/** « tablette » : 768 px, tablette en vertical ; « 768-couche » : même largeur à l'horizontale (menu sur le côté). */
const LARGEURS = [["320", 320, 720, "portrait"], ["360", 360, 780, "portrait"], ["768", 768, 1024, "portrait"], ["768-couche", 768, 600, "landscape"], ["1024", 1024, 768, "landscape"], ["1366", 1366, 768, "landscape"]] as const;
const chosen = (process.env.ACADEA_RANGEES_ROLES || Object.keys(ROLES).join(",")).split(",").filter((key) => ROLES[key]);
type Releve = Rangee & { etape: string; image: string; largeur: string };

const defaut = (item: Releve) => {
  const fautes: string[] = [];
  if (item.page > 0) fautes.push(`la page dépasse de ${item.page} px`);
  if (item.reperes && !item.formulaire) {
    if (item.lignes > 1) fautes.push(`${item.lignes} lignes`);
    if (item.lignes === 1 && Math.max(...item.hauteurs) - Math.min(...item.hauteurs) > 1) fautes.push(`hauteurs ${item.hauteurs.join(", ")}`);
    if (item.coupes.length) fautes.push(`coupé : ${item.coupes.join(", ")}`);
  }
  return fautes.map((faute) => `${faute} — ${item.etape}, ${item.largeur} px [${item.reperes}] ${item.textes.join(" | ")}`);
};

async function parcourir(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  const releves: Releve[] = []; let vues = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { const x = document.createElement("style"); x.textContent = "*{transition:none!important}"; document.head.append(x); }));
  const stable = { calme: async () => undefined, releve: async () => undefined, controle: async (etape: string) => {
    const image = `${key}-${String(++vues).padStart(3, "0")}`;
    for (const [largeur, width, height, sens] of LARGEURS) {
      await page.setViewportSize({ width, height });
      await page.evaluate((type) => { Object.defineProperty(screen, "orientation", { configurable: true, get: () => ({ type: `${type}-primary`, angle: 0, addEventListener() {}, removeEventListener() {} }) }); dispatchEvent(new Event("resize")); }, sens);
      await page.waitForTimeout(200);
      const lues = await page.evaluate(lireRangees);
      releves.push(...lues.map((item) => ({ etape, image, largeur, ...item })));
      // Une image par largeur pour les écrans d'onglet ; ailleurs, seulement quand une rangée est en défaut.
      if (largeur !== "360" && (!etape.includes(" > ") || lues.some((item) => defaut({ etape, image, largeur, ...item }).length))) await page.screenshot({ path: `${OUT}/${image}-${largeur}.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(120);
  } };
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: "-une-ligne", version: "une ligne", mesure: "stable", stable, profondeur: 2, sansChamps: true, outils: pageTools.toString(), accueil: `${origin}/`,
    noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        if (await page.locator(".mobile-bottom-navigation__item").first().waitFor({ timeout: 60_000 }).then(() => true, () => false)) { await page.waitForTimeout(1500); return; }
      }
    } });
  await context.close().catch(() => undefined);
  const defauts = [...new Set(releves.flatMap(defaut))];
  // La liste complète : toute rangée sur plusieurs lignes, repérée ou non, pour ne rien oublier.
  const plusieurs = [...new Map(releves.filter((item) => item.lignes > 1).map((item) => [[item.largeur, item.classes, item.textes.join("|")].join("|"), item])).values()];
  await writeFile(`${OUT}/rangees-${key}.json`, JSON.stringify({ role: key, vues, mesures: releves.length, erreur: result.erreur, defauts, plusieurs }, null, 1));
  console.log(`${key} : ${vues} vues, ${releves.length} rangées mesurées, ${defauts.length} défauts ${result.erreur}`);
  return { erreur: result.erreur, vues, defauts };
}

const results = new Map<string, Promise<Awaited<ReturnType<typeof parcourir>>>>();
test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const page = await browser.newPage();
  await page.goto(`${origin}/login`, { timeout: 280_000 }); await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await page.close();
  const ecole = (async () => { const f = fixture(); await seed(f); await activerRepartition(f); return f; })();
  const queue = [...chosen], settled = new Map<string, (value: Awaited<ReturnType<typeof parcourir>>) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => { for (let key = queue.shift(); key; key = queue.shift()) settled.get(key)!(await ecole.then((f) => parcourir(browser, f, key)).catch((error) => ({ erreur: String(error).slice(0, 900), vues: 0, defauts: [] }))); };
  for (let i = 0; i < 5; i++) void worker();
});

for (const key of chosen) test(`rangées sur une ligne : ${key}`, async () => {
  test.setTimeout(2_000_000);
  await results.get(key)!; // Le bilan juge : un échec ici relancerait tous les rôles depuis le début.
});

test("bilan : une seule ligne à chaque largeur, pour chaque rôle", async () => {
  test.setTimeout(2_000_000);
  const fautes: string[] = [];
  for (const key of chosen) {
    const vu = await results.get(key)!;
    if (vu.erreur) fautes.push(`${key} : parcours arrêté, ${vu.erreur}`);
    if (vu.vues <= 3) fautes.push(`${key} : ${vu.vues} vues seulement`);
    fautes.push(...vu.defauts.map((item) => `${key} : ${item}`));
  }
  await writeFile(`${OUT}/bilan.json`, JSON.stringify(fautes, null, 1));
  expect(fautes).toEqual([]);
});

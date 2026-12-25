import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { expect, test, type Browser } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { mesurerTableaux, reponseEnRetard, type MesureTableau } from "./support/mesureTableaux";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// 25/12/2026 (Pacifique) : « défilement fluide, partout, tous les rôles, téléphone et ordinateur ». Même parcours que l'essai
// des barres de boutons ; à chaque écran, chaque tableau plus large que l'écran est poussé jusqu'au bout à 320, 390 et 1440 :
// aucun retour en arrière, largeurs constantes et égales aux largeurs naturelles, barre visible qui suit.
// Émulateurs et données fictives uniquement. Les rôles avancent par cinq en même temps.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/defilement-tous-ecrans";
const BUDGET = Number(process.env.ACADEA_RECENSEMENT_MS || 240_000);
type Ligne = MesureTableau & { role: string; vue: string; largeur: number };
type Bilan = { vues: number; erreur: string; lignes: Ligne[] };

async function parcourir(browser: Browser, f: Fixture, key: string): Promise<Bilan> {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  await page.addInitScript(reponseEnRetard);
  const lignes: Ligne[] = [], photo = page.screenshot.bind(page), vus = new Set<string>();
  // Le parcours prend une image par écran et par taille : c'est là que les tableaux sont mesurés.
  page.screenshot = async (options) => {
    const nom = basename(options?.path ?? ""), largeur = page.viewportSize()?.width ?? 0;
    if (!/-clair-(320|390|1440)\.png$/.test(nom)) return Buffer.alloc(0);
    const mesures = await page.evaluate(mesurerTableaux);
    lignes.push(...mesures.map((mesure) => ({ ...mesure, role: key, vue: nom.replace(/-clair-.*/, ""), largeur })));
    const neuf = mesures.some((mesure) => !vus.has(`${mesure.nom}|${largeur}`));
    for (const mesure of mesures) vus.add(`${mesure.nom}|${largeur}`);
    return neuf ? photo(options) : Buffer.alloc(0);
  };
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: "-tableaux", version: "émulateurs", photosEnPlus: true, mesure: "rangees", outils: String(pageTools), accueil: `${origin}/`,
    noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error: unknown) => String(error), connexion: async () => {
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        const barre = page.locator(".mobile-bottom-navigation__item").first();
        const ouvert = await barre.waitFor({ timeout: 60_000 }).then(() => true, () => false);
        await page.waitForTimeout(4_000);
        if (ouvert && await barre.isVisible()) return;
      }
    } });
  await context.close().catch(() => undefined);
  return { vues: result.vues, erreur: result.erreur, lignes };
}

test("chaque tableau de chaque rôle défile sans retour en arrière", async ({ browser }) => {
  test.setTimeout(2_000_000);
  await mkdir(OUT, { recursive: true });
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await context.close();
  // ACADEA_TABLEAUX_PARTIE = « 1/3 » : un rôle sur trois, pour partager le travail entre plusieurs machines.
  const [partie, total] = (process.env.ACADEA_TABLEAUX_PARTIE || "1/1").split("/").map(Number);
  const file = Object.keys(ROLES).filter((key, index) => index % total === partie - 1 && (!process.env.ACADEA_RECENSEMENT_ROLES || process.env.ACADEA_RECENSEMENT_ROLES.split(",").includes(key)));
  const bilans = new Map<string, Bilan>();
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let key = file.shift(); key; key = file.shift()) {
      const f = fixture();
      const bilan = await (async () => { await seed(f); await activerRepartition(f); return parcourir(browser, f, key); })().catch((error): Bilan => ({ vues: 0, erreur: String(error).slice(0, 900), lignes: [] }));
      bilans.set(key, bilan);
      await writeFile(join(OUT, `tableaux-${key}.json`), JSON.stringify(bilan, null, 1));
      console.log(`${key} : ${bilan.vues} écrans, ${bilan.lignes.length} mesures de tableaux ${bilan.erreur}`);
    }
  }));
  const defauts: string[] = [];
  for (const [key, bilan] of bilans) {
    expect.soft(bilan.erreur, `${key} : parcours`).toBe("");
    expect.soft(bilan.vues, `${key} : écrans ouverts`).toBeGreaterThan(0);
    for (const ligne of bilan.lignes) {
      const ou = `${ligne.vue} à ${ligne.largeur} « ${ligne.nom} »`;
      if (ligne.reculs.length) defauts.push(`retour en arrière (${ligne.reculs.slice(0, 5).join(", ")}) — ${ou}`);
      if (ligne.bout > 1) defauts.push(`bout non atteint (${ligne.bout}) — ${ou}`);
      if (ligne.largeurs !== 1) defauts.push(`${ligne.largeurs} largeurs de colonnes — ${ou}`);
      if (ligne.ecartNaturel < 0) defauts.push(`largeurs pas figées — ${ou}`);
      if (ligne.ecartNaturel > 1) defauts.push(`largeurs figées différentes des naturelles (${ligne.ecartNaturel}) — ${ou}`);
      if (ligne.barre !== "suit") defauts.push(`barre ${ligne.barre} — ${ou}`);
    }
  }
  await writeFile(join(OUT, "defauts-tableaux.json"), JSON.stringify(defauts, null, 1));
  const toutes = [...bilans.values()].flatMap((bilan) => bilan.lignes);
  expect.soft(toutes.length, "des tableaux ont bien été mesurés").toBeGreaterThan(5);
  expect.soft(defauts, "aucun défaut de défilement").toEqual([]);
});

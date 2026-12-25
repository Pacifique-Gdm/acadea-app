import { mkdir, readFile, writeFile } from "node:fs/promises";
import { expect, test, type Browser } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// Barre de boutons au téléphone, sur TOUS les écrans (demande de Pacifique, 24/12/2026). Même parcours et mêmes écoles fictives
// que l'essai captures-espace-gauche : pour chaque rôle, l'essai ouvre les onglets, puis tout ce qui s'ouvre depuis eux.
// Il mesure chaque rangée à 320, 360, 390 et 430 px, texte à 100 et 125 %, et garde les images (320, 390, 1440).
// Règle vérifiée : dans une barre, une seule ligne, texte entier, police de 14 px ; rien ne sort de la page ; « PDF » écrit.
// Émulateurs et données fictives uniquement. Les rôles avancent par cinq en même temps.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/barre-tous-ecrans";
const PHONE = (process.env.ACADEA_RECENSEMENT_MESURE || "telephone") === "telephone";
const BUDGET = Number(process.env.ACADEA_RECENSEMENT_MS || 240_000);

/** Parcours commun avec la recette du site d'essai (mêmes gestes, mêmes mesures), au téléphone ou sur ordinateur. */
async function census(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: "-emulateurs", version: "1.98.4, émulateurs", photosEnPlus: true, mesure: PHONE ? "rangees" : "espace", apercu: true, outils: pageTools.toString(), accueil: `${origin}/`,
    onglets: process.env.ACADEA_RECENSEMENT_ONGLETS, noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      // GitHub très chargé : l'écran « Votre session reste active » demande de réessayer. On réessaie, trois fois au plus.
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        const barre = page.locator(".mobile-bottom-navigation__item").first();
        const ouvert = await barre.waitFor({ timeout: 60_000 }).then(() => true, () => false);
        await page.waitForTimeout(4_000);
        if (ouvert && await barre.isVisible()) return;
        console.log(`${key} : écran non chargé, nouvel essai`);
      }
    } });
  await context.close().catch(() => undefined);
  return { count: result.vues, failure: result.erreur };
}

const chosen = (process.env.ACADEA_RECENSEMENT_ROLES || Object.keys(ROLES).join(",")).split(",").filter((key) => ROLES[key]);
const results = new Map<string, Promise<{ count: number; failure: string }>>();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await context.close();
  // Cinq rôles à la fois, chacun dans sa propre école fictive ; les émulateurs sont jetés à la fin.
  const queue = [...chosen], settled = new Map<string, (value: { count: number; failure: string }) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      const outcome = await (async () => { const f = fixture(); await seed(f); await activerRepartition(f); return census(browser, f, key); })().catch((error) => ({ count: 0, failure: String(error).slice(0, 900) }));
      if (outcome.failure) await writeFile(`${OUT}/echec-${key}.json`, JSON.stringify(outcome));
      console.log(`${key} : ${outcome.count} vues mesurées ${outcome.failure}`);
      settled.get(key)!(outcome);
    }
  };
  for (let i = 0; i < 5; i++) void worker();
});

for (const key of chosen) test(`parcours de tous les écrans : ${key}`, async () => {
  test.setTimeout(2_000_000);
  await results.get(key)!; // un échec est noté dans le fichier du rôle et rendu par le bilan, sans relancer les autres
});

type Mesure = { texte: string; type: string; coupe: boolean; lignesTexte: number; police: number[]; telechargement: string };
type Rangee = { barre: boolean; lignes: number; page: number; elements: Mesure[] };
/** Défauts mesurés dans les barres d'un rôle, à chaque taille ; les autres rangées (formulaires) sont vérifiées par toutesLesRangees.test.ts. */
async function relire(key: string) {
  const { lignes } = JSON.parse(await readFile(`${OUT}/rangees-${key}-emulateurs.json`, "utf8")) as { lignes: Array<{ onglet: string; chemin: string[]; capture: string; rangees: Record<string, Rangee[]> }> };
  return lignes.flatMap((vue) => Object.entries(vue.rangees).flatMap(([taille, rows]) => rows.flatMap((row) => {
    const large = taille.endsWith("-125") ? 17.5 : 14, nom = `${vue.capture} (${[vue.onglet, ...vue.chemin].join(" > ")}) ${taille} : ${row.elements.map((item) => item.texte).join(" | ")}`, faults: string[] = [];
    if (row.page > 0) faults.push(`la page dépasse de ${row.page} px`);
    if (row.elements.some((item) => item.telechargement === "icône seule")) faults.push("« PDF » pas écrit");
    if (row.barre) {
      if (row.lignes !== 1) faults.push(`${row.lignes} lignes`);
      for (const item of row.elements) if (item.coupe || item.lignesTexte > 1) faults.push(`« ${item.texte} » coupé ou à la ligne`);
      if (row.elements.some((item) => item.police.some((size) => Math.abs(size - large) > 0.15))) faults.push(`police ${[...new Set(row.elements.flatMap((item) => item.police))].join(", ")}`);
    }
    return faults.map((fault) => `${fault} — ${nom}`);
  })));
}

test("bilan : chaque rôle a été ouvert et mesuré", async () => {
  test.setTimeout(2_000_000);
  const defauts: string[] = [];
  for (const key of chosen) {
    const outcome = await results.get(key)!;
    expect.soft(outcome.failure, `${key} : parcours`).toBe("");
    expect.soft(outcome.count, `${key} : vues mesurées`).toBeGreaterThan(0);
    if (PHONE && outcome.count) defauts.push(...await relire(key));
  }
  await writeFile(`${OUT}/defauts.json`, JSON.stringify(defauts, null, 1));
  expect.soft(defauts, "aucun défaut mesuré dans les barres").toEqual([]);
});

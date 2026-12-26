import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// Titres et notes uniformes (règle permanente de Pacifique, 26/12/2026 ; src/styles/titres.css). Pour chaque rôle, l'essai ouvre
// onglets, tiroirs et fenêtres, mesure les styles RÉELS de chaque titre et de chaque note à 320 et 1440 px, en clair et en sombre,
// et les compare à ceux de l'écran « Contrôle ». Émulateurs et données fictives uniquement.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/uniformite-titres";
const BUDGET = Number(process.env.ACADEA_TITRES_MS || 270_000);
const chosen = (process.env.ACADEA_TITRES_ROLES || Object.keys(ROLES).join(",")).split(",").filter((key) => ROLES[key]);

type Mesure = { sorte: "ecran" | "tiroir" | "partie" | "note" | "reste"; texte: string; style: string; coupe: boolean; ecart: number | null };
/** Modèle : les valeurs de « Contrôle » (vérifiées plus bas sur l'écran lui-même), « taille/interligne graisse couleur ». */
const ENCRE = { clair: "rgb(20, 33, 61)", sombre: "rgb(226, 232, 240)" }, GRIS = { clair: "rgb(100, 116, 139)", sombre: "rgb(148, 163, 184)" };
const modele = (sorte: Mesure["sorte"], largeur: number, theme: "clair" | "sombre") => ({
  ecran: `24px/32px 700 ${ENCRE[theme]}`, tiroir: `18px/28px 700 ${ENCRE[theme]}`, partie: `16px/24px 700 ${ENCRE[theme]}`,
  note: `${largeur < 640 ? "12px/16px" : "14px/20px"} 400 ${GRIS[theme]}`, reste: "aucun",
})[sorte];

/** Posée dans la page : tous les titres et toutes les notes visibles, avec leur style calculé. */
function lireTitres(): Mesure[] {
  const hors = ".acadea-pdf, .acadea-pdf *, .acadea-pdf-viewer *, .sr-only, [data-titre-libre]";
  const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden" && !el.matches(hors); };
  const lire = (el: Element, sorte: Mesure["sorte"]): Mesure => {
    const css = getComputedStyle(el), avant = el.previousElementSibling;
    return { sorte, texte: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 90), style: `${css.fontSize}/${css.lineHeight} ${css.fontWeight} ${css.color}`,
      coupe: el.scrollWidth > el.clientWidth + 1 && css.display !== "inline" && css.overflowX !== "visible",
      ecart: sorte === "note" && avant?.matches("h1,h2,h3,h4,h5,h6") ? Math.round(el.getBoundingClientRect().top - avant.getBoundingClientRect().bottom) : null };
  };
  const titres = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(visible);
  const notes = [...document.querySelectorAll(".note-titre")].filter((el) => visible(el) && !el.querySelector(":scope > p"));
  // Une petite phrase grise juste sous un titre, écrite hors de la règle.
  const restes = titres.map((el) => el.nextElementSibling).filter((el): el is Element => Boolean(el?.matches("p:not(.note-titre)")) && visible(el!) && /\btext-(xs|sm|\[1\dpx\])/.test(el!.className) && /\btext-slate-(400|500|600)/.test(el!.className) && !/\b(rounded|border|font-semibold)/.test(el!.className));
  return [...titres.map((el) => lire(el, el.matches("h1, .titre-ecran, [data-section-title] > h2") ? "ecran" : el.matches(".titre-fenetre, [data-drawer-head] > h2") ? "tiroir" : "partie")),
    ...notes.map((el) => lire(el, "note")), ...restes.map((el) => lire(el, "reste"))];
}

const theme = (page: Page, sombre: boolean) => page.evaluate((d) => { document.documentElement.classList.toggle("dark", d); document.documentElement.classList.toggle("light", !d); }, sombre);
/** Mesure et photographie la vue ouverte, à 320 et à 1440. */
async function relever(page: Page, etape: string, nom: string) {
  const releves: Array<Mesure & { etape: string; largeur: number; theme: "clair" | "sombre" }> = [];
  for (const [largeur, hauteur] of [[320, 720], [1440, 900]]) {
    await page.setViewportSize({ width: largeur, height: hauteur }); await page.waitForTimeout(150);
    for (const t of ["clair", "sombre"] as const) {
      await theme(page, t === "sombre"); await page.waitForTimeout(60);
      releves.push(...(await page.evaluate(lireTitres)).map((item) => ({ etape, largeur, theme: t, ...item })));
      if (t === "clair") await page.screenshot({ path: `${OUT}/${nom}-${largeur}.png` });
    }
  }
  await theme(page, false); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(120);
  return releves;
}
type Releve = Awaited<ReturnType<typeof relever>>[number];
const defaut = (item: Releve) => {
  const attendu = modele(item.sorte, item.largeur, item.theme), fautes: string[] = [];
  if (item.sorte === "reste") fautes.push("note écrite hors de la règle commune");
  else if (item.style !== attendu) fautes.push(`${item.sorte} : ${item.style} au lieu de ${attendu}`);
  if (item.coupe) fautes.push("texte coupé");
  if (item.ecart !== null && Math.abs(item.ecart) > 1) fautes.push(`note à ${item.ecart} px de son titre au lieu de 0`);
  return fautes.map((faute) => `${faute} — « ${item.texte} » (${item.etape}, ${item.largeur} ${item.theme})`);
};

async function parcourir(browser: Browser, key: string) {
  const f = fixture(); await seed(f); await activerRepartition(f);
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  const releves: Releve[] = [], vues: { etape: string; image: string }[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { const x = document.createElement("style"); x.textContent = "*{transition:none!important}"; document.head.append(x); }));
  const stable = { calme: async () => undefined, releve: async () => undefined, controle: async (etape: string) => {
    const image = `${key}-${String(vues.length + 1).padStart(3, "0")}`;
    releves.push(...await relever(page, etape, image)); vues.push({ etape, image });
  } };
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: "-titres", version: "titres", mesure: "stable", stable, outils: pageTools.toString(), accueil: `${origin}/`,
    noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        if (await page.locator(".mobile-bottom-navigation__item").first().waitFor({ timeout: 60_000 }).then(() => true, () => false)) { await page.waitForTimeout(1500); return; }
      }
    } });
  await context.close().catch(() => undefined);
  const defauts = [...new Set(releves.flatMap(defaut))];
  await writeFile(`${OUT}/titres-${key}.json`, JSON.stringify({ role: key, erreur: result.erreur, vues, defauts, titres: [...new Map(releves.map((item) => [[item.sorte, item.texte, item.largeur, item.theme].join("|"), item])).values()] }, null, 1));
  console.log(`${key} : ${vues.length} vues, ${releves.length} titres et notes mesurés, ${defauts.length} défauts ${result.erreur}`);
  return { erreur: result.erreur, vues: vues.length, defauts, releves };
}

const results = new Map<string, Promise<Awaited<ReturnType<typeof parcourir>>>>();
test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const page = await browser.newPage();
  await page.goto(`${origin}/login`, { timeout: 280_000 }); await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await page.close();
  // Cinq rôles à la fois, chacun dans sa propre école fictive.
  const queue = [...chosen], settled = new Map<string, (value: Awaited<ReturnType<typeof parcourir>>) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => { for (let key = queue.shift(); key; key = queue.shift()) settled.get(key)!(await parcourir(browser, key).catch((error) => ({ erreur: String(error).slice(0, 900), vues: 0, defauts: [], releves: [] }))); };
  for (let i = 0; i < 5; i++) void worker();
});

for (const key of chosen) test(`titres et notes comme « Contrôle » : ${key}`, async () => {
  test.setTimeout(2_000_000);
  const vu = await results.get(key)!;
  expect.soft(vu.erreur, "parcours sans arrêt").toBe("");
  expect.soft(vu.vues, "écrans ouverts").toBeGreaterThan(3);
  expect.soft(vu.defauts, "styles réels identiques à « Contrôle »").toEqual([]);
});

test("le modèle est bien l'écran « Contrôle » lui-même", async () => {
  test.skip(!chosen.includes("administrateur"), "le modèle se mesure avec l'Administrateur");
  test.setTimeout(2_000_000);
  const { releves } = await results.get("administrateur")!;
  for (const largeur of [320, 1440]) for (const t of ["clair", "sombre"] as const) {
    const ici = releves.filter((item) => item.largeur === largeur && item.theme === t);
    expect(ici.find((item) => item.sorte === "ecran" && item.texte === "Contrôle")?.style).toBe(modele("ecran", largeur, t));
    expect(ici.find((item) => item.sorte === "note" && item.texte === "Frais scolaires, paiements, historique et soldes restants.")).toMatchObject({ style: modele("note", largeur, t), ecart: 0 });
  }
});

test("écran de connexion", async ({ page }) => {
  await page.goto(`${origin}/login`); await page.locator("form").first().waitFor({ timeout: 60_000 }); await page.waitForTimeout(1_000);
  expect((await relever(page, "Connexion", "connexion")).flatMap(defaut)).toEqual([]);
});

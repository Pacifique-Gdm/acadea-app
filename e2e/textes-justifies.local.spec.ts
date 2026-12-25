// Textes justifiés dans tout Acadéa (règle permanente de Pacifique, 25/12/2026) : ouvre tous les écrans d'un rôle et contrôle
// chaque texte affiché. Émulateurs et données fictives uniquement (projet demo-acadea).
import { mkdir, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi } from "./support/ecolesFictives";
import { outilTextes, type DefautTexte } from "./support/controleTextes";
import { fixture, origin } from "./support/emulatorRecipe";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

const OUT = "test-results/textes", BUDGET = Number(process.env.ACADEA_TEXTES_MS || 420_000);
const ROLE = (process.env.ACADEA_TEXTES_ROLES || Object.keys(ROLES).join(",")).split(",");
const TAILLES = (process.env.ACADEA_TEXTES_TAILLES || "320,390,1440").split(",").map(Number);

for (const key of ROLE) for (const taille of TAILLES) test(`textes ${key} ${taille}`, async ({ browser }) => {
  test.setTimeout(BUDGET + 400_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture(); await seed(f); await activerRepartition(f);
  const { page, context } = await f.session(browser, key, {}, undefined, async (target) => { await serveApi(target); });
  await page.setViewportSize({ width: taille, height: 800 });
  await page.addInitScript(`(${outilTextes.toString()})();`);
  const defauts = new Map<string, DefautTexte & { etape: string }>(), vides = new Map<string, unknown>(), horsCadre = new Map<string, unknown>(), images: { etape: string; image: string }[] = [], vus = new Set<string>();
  let ecrans = 0, justifies = 0, coupes = 0, temoins = 0;
  const stable = {
    controle: async (etape: string) => {
      const vu = await page.evaluate(() => (window as unknown as { __textes(): { justifies: number; coupes: number; defauts: DefautTexte[]; vides: { texte: string; largeur: number }[]; horsCadre: string[] } }).__textes());
      // Témoin : sur chaque écran, un paragraphe long posé puis retiré doit être justifié, le même texte dans un bouton jamais, ni « Ajouté par… le… ».
      temoins += await page.evaluate(async () => {
        const bloc = document.createElement("div"), texte = "Un texte de plusieurs lignes doit être justifié sur cet écran. ".repeat(4);
        bloc.style.cssText = "position:absolute;left:0;top:0;width:220px"; bloc.innerHTML = `<p>${texte}</p><button type="button"><p>${texte}</p></button><p>Ajouté par Compte fictif administrateur le 25/12/2026 à 18 h 09</p>`;
        document.body.append(bloc);
        for (let image = 0; image < 3; image++) await new Promise((suite) => requestAnimationFrame(suite));
        const [libre, bouton, info] = [...bloc.querySelectorAll("p")].map((p) => getComputedStyle(p).textAlign), haut = bloc.querySelector("p")!.getClientRects()[0]?.height ?? 0;
        bloc.remove();
        return libre === "justify" && bouton !== "justify" && info === "left" && haut > 40 ? 1 : 0;
      });
      ecrans++; justifies += vu.justifies; coupes += vu.coupes;
      for (const texte of vu.horsCadre) horsCadre.set(texte.replace(/\d+/g, "#"), { etape, texte });
      for (const item of vu.vides) vides.set(item.texte.replace(/\d+/g, "#"), { etape, ...item });
      for (const item of vu.defauts) defauts.set([item.sorte, item.balise, item.texte].join("|").replace(/\d+/g, "#"), { etape, ...item });
      if (vu.justifies && images.length < 60 && !vus.has(etape)) { vus.add(etape); images.push({ etape, image: (await page.screenshot({ type: "jpeg", quality: 60 })).toString("base64") }); }
    },
    calme: async () => undefined, releve: async () => undefined,
  };
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: `-${taille}`, version: "textes", mesure: "stable", taille, stable, outils: pageTools.toString(), accueil: `${origin}/`,
    noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        const barre = page.locator(".mobile-bottom-navigation__item").first();
        if (await barre.waitFor({ timeout: 60_000 }).then(() => true, () => false)) { await page.waitForTimeout(1500); return; }
      }
    } });
  const liste = [...defauts.values()];
  await writeFile(`${OUT}/textes-${key}-${taille}.json`, JSON.stringify({ role: key, taille, ecrans, justifies, coupes, erreur: result.erreur, defauts: liste, vides: [...vides.values()], horsCadre: [...horsCadre.values()] }, null, 1));
  const planche = await context.newPage(), colonnes = taille < 640 ? 6 : 3;
  for (let i = 0; i * colonnes * 2 < images.length; i++) {
    await planche.setViewportSize({ width: 1800, height: 900 });
    await planche.setContent(`<body style="margin:10px;font:12px sans-serif"><div style="display:grid;grid-template-columns:repeat(${colonnes},1fr);gap:8px">${images.slice(i * colonnes * 2, (i + 1) * colonnes * 2).map((item) => `<div>${item.etape.replace(/</g, "")}<img style="width:100%;border:1px solid #888" src="data:image/jpeg;base64,${item.image}"></div>`).join("")}</div>`);
    await planche.waitForTimeout(300);
    await planche.screenshot({ path: `${OUT}/planche-${key}-${taille}-${i + 1}.jpg`, type: "jpeg", quality: 72, fullPage: true });
  }
  console.log(`${key} ${taille} : ${ecrans} écrans, ${justifies} textes justifiés, ${coupes} mots coupés, ${liste.length} défauts ${result.erreur}`);
  await context.close().catch(() => undefined);
  expect.soft(result.erreur, "parcours sans arrêt").toBe("");
  // Sur ordinateur, un rôle peut n'avoir aucun texte de deux lignes : le témoin prouve la règle sur chaque écran.
  expect.soft(ecrans, "écrans parcourus").toBeGreaterThan(10);
  expect.soft(temoins, "règle active sur chaque écran").toBe(ecrans);
  if (taille < 640) expect.soft(justifies, "textes justifiés mesurés").toBeGreaterThan(0);
  expect.soft(liste.map((item) => `${item.sorte} · ${item.etape} · « ${item.texte} » · ${item.fichier} · ${item.balise}`), "défauts").toEqual([]);
});

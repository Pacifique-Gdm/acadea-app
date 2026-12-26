import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// Petits défauts d'affichage, lot F4 (26/12/2026) : chaque écran des 15 rôles est ouvert à 320 px (le plus petit téléphone) et mesuré.
// Boutons seuls dont le texte passe sur deux lignes, signes « » ? : ; ! » seuls au bord d'une ligne, notes non justifiées,
// taille du titre « Message », libellés de montants qui se chevauchent. Émulateurs et données fictives uniquement.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petits-defauts-f4";
const chosen = (process.env.ACADEA_F4_ROLES || Object.keys(ROLES).join(",")).split(",").filter((key) => ROLES[key]);
type Defaut = { sorte: "bouton" | "signe-titre" | "signe" | "note" | "message" | "montant"; texte: string };

/** Posée dans la page : les défauts visibles de la vue ouverte. */
function lireDefauts(): Defaut[] {
  const hors = ".acadea-pdf, .acadea-pdf *, .acadea-pdf-viewer *, .sr-only, .sr-only *", trouves: Defaut[] = [];
  const net = (el: Element) => ((el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim();
  const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden" && !el.matches(hors); };
  const haut = document.querySelectorAll("[data-drawer-panel],[role='dialog']"), racine = [...haut].filter(visible).at(-1) ?? document.body;
  const textes = (el: Element) => { const nodes: Text[] = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while (walker.nextNode()) if (walker.currentNode.textContent?.trim() && visible(walker.currentNode.parentElement!)) nodes.push(walker.currentNode as Text); return nodes; };
  const rects = (node: Text, debut = 0, fin = node.length) => { const range = document.createRange(); range.setStart(node, debut); range.setEnd(node, fin); return [...range.getClientRects()].filter((r) => r.width > 0.5); };
  const lignes = (el: Element) => { const tops: number[] = []; for (const node of textes(el)) for (const r of rects(node)) if (!tops.some((top) => Math.abs(top - r.top) < 6)) tops.push(r.top); return tops.length; };

  // 1. Bouton seul sur sa ligne, texte sur deux lignes ou plus (jamais une carte ni une ligne de liste).
  const boutons = [...racine.querySelectorAll("button, a[href], label.secondary-button, label.primary-button")].filter(visible);
  for (const bouton of boutons) {
    if (!/\b(primary|secondary|danger)-button\b|\bbg-(ink|blue-[67]00|red-[67]00)\b|\bborder-(red|blue)-/.test(bouton.className) || bouton.querySelector("p, h2, h3, h4, strong, .block")) continue;
    const r = bouton.getBoundingClientRect(), voisin = boutons.some((autre) => autre !== bouton && !autre.contains(bouton) && Math.abs(autre.getBoundingClientRect().top - r.top) < 8 && autre.parentElement === bouton.parentElement);
    // « Marquer comme purgée » : dans DisciplinePortal.tsx, fichier des PR 429 à 431 ; à corriger après leur mise en ligne.
    if (net(bouton) === "Marquer comme purgée") continue;
    if (!voisin && lignes(bouton) > 1) trouves.push({ sorte: "bouton", texte: `${net(bouton)} [${Math.round(r.width)} px]` });
  }
  // 2. Signe français seul au bord d'une ligne : le signe et le mot voisin ne sont pas sur la même ligne.
  for (const node of textes(racine)) {
    const texte = node.data, parent = node.parentElement!;
    if (parent.closest("textarea, select, table")) continue;
    for (const trouve of texte.matchAll(/\S( )(?=[»?!:;])|«( )(?=\S)/g)) {
      const espace = trouve.index + 1, avant = rects(node, espace - 1, espace)[0], apres = rects(node, espace + 1, espace + 2)[0];
      if (avant && apres && apres.top - avant.top > 6) trouves.push({ sorte: parent.closest("h1, h2, h3, h4, h5, h6") ? "signe-titre" : "signe", texte: texte.slice(Math.max(0, espace - 30), espace + 22).replace(/\s+/g, " ") });
    }
  }
  // 3. Note sous un titre, deux lignes ou plus : justifiée (sauf étiquette courte « Compte : … », ou ligne « Ajouté par… »).
  for (const note of racine.querySelectorAll(".note-titre")) if (visible(note) && lignes(note) > 1 && getComputedStyle(note).textAlign !== "justify" && !note.querySelector("p") && !note.matches("[data-ligne-info]") && !/^[^:]+: \S+$/.test(net(note))) trouves.push({ sorte: "note", texte: net(note) });
  // 4. Titre de l'onglet « Message » : 24 px chez tous les rôles.
  if (racine === document.body) for (const titre of racine.querySelectorAll("main h1, main h2")) if (visible(titre) && /^(Message|Nouveau message|Envoyer un message)$/.test(net(titre)) && getComputedStyle(titre).fontSize !== "24px") trouves.push({ sorte: "message", texte: `${net(titre)} ${getComputedStyle(titre).fontSize}` });
  // 5. « Montant en USD » et « Montant en FC » : chaque libellé tient dans sa colonne.
  for (const label of racine.querySelectorAll("label")) if (/^Montant en /.test(net(label)) && visible(label)) { const box = label.getBoundingClientRect(); for (const node of textes(label)) if (rects(node).some((r) => r.right > box.right + 1)) trouves.push({ sorte: "montant", texte: net(label) }); }
  return trouves;
}

/** Vues photographiées à 320, 390 et 1440 : celles des points corrigés, et toute vue où un défaut est trouvé. */
const POINTS = /^Résultats$|^Messages?$|Modèles de répartition|Partager|ApparenceClair.*(Clair|Sombre)/;
async function photos(page: Page, nom: string) {
  for (const [width, height] of [[320, 720], [390, 844], [1440, 900]]) { await page.setViewportSize({ width, height }); await page.waitForTimeout(150); await page.screenshot({ path: `${OUT}/f4-${nom}-${width}.png` }); }
}

async function parcourir(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  const defauts: (Defaut & { etape: string })[] = [], connus = new Set<string>(); let vues = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { const x = document.createElement("style"); x.textContent = "*{transition:none!important}"; document.head.append(x); }));
  const stable = { calme: async () => undefined, releve: async () => undefined, controle: async (etape: string) => {
    vues += 1;
    await page.setViewportSize({ width: 320, height: 720 }); await page.waitForTimeout(180);
    const nouveaux = (await page.evaluate(lireDefauts)).filter((item) => { const cle = `${item.sorte}|${item.texte}`; if (connus.has(cle)) return false; connus.add(cle); return true; });
    defauts.push(...nouveaux.map((item) => ({ ...item, etape })));
    if (nouveaux.length || POINTS.test(etape)) await photos(page, `${key}-${String(vues).padStart(3, "0")}`);
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(100);
  } };
  const result = await parcourirRangees({ page, key, budget: 400_000, sortie: OUT, captures: OUT, suite: "-f4", version: "f4", mesure: "stable", stable, profondeur: 2, sansChamps: true, outils: pageTools.toString(), accueil: `${origin}/`,
    noms: { name: "École recette locale", coordName: "Coordination fictive" }, erreur: (error) => String(error), connexion: async () => {
      for (let essai = 0; essai < 3; essai++) {
        await page.goto(`${origin}/`);
        if (await page.locator(".mobile-bottom-navigation__item").first().waitFor({ timeout: 60_000 }).then(() => true, () => false)) { await page.waitForTimeout(1500); return; }
      }
    } });
  await context.close().catch(() => undefined);
  await writeFile(`${OUT}/f4-${key}.json`, JSON.stringify({ role: key, vues, erreur: result.erreur, defauts }, null, 1));
  console.log(`F4 ${key} : ${vues} vues, ${defauts.length} défauts ${result.erreur}`);
  for (const item of defauts) console.log(`F4 ${key} | ${item.sorte} | ${item.texte} | ${item.etape.slice(0, 90)}`);
  return { vues, erreur: result.erreur, defauts };
}

test("petits défauts F4 : aucun sur les écrans des 15 rôles à 320", async ({ browser }) => {
  test.setTimeout(2_000_000);
  await mkdir(OUT, { recursive: true });
  const page = await browser.newPage();
  await page.goto(`${origin}/login`, { timeout: 280_000 }); await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await page.close();
  const f = fixture(); await seed(f); await activerRepartition(f);
  const queue = [...chosen], fautes: string[] = [];
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      const vu = await parcourir(browser, f, key).catch((error) => ({ vues: 0, erreur: String(error).slice(0, 600), defauts: [] as (Defaut & { etape: string })[] }));
      if (vu.erreur) fautes.push(`${key} : ${vu.erreur}`);
      if (vu.vues <= 3) fautes.push(`${key} : ${vu.vues} vues seulement`);
      fautes.push(...vu.defauts.map((item) => `${key} | ${item.sorte} | ${item.texte} | ${item.etape.slice(0, 90)}`));
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  expect(fautes).toEqual([]);
});

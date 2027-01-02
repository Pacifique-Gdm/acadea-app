import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { activerRepartition, pageTools, ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";
import { parcourirRangees } from "./support/parcoursRangees.mjs";

// Titres et notes uniformes (règle permanente de Pacifique, 26/12/2026 ; src/styles/titres.css). Pour chaque rôle, l'essai ouvre
// onglets, tiroirs et fenêtres, mesure les styles RÉELS de chaque titre et de chaque note à 320 et 1440 px, en clair et en sombre,
// et les compare à ceux de l'écran « Contrôle ». Émulateurs et données fictives uniquement.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/uniformite-titres";
/** Images seulement sur demande : 1 100 fichiers ralentissent le téléchargement ; la mesure, elle, est toujours complète. */
const IMAGES = process.env.ACADEA_TITRES_IMAGES === "1";
const BUDGET = Number(process.env.ACADEA_TITRES_MS || 400_000);
const chosen = (process.env.ACADEA_TITRES_ROLES || Object.keys(ROLES).join(",")).split(",").filter((key) => ROLES[key]);

/** Seul rôle de l'école fictive qui peut modifier l'horaire publié de toute l'école. */
const HORAIRE_ROLE = "directeur-etudes";

type Mesure = { sorte: "ecran" | "tiroir" | "nomLong" | "partie" | "note" | "reste"; texte: string; style: string; coupe: boolean; ecart: number | null };
/** Modèle : les valeurs de « Contrôle » (vérifiées plus bas sur l'écran lui-même), « taille/interligne graisse couleur ». */
const ENCRE = { clair: "rgb(20, 33, 61)", sombre: "rgb(226, 232, 240)" }, GRIS = { clair: "rgb(100, 116, 139)", sombre: "rgb(148, 163, 184)" };
const modele = (sorte: Mesure["sorte"], largeur: number, theme: "clair" | "sombre") => ({
  ecran: `24px/32px 700 ${ENCRE[theme]}`, tiroir: `18px/28px 700 ${ENCRE[theme]}`, partie: `16px/24px 700 ${ENCRE[theme]}`,
  // 30/12/2026 : nom d'une fiche (élève, personnel) en titre de fenêtre ; sur plus de deux lignes, 15 px (FicheTete).
  nomLong: `15px/20px 700 ${ENCRE[theme]}`,
  note: `${largeur < 640 ? "12px/16px" : "14px/20px"} 400 ${GRIS[theme]}`, reste: "aucun",
})[sorte];

/** Posée dans la page : tous les titres et toutes les notes visibles, avec leur style calculé. */
function lireTitres(): Mesure[] {
  const hors = ".acadea-pdf, .acadea-pdf *, .acadea-pdf-viewer *, .sr-only, [data-titre-libre]";
  const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden" && !el.matches(hors); };
  const lire = (el: Element, sorte: Mesure["sorte"]): Mesure => {
    const css = getComputedStyle(el);
    // Le titre juste avant : voisin direct, ou titre d'écran d'un bloc voisin (sans cadre ni marge intérieure entre les deux).
    let bloc = el, avant = el.previousElementSibling;
    while (!avant && bloc.parentElement && !parseFloat(getComputedStyle(bloc.parentElement).paddingTop) && !parseFloat(getComputedStyle(bloc.parentElement).borderTopWidth)) { bloc = bloc.parentElement; avant = bloc.previousElementSibling; }
    const h1 = avant?.matches("h1") ? avant : avant?.querySelector("h1");
    const titre = el.previousElementSibling?.matches("h1,h2,h3,h4,h5,h6") ? el.previousElementSibling : h1 && h1.textContent === avant?.textContent ? h1 : null;
    return { sorte, texte: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 90), style: `${css.fontSize}/${css.lineHeight} ${css.fontWeight} ${css.color}`,
      coupe: el.scrollWidth > el.clientWidth + 1 && css.display !== "inline" && css.overflowX !== "visible",
      ecart: sorte === "note" && titre ? Math.round(el.getBoundingClientRect().top - titre.getBoundingClientRect().bottom) : null };
  };
  const titres = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(visible);
  const notes = [...document.querySelectorAll(".note-titre")].filter((el) => visible(el) && !el.querySelector(":scope > p"));
  // Une petite phrase grise juste sous un titre, écrite hors de la règle.
  const restes = titres.map((el) => el.nextElementSibling).filter((el): el is Element => Boolean(el?.matches("p:not(.note-titre)")) && visible(el!) && /\btext-(xs|sm|\[1\dpx\])/.test(el!.className) && /\btext-slate-(400|500|600)/.test(el!.className) && !/\b(rounded|border|font-semibold)/.test(el!.className)
    && !/^Aucune?\s/.test((el!.textContent ?? "").trim())); // « Aucun montant » : un état, pas une note
  return [...titres.map((el) => lire(el, el.matches("[data-nom-long]") ? "nomLong" : el.matches("h1:not(.titre-fenetre), .titre-ecran, [data-section-title] > h2, [data-titre-carte] > aside > h2:not([data-drawer-panel] *)") ? "ecran" : el.matches(".titre-fenetre, [data-drawer-head] > h2") ? "tiroir" : "partie")),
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
      if (t === "clair" && IMAGES) await page.screenshot({ path: `${OUT}/${nom}-${largeur}.png` });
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

/** Le modèle est bien l'écran « Contrôle » lui-même, mesuré avec l'Administrateur. */
function controleModele(releves: Releve[]) {
  return [320, 1440].flatMap((largeur) => (["clair", "sombre"] as const).flatMap((t) => {
    const ici = releves.filter((item) => item.largeur === largeur && item.theme === t);
    const titre = ici.find((item) => item.sorte === "ecran" && item.texte === "Contrôle"), note = ici.find((item) => item.sorte === "note" && item.texte === "Frais scolaires, paiements, historique et soldes restants.");
    return titre?.style === modele("ecran", largeur, t) && note?.style === modele("note", largeur, t) && note.ecart === 0 ? [] : [`« Contrôle » ${largeur} ${t} : ${titre?.style} ; ${note?.style} ; écart ${note?.ecart}`];
  }));
}

async function parcourir(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  const releves: Releve[] = [], vues: { etape: string; image: string }[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { const x = document.createElement("style"); x.textContent = "*{transition:none!important}"; document.head.append(x); }));
  // « Modifier » (Horaires) reste grisé pendant que les congés de l'école se chargent, et le parcours ne suit que les boutons actifs :
  // selon la vitesse du passage, cet écran n'était pas mesuré. Le Directeur des études (toute l'école) l'attend ; le bilan exige sa vue.
  const attendreModifier = async () => { if (key !== HORAIRE_ROLE) return;
    await page.waitForFunction(() => ![...document.querySelectorAll<HTMLButtonElement>("main button")].some((b) => b.disabled && b.getClientRects().length > 0 && b.textContent?.trim() === "Modifier l’horaire en cours" && document.querySelector("main h1")?.textContent === "Horaires"), undefined, { timeout: 30_000 }).catch(() => undefined); };
  const stable = { calme: attendreModifier, releve: async () => undefined, controle: async (etape: string) => {
    const image = `${key}-${String(vues.length + 1).padStart(3, "0")}`;
    releves.push(...await relever(page, etape, image)); vues.push({ etape, image });
  } };
  const result = await parcourirRangees({ page, key, budget: BUDGET, sortie: OUT, captures: OUT, suite: "-titres", version: "titres", mesure: "stable", stable, profondeur: 2, enPlus: key === HORAIRE_ROLE ? { Horaires: 1 } : {}, sansChamps: true, outils: pageTools.toString(), accueil: `${origin}/`,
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
  return { erreur: result.erreur, vues: vues.length, etapes: vues.map((vue) => vue.etape), defauts, releves };
}

const results = new Map<string, Promise<Awaited<ReturnType<typeof parcourir>>>>();
test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const page = await browser.newPage();
  await page.goto(`${origin}/login`, { timeout: 280_000 }); await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await page.close();
  // Cinq rôles à la fois dans UNE école fictive : le parcours n'enregistre rien, et préparer une école par rôle prenait 10 minutes.
  const ecole = (async () => { const f = fixture(); await seed(f); await activerRepartition(f); return f; })();
  const queue = [...chosen], settled = new Map<string, (value: Awaited<ReturnType<typeof parcourir>>) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => { for (let key = queue.shift(); key; key = queue.shift()) settled.get(key)!(await ecole.then((f) => parcourir(browser, f, key)).catch((error) => ({ erreur: String(error).slice(0, 900), vues: 0, etapes: [], defauts: [], releves: [] }))); };
  for (let i = 0; i < 5; i++) void worker();
});

for (const key of chosen) test(`titres et notes comme « Contrôle » : ${key}`, async () => {
  test.setTimeout(2_000_000);
  await results.get(key)!; // Le bilan juge : un échec ici relancerait tous les rôles depuis le début.
});

test("bilan : styles réels identiques à « Contrôle » pour chaque rôle", async () => {
  test.setTimeout(2_000_000);
  const fautes: string[] = [];
  for (const key of chosen) {
    const vu = await results.get(key)!;
    if (vu.erreur) fautes.push(`${key} : parcours arrêté, ${vu.erreur}`);
    if (vu.vues <= 3) fautes.push(`${key} : ${vu.vues} vues seulement`);
    if (key === HORAIRE_ROLE) for (const ecran of ["Horaires > En préparation > Modifier l’horaire en cours", "Horaires > En préparation > Modifier l’horaire en cours > #. Résumé"]) if (!vu.etapes.includes(ecran)) fautes.push(`${key} : écran « ${ecran} » non mesuré`);
    fautes.push(...vu.defauts.map((item) => `${key} : ${item}`));
  }
  if (chosen.includes("administrateur")) fautes.push(...controleModele((await results.get("administrateur")!).releves));
  await writeFile(`${OUT}/bilan.json`, JSON.stringify(fautes, null, 1));
  expect(fautes).toEqual([]);
});

test("écran de connexion", async ({ page }) => {
  await page.goto(`${origin}/login`); await page.locator("form").first().waitFor({ timeout: 60_000 }); await page.waitForTimeout(1_000);
  expect((await relever(page, "Connexion", "connexion")).flatMap(defaut)).toEqual([]);
});

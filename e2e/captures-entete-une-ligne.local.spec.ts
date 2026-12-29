import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ROLES, seed, serveApi, type Fixture } from "./support/ecolesFictives";
import { fixture, origin } from "./support/emulatorRecipe";

// Une seule ligne sous le logo, sous l'en-tête et sous le titre des tiroirs (demande de Pacifique, 29/12/2026).
// Pour chaque compte, à 1280, 1440 et 1920 px : mesure de chaque image dessinée pendant l'ouverture, puis après chaque onglet,
// puis dans deux tiroirs (la cloche et un tiroir de l'écran). Émulateurs et données fictives uniquement.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/entete-une-ligne";
const TAILLES = [[1280, 800], [1440, 900], [1920, 1080]] as const;
const chosen = (process.env.ACADEA_ENTETE_ROLES || Object.keys(ROLES).join(",")).split(",").filter((key) => ROLES[key]);

type Bloc = { haut: number; bas: number; gauche: number; droite: number; hauteur: number; trait: string };
type Mesure = { logo: Bloc | null; entete: Bloc | null; tiroir: (Bloc & { titre: string; pleinEcran: boolean }) | null; bord: number; bande: number; pub: boolean; lateral: boolean; largeur: number };
type Releve = Mesure & { etape: string; ecarts: string[] };

/** Posée dans la page avant l'application : mesure à la demande, et note chaque changement de hauteur dès la première image. */
function outils() {
  const bloc = (el: Element | null | undefined) => {
    if (!el || !el.checkVisibility()) return null;
    const r = el.getBoundingClientRect(), s = getComputedStyle(el), n = (v: number) => Math.round(v * 100) / 100;
    return { haut: n(r.top), bas: n(r.bottom), gauche: n(r.left), droite: n(r.right), hauteur: n(r.height), trait: `${s.borderBottomWidth} ${s.borderBottomColor}` };
  };
  const mesurer = () => {
    const tete = [...document.querySelectorAll("[data-drawer-head]")].filter((el) => el.checkVisibility()).at(-1), tiroir = bloc(tete);
    const entete = document.querySelector("header.sticky, header.fixed");
    // Bord droit utile : la barre de défilement de la page (15 px) n'appartient pas à l'écran.
    let page: Element = document.documentElement;
    for (let up = entete?.parentElement; up && up !== document.body; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowY)) { page = up; break; }
    const cadre = tete?.closest("[data-drawer-overlay]")?.getBoundingClientRect();
    return {
      bord: tiroir && cadre ? cadre.right : page.getBoundingClientRect().left + page.clientWidth,
      logo: bloc(document.querySelector("[data-nav-brand]")), entete: bloc(entete),
      tiroir: tiroir && { ...tiroir, titre: (tete!.querySelector("h2")?.textContent ?? "").trim(), pleinEcran: Boolean(tete!.closest("[data-drawer-plein-ecran]")) },
      bande: Math.round(document.querySelector("[data-environment-banner]")?.getBoundingClientRect().bottom ?? 0),
      pub: Boolean(document.querySelector('[data-testid="header-ad-banner"]')), lateral: document.documentElement.classList.contains("acadea-lateral"), largeur: innerWidth,
    };
  };
  const suivi: { ms: number; logo: number; entete: number }[] = [];
  const image = () => {
    const m = document.body ? mesurer() : null;
    if (m?.logo && m.entete && !m.tiroir) { const d = suivi.at(-1); if (!d || d.logo !== m.logo.bas || d.entete !== m.entete.bas) suivi.push({ ms: Math.round(performance.now()), logo: m.logo.bas, entete: m.entete.bas }); }
    requestAnimationFrame(image);
  };
  requestAnimationFrame(image);
  (window as unknown as Record<string, unknown>).__entete = { mesurer, suivi };
}
type Page_ = { __entete: { mesurer: () => Mesure; suivi: { ms: number; logo: number; entete: number }[] } };

/** Règle : 0 px d'écart. Avec une publicité, l'en-tête est plus haut et le logo le suit ; le titre du tiroir reste compact. */
function juger(m: Mesure): string[] {
  const fautes: string[] = [], loin = (a: number, b: number) => Math.abs(a - b) > 0.01;
  if (!m.logo || !m.entete) return [`bloc absent (logo ${Boolean(m.logo)}, en-tête ${Boolean(m.entete)})`];
  if (loin(m.logo.hauteur, m.entete.hauteur)) fautes.push(`logo ${m.logo.hauteur} px, en-tête ${m.entete.hauteur} px`);
  if (loin(m.logo.bas, m.entete.bas)) fautes.push(`ligne du logo à ${m.logo.bas}, ligne de l'en-tête à ${m.entete.bas}`);
  if (loin(m.logo.droite, m.entete.gauche)) fautes.push(`trou de ${m.entete.gauche - m.logo.droite} px entre les deux lignes`);
  if (!m.tiroir && loin(m.entete.droite, m.bord)) fautes.push(`ligne de l'en-tête arrêtée à ${m.entete.droite} sur ${m.bord}`);
  if (m.logo.trait !== m.entete.trait) fautes.push(`traits différents : ${m.logo.trait} et ${m.entete.trait}`);
  if (m.tiroir && !m.pub && !m.lateral) {
    if (loin(m.tiroir.bas, m.logo.bas)) fautes.push(`tiroir « ${m.tiroir.titre} » : ligne à ${m.tiroir.bas}, logo à ${m.logo.bas}`);
    // Le bord gauche du tiroir (1 px) prolonge la fine ligne de la colonne.
    if (m.tiroir.gauche - (m.tiroir.pleinEcran ? 0 : m.logo.droite) > 1.01) fautes.push(`tiroir « ${m.tiroir.titre} » : ligne commencée à ${m.tiroir.gauche} au lieu de ${m.logo.droite}`);
    if (loin(m.tiroir.droite, m.bord)) fautes.push(`tiroir « ${m.tiroir.titre} » : ligne arrêtée à ${m.tiroir.droite} sur ${m.bord}`);
    if (m.tiroir.trait !== m.logo.trait) fautes.push(`tiroir « ${m.tiroir.titre} » : trait ${m.tiroir.trait} au lieu de ${m.logo.trait}`);
  }
  return fautes;
}
const relever = async (page: Page, etape: string): Promise<Releve> => {
  // Un onglet encore en chargement montre l'écran d'attente d'Acadéa, sans en-tête ni colonne.
  await page.locator("[data-nav-brand]").first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  const m = await page.evaluate(() => (window as unknown as Page_).__entete.mesurer()); return { etape, ...m, ecarts: juger(m) }; };
const photo = (page: Page, nom: string) => page.screenshot({ path: `${OUT}/${nom}.png`, animations: "disabled" });
const cases = (page: Page) => page.locator(".mobile-bottom-navigation__item:not([data-install-pwa])");
const tiroir = (page: Page) => page.locator("[data-drawer-panel]");

async function ouvrir(page: Page) {
  for (let essai = 0; essai < 3; essai++) {
    await page.goto(`${origin}/`);
    if (await cases(page).first().waitFor({ timeout: 60_000 }).then(() => true, () => false)) return;
  }
  throw new Error("La colonne des onglets n'est pas apparue.");
}
/** Ouvre un tiroir depuis l'onglet ouvert : essaie les boutons un par un, sans déconnexion ni action qui enregistre. */
async function ouvrirTiroir(page: Page) {
  const boutons = page.locator("main button:visible"), non = /déconn|installer|activer|supprimer|enregistrer|autoriser|télécharger|pdf|excel|réessayer|envoyer|plus tard/i;
  for (let i = 0; i < Math.min(await boutons.count(), 25); i++) {
    const bouton = boutons.nth(i), texte = `${await bouton.innerText().catch(() => "")} ${await bouton.getAttribute("aria-label").catch(() => "")}`;
    if (non.test(texte) || !(await bouton.isEnabled().catch(() => false))) continue;
    await bouton.click({ timeout: 2_000 }).catch(() => undefined);
    if (await tiroir(page).first().waitFor({ timeout: 1_200 }).then(() => true, () => false)) { await page.waitForTimeout(500); return true; }
  }
  return false;
}
async function fermer(page: Page) {
  for (let i = 0; i < 4 && await tiroir(page).count(); i++) { await page.locator("[data-drawer-head] button").last().click({ timeout: 3_000 }).catch(() => undefined); await page.waitForTimeout(300); }
}

async function parcourir(browser: Browser, f: Fixture, key: string) {
  const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
  await page.addInitScript(outils);
  const releves: Releve[] = [], ouverture: Record<string, { ms: number; logo: number; entete: number }[]> = {};
  for (const [largeur, hauteur] of TAILLES) {
    await page.setViewportSize({ width: largeur, height: hauteur });
    await ouvrir(page);
    await page.locator("header.sticky, header.fixed").first().waitFor({ timeout: 60_000 });
    releves.push(await relever(page, `${largeur} · premier affichage`));
    await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined); await page.waitForTimeout(800);
    releves.push(await relever(page, `${largeur} · écran chargé`));
    ouverture[largeur] = await page.evaluate(() => (window as unknown as Page_).__entete.suivi.slice());
    await photo(page, `${key}-${largeur}-ecran`);
    const cloche = page.locator('header button[aria-label="Messagerie"]').first();
    if (await cloche.isEnabled({ timeout: 2_000 }).catch(() => false)) {
      await cloche.click();
      if (await tiroir(page).first().waitFor({ timeout: 8_000 }).then(() => true, () => false)) { await page.waitForTimeout(500); releves.push(await relever(page, `${largeur} · tiroir de la cloche`)); await photo(page, `${key}-${largeur}-tiroir-cloche`); await fermer(page); }
    }
    let trouve = false;
    for (let i = await cases(page).count() - 1; i >= 0; i--) {
      const nom = (await cases(page).nth(i).innerText()).trim();
      await cases(page).nth(i).click(); await page.waitForTimeout(500);
      releves.push(await relever(page, `${largeur} · onglet ${nom}`));
      if (!trouve && await ouvrirTiroir(page)) { trouve = true; releves.push(await relever(page, `${largeur} · tiroir de l'onglet ${nom}`)); await photo(page, `${key}-${largeur}-tiroir`); await fermer(page); }
    }
  }
  // Mode sombre, puis ce qui ne doit pas changer : téléphone, tablette debout et téléphone couché (valeurs notées, comparées avant et après).
  await page.setViewportSize({ width: 1440, height: 900 }); await ouvrir(page); await page.waitForTimeout(1_500);
  await page.evaluate(() => { document.documentElement.classList.add("dark"); document.documentElement.classList.remove("light"); }); await page.waitForTimeout(300);
  releves.push(await relever(page, "1440 · sombre")); await photo(page, `${key}-1440-sombre`);
  if (await ouvrirTiroir(page)) { releves.push(await relever(page, "1440 · tiroir sombre")); await photo(page, `${key}-1440-tiroir-sombre`); await fermer(page); }
  const inchanges: Record<string, Mesure> = {};
  for (const [nom, w, h] of [["telephone", 390, 844], ["tablette", 768, 1024], ["couche", 844, 390]] as const) {
    await page.setViewportSize({ width: w, height: h }); await ouvrir(page); await page.waitForTimeout(1_200);
    inchanges[nom] = await page.evaluate(() => (window as unknown as Page_).__entete.mesurer());
    if (await ouvrirTiroir(page)) { inchanges[`${nom} tiroir`] = await page.evaluate(() => (window as unknown as Page_).__entete.mesurer()); await fermer(page); }
  }
  await context.close().catch(() => undefined);
  const fautes = [...releves.flatMap((r) => r.ecarts.map((e) => `${r.etape} : ${e}`)),
    ...Object.entries(ouverture).flatMap(([w, suivi]) => suivi.filter((s) => Math.abs(s.logo - s.entete) > 0.01).map((s) => `${w} · ouverture à ${s.ms} ms : logo ${s.logo}, en-tête ${s.entete}`))];
  if (!releves.some((r) => r.tiroir)) fautes.push("aucun tiroir mesuré");
  await writeFile(`${OUT}/entete-${key}.json`, JSON.stringify({ role: key, fautes, ouverture, inchanges, releves }, null, 1));
  return fautes;
}

const results = new Map<string, Promise<string[]>>();
let ecole: Promise<Fixture>;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(400_000);
  await mkdir(OUT, { recursive: true });
  const page = await browser.newPage();
  await page.goto(`${origin}/login`, { timeout: 280_000 }); await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await page.close();
  ecole = (async () => { const f = fixture(); await seed(f); return f; })();
  const queue = [...chosen], settled = new Map<string, (value: string[]) => void>();
  for (const key of chosen) results.set(key, new Promise((resolve) => settled.set(key, resolve)));
  const worker = async () => { for (let key = queue.shift(); key; key = queue.shift()) settled.get(key)!(await ecole.then((f) => parcourir(browser, f, key)).catch((error) => [`parcours arrêté : ${String(error).slice(0, 600)}`])); };
  for (let i = 0; i < 4; i++) void worker();
});

for (const key of chosen) test(`une seule ligne : ${key}`, async () => {
  test.setTimeout(1_800_000);
  const fautes = await results.get(key)!; // Pas d'arrêt ici : un échec relancerait tous les comptes ; le bilan juge.
  console.log(`${key} : ${fautes.length} écart(s)\n  ${fautes.slice(0, 12).join("\n  ")}`);
});

/** Un échec avant le bilan relancerait tous les comptes : chaque cas particulier est noté, et le bilan juge tout. */
const particuliers: string[] = [];
async function noter(nom: string, run: () => Promise<string[]>) {
  test.setTimeout(400_000); await Promise.all(results.values());
  particuliers.push(...await run().catch((error) => [`${nom} : ${String(error).slice(0, 600)}`]));
}

/** Les autres mesures ont la bande « ENVIRONNEMENT DE TEST » ; ici elle est éteinte dans les fichiers servis, comme sur le vrai site. */
test("sans la bande du site d'essai", ({ browser }) => noter("sans bande", async () => {
  const f = await ecole, tout: string[] = [];
  for (const key of ["administrateur", "super-admin", "coordination", "secretaire", "parent"]) {
    const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
    await page.addInitScript(outils);
    await page.route(/\/src\/(App|components\/layout\/EnvironmentBanner)\.tsx/, async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()).replace(/const showStagingBanner = [^;]+;/, "const showStagingBanner = false;") }); });
    await ouvrir(page); await page.waitForTimeout(2_000);
    const r = await relever(page, `${key} · sans bande`); await photo(page, `sans-bande-${key}-1440`); tout.push(...r.ecarts.map((e) => `${r.etape} : ${e}`));
    if (r.bande || r.logo?.haut !== 0) tout.push(`${key} : la bande est encore là (${r.bande}), logo à ${r.logo?.haut}`);
    if (await ouvrirTiroir(page)) { const t = await relever(page, `${key} · sans bande, tiroir`); await photo(page, `sans-bande-${key}-1440-tiroir`); tout.push(...t.ecarts.map((e) => `${t.etape} : ${e}`)); }
    await context.close();
  }
  await writeFile(`${OUT}/sans-bande.json`, JSON.stringify(tout, null, 1)); return tout;
}));

test("avec une publicité dans l'en-tête : plus haut, et le logo suit", ({ browser }) => noter("publicité", async () => {
  const f = await ecole, tout: string[] = [], id = `${f.tag}-pub`;
  const image = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="150"><rect width="1200" height="150" fill="#93c5fd"/></svg>').toString("base64")}`;
  await f.db.doc(`adCreatives/${id}_desktop`).set({ campaignId: id, format: "desktop", imageUrl: image, version: "1", updatedAt: "2026-12-29" });
  await f.db.doc("platformSettings/adsActive").set({ rotationSeconds: 60, updatedAt: "2026-12-29", campaigns: [{ id, brand: "Marque fictive", linkUrl: "https://exemple.invalid/", startDate: "2020-01-01", endDate: "2099-12-31", targetMode: "all", schoolIds: [], coordinationId: "", roles: ["school_admin", "coordination", "parent", "teacher"], weight: 1, desktopVersion: "1", phoneVersion: "" }] });
  try {
    for (const key of ["administrateur", "coordination"]) {
      const { page, context } = await f.session(browser, key, {}, undefined, (target) => serveApi(target));
      await page.addInitScript(outils); await ouvrir(page);
      await page.locator('[data-testid="header-ad-banner"] img').first().waitFor({ timeout: 20_000 }).catch(() => undefined); await page.waitForTimeout(1_500);
      const r = await relever(page, `${key} · publicité`); await photo(page, `publicite-${key}-1440`);
      if (!r.pub) tout.push(`${key} : publicité absente`);
      tout.push(...r.ecarts.map((e) => `${r.etape} : ${e} (${JSON.stringify([r.logo, r.entete])})`));
      await context.close();
    }
  } finally { await f.db.doc("platformSettings/adsActive").delete(); await f.db.doc(`adCreatives/${id}_desktop`).delete(); }
  await writeFile(`${OUT}/publicite.json`, JSON.stringify(tout, null, 1)); return tout;
}));

test("bilan : 0 px d'écart pour chaque compte", async () => {
  test.setTimeout(1_800_000);
  const fautes = [...particuliers];
  for (const key of chosen) fautes.push(...(await results.get(key)!).map((e) => `${key} : ${e}`));
  await writeFile(`${OUT}/bilan.json`, JSON.stringify(fautes, null, 1));
  expect(fautes).toEqual([]);
});

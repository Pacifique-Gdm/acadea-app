import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { mesurerTableaux, reponseEnRetard } from "./support/mesureTableaux";

// 25/12/2026 (Pacifique) : « le tableau fait des petits retours en arrière : la barre grise du bas saute au lieu de suivre
// le doigt ». Vrai geste tactile élancé sur chaque sorte de tableau, à 320, 390 et 1440 : à chaque image, la position ne
// revient jamais en arrière, la barre suit et les colonnes gardent leur largeur. Page d'essai locale, données fictives.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");

const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/defilement-tableaux";
/** « avant » : mesure l'ancien code et garde la vidéo, sans refuser. */
const AVANT = process.env.ACADEA_DEFILEMENT_AVANT === "oui";
const TAILLES = [[320, 720], [390, 844], [1440, 900]] as const;
const SCENES = ["horaire", "simple", "accueil", "seul", "groupe"] as const;
const SERVICE = `const jours = ["monday","tuesday","wednesday","thursday","friday","saturday"];
const classes = ["1ère Commerciale et Gestion","2ème Humanité Pédagogie générale","7ème CTEB","3ème Mécanique"];
const rows = Array.from({ length: 30 }, (_, i) => ({ dayOfWeek: jours[Math.floor(i / 5)], periodLabel: "Période " + (i % 5 + 1) + " · 08 h 00 – 08 h 50", startTime: null, classLabel: classes[i % 4], subjectLabel: ["Mathématiques financières","Français","Correspondance commerciale"][i % 3], teacherDisplayName: ["Kabeya Ilunga Béatrice","Mwamba Ngalula Jean"][i % 2] }));
export const canReadPublishedTimetable = () => true;
export function subscribeToActivePublishedTimetable(input) { input.onData({ version: 3, rows }); return () => undefined; }`;

type Releve = { images: { tables: number[]; barre: number | null; largeurs: string; pose: boolean }[]; reculs: number[]; doigt: number };
/**
 * Note, à chaque image dessinée, la position des tableaux et de la barre et la largeur des colonnes. Un « recul » est une
 * position que l'application remplace elle-même : lue à l'arrivée du défilement (avant tout traitement), puis relue juste après.
 */
async function commencer(page: Page) {
  await page.evaluate(() => {
    const boites = [...document.querySelectorAll<HTMLElement>("table")].map((table) => table.parentElement!), guide = boites[0];
    const etat = { stop: false, images: [] as unknown[], reculs: [] as number[], doigt: 0, pose: false };
    (window as unknown as { __releve: typeof etat }).__releve = etat;
    let depart = 0, recue: number | null = null;
    window.addEventListener("touchstart", (event) => { depart = event.touches[0].clientX; etat.pose = true; }, { capture: true, passive: true });
    window.addEventListener("touchmove", (event) => { etat.doigt = depart - event.touches[0].clientX; }, { capture: true, passive: true });
    window.addEventListener("touchend", () => { etat.pose = false; }, { capture: true, passive: true });
    window.addEventListener("scroll", () => { recue ??= guide.scrollLeft; }, { capture: true, passive: true });
    const lire = () => {
      if (recue !== null && Math.abs(guide.scrollLeft - recue) > 0.75) etat.reculs.push(Math.round((guide.scrollLeft - recue) * 10) / 10);
      recue = null;
      const pied = document.querySelector<HTMLElement>('[aria-label="Faire défiler le tableau horizontalement"]');
      const rail = document.querySelector<HTMLElement>('[role="scrollbar"][aria-orientation="horizontal"]'), pouce = rail?.firstElementChild;
      const course = rail && pouce ? rail.getBoundingClientRect().width - pouce.getBoundingClientRect().width : 0;
      etat.images.push({ pose: etat.pose, tables: boites.map((boite) => boite.scrollLeft),
        barre: pied ? pied.scrollLeft / Math.max(pied.scrollWidth - pied.clientWidth, 1) : rail && pouce ? (pouce.getBoundingClientRect().left - rail.getBoundingClientRect().left) / Math.max(course, 1) : null,
        largeurs: [...document.querySelectorAll("table")].map((table) => [...table.querySelectorAll("tr:first-child > *")].map((cell) => cell.getBoundingClientRect().width.toFixed(2)).join("/")).join("|") });
      if (!etat.stop) requestAnimationFrame(lire);
    };
    requestAnimationFrame(lire);
  });
}
const finir = (page: Page) => page.evaluate(() => { const etat = (window as unknown as { __releve: Releve & { stop: boolean } }).__releve; etat.stop = true; return etat as Releve; });

/**
 * Vrai geste tactile : le doigt se pose, avance par petits pas de plus en plus rapides, puis se lève. Le processeur est
 * ralenti 4 fois (téléphone modeste) : c'est là que la barre et le tableau se disputaient la position.
 */
async function glisser(page: Page, x: number, y: number, distance: number, pas = 30, pendant?: () => Promise<unknown>, tenir = 0) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const point = (part: number) => [{ x: x + distance * part, y }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
  const envois: Promise<unknown>[] = [];
  for (let i = 1; i <= pas; i += 1) {
    if (i === Math.round(pas / 2)) await pendant?.();
     envois.push(cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point((i / pas) ** 1.5) })); await new Promise((suite) => setTimeout(suite, 14));
  }
  await Promise.all(envois);
  // Doigt immobile un instant avant de se lever : pas d'élan, le tableau doit être exactement sous le doigt.
  if (tenir) await page.waitForTimeout(tenir);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(700);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await cdp.detach();
}
const enArriere = (releve: Releve, sens: 1 | -1) => releve.images.slice(1).map((image, index) => sens * (image.tables[0] - releve.images[index].tables[0])).filter((ecart) => ecart < -0.5);

for (const [width, height] of TAILLES) for (const scene of SCENES) test(`${scene} à ${width} : le tableau suit le doigt`, async ({ browser }) => {
  test.setTimeout(120_000);
  await mkdir(OUT, { recursive: true });
  const nom = `${AVANT ? "avant" : "apres"}-${scene}-${width}`;
  const bilan: Record<string, unknown> = {};
  for (const theme of ["clair", "sombre"] as const) {
    const filmer = theme === "clair" && width === 390;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: width < 1000, deviceScaleFactor: width < 1000 ? 2 : 1, colorScheme: theme === "sombre" ? "dark" : "light",
      ...(filmer ? { recordVideo: { dir: OUT, size: { width, height } } } : {}) });
    const page = await context.newPage();
    await page.route("**/publishedTimetableService.ts*", (route) => route.fulfill({ contentType: "application/javascript", body: SERVICE }));
    await page.goto(`/e2e/fixtures/defilement-tableaux.html?scene=${scene}&theme=${theme}`);
    if (scene === "horaire") await page.getByRole("button", { name: /Horaire publié/ }).click();
    const table = page.locator("table").first();
    await expect(table).toBeVisible();
    await page.waitForTimeout(700);
    const boite = (await table.locator("..").boundingBox())!, y = Math.min(boite.y + 200, height - 120), droite = boite.x + boite.width - 30, gauche = boite.x + 30;
    const max = await table.evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth);
    await page.screenshot({ path: join(OUT, `${nom}-${theme}-debut.png`) });
    expect(max, "le tableau dépasse bien de l'écran").toBeGreaterThan(100);
    const course = Math.min(max * 0.6, boite.width - 80);
    await commencer(page); await glisser(page, droite, y, -course, 30, undefined, 400);
    const aller = await finir(page);
    await page.screenshot({ path: join(OUT, `${nom}-${theme}-milieu.png`) });
    await commencer(page); await glisser(page, gauche, y, course / 2, 14);
    const retour = await finir(page);
    // Jusqu'au bout : la dernière colonne se lit en entier et y reste.
    await commencer(page);
    for (let i = 0; i < Math.ceil(max / course) + 2; i += 1) await glisser(page, droite, y, -course, 12);
    const bout = await finir(page);
    await page.screenshot({ path: join(OUT, `${nom}-${theme}-bout.png`) });
    // Des données arrivent pendant que le doigt glisse : les colonnes attendent la fin du geste pour changer.
    const largeurs = (releve: Releve) => new Set(releve.images.map((image) => image.largeurs)).size;
    let nouvelles: number | null = null;
    if (scene !== "horaire") {
      await commencer(page); await glisser(page, gauche, y, course / 2, 24, () => page.evaluate(() => { window.dispatchEvent(new Event("essai-ligne")); }));
      const releve = await finir(page);
      expect(new Set(releve.images.map((image) => image.largeurs)).size, "les nouvelles données changent bien une largeur").toBeGreaterThan(1);
      nouvelles = new Set(releve.images.filter((image) => image.pose).map((image) => image.largeurs)).size;
    }
    const position = (releve: Releve) => releve.images.at(-1)!.tables[0], fin = bout.images.at(-1)!;
    bilan[theme] = { max, doigt: aller.doigt, avance: position(aller), reculsAller: aller.reculs, reculsRetour: retour.reculs, reculsBout: bout.reculs, enArriere: [...enArriere(aller, 1), ...enArriere(retour, -1), ...enArriere(bout, 1)], largeurs: [aller, retour, bout].map(largeurs), bout: position(bout), barre: fin.barre, largeursDoigtPoseAvecNouvellesDonnees: nouvelles };
    if (!AVANT) {
      // Les 15 premiers points du doigt servent au téléphone à reconnaître un glissement.
      expect(Math.abs(aller.doigt - position(aller)), "le tableau suit exactement le doigt").toBeLessThan(20);
      expect([...aller.reculs, ...retour.reculs, ...bout.reculs], "l'application ne déplace jamais le tableau pendant le geste").toEqual([]);
      expect([...enArriere(aller, 1), ...enArriere(retour, -1), ...enArriere(bout, 1)], "aucun retour en arrière").toEqual([]);
      expect([aller, retour, bout].map(largeurs), "largeurs des colonnes identiques du début à la fin").toEqual([1, 1, 1]);
      expect(Math.abs(position(bout) - max), "le bout du tableau est atteint").toBeLessThan(1.5);
      expect(fin.barre!, "la barre est au bout aussi").toBeGreaterThan(0.98);
      expect(nouvelles ?? 1, "aucun changement de largeur tant que le doigt est posé").toBe(1);
      for (const autre of fin.tables) expect(Math.abs(autre - fin.tables[0]), "tableaux du même groupe alignés").toBeLessThan(1.5);
    }
    const video = page.video();
    await context.close();
    if (video) await rename(await video.path(), join(OUT, `${nom}.webm`));
  }
  await writeFile(join(OUT, `${nom}.json`), JSON.stringify(bilan, null, 2));
});

// Comme sur iPhone, où la barre du pied répondait une image trop tard : avec l'ancien code, « Horaire publié » n'avançait plus.
for (const [width, height] of TAILLES) test(`réponse en retard comme sur iPhone, à ${width}`, async ({ browser }) => {
  test.setTimeout(120_000);
  await mkdir(OUT, { recursive: true });
  const bilan: Record<string, unknown> = {};
  for (const scene of SCENES) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await page.addInitScript(reponseEnRetard);
    await page.route("**/publishedTimetableService.ts*", (route) => route.fulfill({ contentType: "application/javascript", body: SERVICE }));
    await page.goto(`/e2e/fixtures/defilement-tableaux.html?scene=${scene}`);
    if (scene === "horaire") await page.getByRole("button", { name: /Horaire publié/ }).click();
    await expect(page.locator("table").first()).toBeVisible();
    await page.waitForTimeout(700);
    const mesures = await page.evaluate(mesurerTableaux);
    bilan[scene] = mesures;
    expect(mesures.length, scene).toBe(scene === "groupe" ? 3 : 1);
    if (!AVANT) for (const mesure of mesures) expect({ scene, reculs: mesure.reculs, bout: mesure.bout, largeurs: mesure.largeurs, barre: mesure.barre, fige: mesure.ecartNaturel >= 0 && mesure.ecartNaturel <= 1 })
      .toEqual({ scene, reculs: [], bout: 0, largeurs: 1, barre: "suit", fige: true });
    await context.close();
  }
  await writeFile(join(OUT, `${AVANT ? "avant" : "apres"}-iphone-${width}.json`), JSON.stringify(bilan, null, 1));
});

// Courte vidéo à montrer à Pacifique : le doigt avance régulièrement ; le compteur dit où est le doigt et où est le tableau.
test("vidéo : Horaire publié sur téléphone, comme sur iPhone", async ({ browser }) => {
  test.setTimeout(120_000);
  await mkdir(OUT, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, recordVideo: { dir: OUT, size: { width: 390, height: 844 } } });
  const page = await context.newPage();
  await page.addInitScript(reponseEnRetard);
  await page.route("**/publishedTimetableService.ts*", (route) => route.fulfill({ contentType: "application/javascript", body: SERVICE }));
  await page.goto("/e2e/fixtures/defilement-tableaux.html?scene=horaire");
  await page.getByRole("button", { name: /Horaire publié/ }).click();
  await expect(page.locator("table")).toBeVisible();
  await page.waitForTimeout(700);
  const reculs = await page.evaluate(async (titre) => {
    const boite = document.querySelector<HTMLElement>("table")!.parentElement!, max = boite.scrollWidth - boite.clientWidth;
    (window as unknown as { __mene?: Element }).__mene = boite;
    const note = document.createElement("div");
    note.style.cssText = "position:fixed;left:8px;right:8px;top:8px;z-index:99999;padding:10px;border-radius:8px;background:#14213d;color:#fff;font:700 16px sans-serif;text-align:center";
    document.body.append(note);
    let doigt = 0, retours = 0;
    for (const sens of [1, -1]) for (let fait = 0; fait < max; fait += 5) {
      doigt = Math.min(Math.max(doigt + 5 * sens, 0), max); const avant = boite.scrollLeft + 5 * sens; boite.scrollLeft = avant;
      await new Promise((suite) => requestAnimationFrame(suite));
      if (Math.abs(boite.scrollLeft - Math.min(Math.max(avant, 0), max)) > 1) retours += 1;
      note.textContent = `${titre} · doigt ${Math.round(doigt)} · tableau ${Math.round(boite.scrollLeft)} · retours en arrière ${retours}`;
    }
    await new Promise((suite) => setTimeout(suite, 1200));
    return retours;
  }, AVANT ? "AVANT" : "APRÈS");
  const video = page.video()!;
  await context.close();
  await rename(await video.path(), join(OUT, `video-${AVANT ? "avant" : "apres"}-horaire-iphone.webm`));
  if (!AVANT) expect(reculs).toBe(0); else console.log(`AVANT : ${reculs} retours en arrière`);
});

// La barre dessinée fait bouger le tableau quand on la tire, et seulement là ; elle reste entièrement visible.
for (const scene of SCENES) test(`${scene} : tirer la barre fait glisser le tableau`, async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.route("**/publishedTimetableService.ts*", (route) => route.fulfill({ contentType: "application/javascript", body: SERVICE }));
  await page.goto(`/e2e/fixtures/defilement-tableaux.html?scene=${scene}`);
  if (scene === "horaire") await page.getByRole("button", { name: /Horaire publié/ }).click();
  await expect(page.locator("table").first()).toBeVisible();
  await page.waitForTimeout(700);
  const poignee = page.locator(scene === "seul" || scene === "groupe" ? "[data-sticky-scrollbar] [role=scrollbar] > div" : ".relief-barre > div").first();
  const boite = (await poignee.boundingBox())!, position = () => page.locator("table").first().evaluate((el) => el.parentElement!.scrollLeft);
  expect(boite.y + boite.height, "barre visible en bas de l'écran").toBeLessThanOrEqual(844);
  expect(boite.height).toBeGreaterThan(7);
  const x = boite.x + 10, y = boite.y + boite.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  expect(await position(), "poser le doigt sur la poignée ne fait pas sauter le tableau").toBe(0);
  await page.mouse.move(x + 60, y, { steps: 12 });
  const apres = (await poignee.boundingBox())!, atteint = await position();
  await page.mouse.up();
  expect(Math.abs(apres.x - boite.x - 60), "la poignée reste sous le doigt").toBeLessThan(2);
  expect(atteint).toBeGreaterThan(100);
  await page.waitForTimeout(400);
  expect(await position(), "le tableau reste où on l'a mis").toBe(atteint);
  await context.close();
});

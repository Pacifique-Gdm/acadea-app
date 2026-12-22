import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// 22/12/2026 — bouton « Ajouter » de l'écran Élèves (demande de Pacifique) : captures FINALES, émulateur local seulement,
// données fictives. « Ajouter » fermé et ouvert aux 7 tailles, en clair et en sombre, pour l'Administrateur ; vérification
// au clavier (flèches, Échap) et par clic à côté ; le Secrétaire le reçoit aussi ; la caissière JAMAIS (son écran
// « Contrôle » et son « Inscrire un élève » sont capturés : ACADEA_CAPTURES_ETAPE=avant sur main, =apres sur ce lot).
// Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/bouton-ajouter";
const STEP = process.env.ACADEA_CAPTURES_ETAPE === "avant" ? "avant" : "apres";
const ONLY_CASHIER = process.env.ACADEA_CAPTURES_CAISSIERE_SEULEMENT === "YES";
const now = "2026-12-22T07:00:00.000Z";
type Size = readonly [number, number];
const SIZES: Size[] = [[320, 720], [430, 932], [768, 1024], [640, 360], [915, 412], [1024, 768], [1440, 900]];
const mesures: Record<string, unknown> = {};

async function setOrientation(page: Page, [width, height]: Size) {
  await page.evaluate((portrait) => {
    Object.defineProperty(screen, "orientation", { configurable: true, get: () => ({ type: portrait ? "portrait-primary" : "landscape-primary", angle: portrait ? 0 : 90, addEventListener() {}, removeEventListener() {} }) });
    window.dispatchEvent(new Event("resize"));
  }, height > width);
  await page.waitForTimeout(300);
}

async function setDark(page: Page, dark: boolean) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value);
    document.documentElement.classList.toggle("light", !value);
    document.documentElement.style.colorScheme = value ? "dark" : "light";
  }, dark);
}

const loadingSelector = '[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse';

/** Mesures de la barre Élèves : bouton « Ajouter », sa liste, « PDF », débordements. */
function measure(page: Page) {
  return page.evaluate(() => {
    const inner = (element: Element) => {
      const range = document.createRange();
      const rects: DOMRect[] = [];
      const walk = (node: Node) => {
        for (const child of node.childNodes) {
          if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) { range.selectNodeContents(child); rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 1)); }
          else if (child instanceof Element && getComputedStyle(child).display !== "none") {
            if (child.tagName.toLowerCase() === "svg") rects.push(child.getBoundingClientRect()); else walk(child);
          }
        }
      };
      walk(element);
      return rects;
    };
    const box = (element: Element | null) => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      const rects = inner(element);
      const left = Math.min(...rects.map((rect) => rect.left)), right = Math.max(...rects.map((rect) => rect.right));
      const lines = new Set(rects.filter((rect) => rect.height > 6 && rect.width > 8).map((rect) => Math.round(rect.top + rect.height / 2))).size;
      return { texte: (element.textContent ?? "").replace(/\s+/g, " ").trim(), gauche: Math.round(r.left), droite: Math.round(r.right), haut: Math.round(r.top), bas: Math.round(r.bottom),
        largeur: Math.round(r.width), margeGauche: Math.round(left - r.left), margeDroite: Math.round(r.right - right),
        coupe: (element as HTMLElement).scrollWidth > (element as HTMLElement).clientWidth + 1 || left < r.left - 0.5 || right > r.right + 0.5, lignes: lines };
    };
    const trigger = document.querySelector("[data-ajouter] > button");
    const menu = document.querySelector("[data-ajouter-liste]") as HTMLElement | null;
    const open = !!menu && !menu.hidden;
    const items = open ? [...menu!.querySelectorAll("button")].map(box) : [];
    const pdf = document.querySelector('[data-page-line="eleves"] .pdf-export-button');
    const menuBox = open ? menu!.getBoundingClientRect() : null;
    const style = (element: Element | null) => element ? { couleur: getComputedStyle(element).color, fond: getComputedStyle(element).backgroundColor } : null;
    return {
      ajouter: box(trigger), pdf: box(pdf), ouverte: open, lignesDeLaListe: items,
      liste: menuBox ? { gauche: Math.round(menuBox.left), droite: Math.round(menuBox.right), haut: Math.round(menuBox.top), bas: Math.round(menuBox.bottom) } : null,
      couleursListe: open ? { liste: style(menu), ligne: style(menu!.querySelector("button")) } : null,
      couleursAjouter: style(trigger),
      largeurEcran: window.innerWidth, hauteurEcran: window.innerHeight,
      debordementPage: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

type Mesure = Awaited<ReturnType<typeof measure>>;

function check(m: Mesure, where: string, width: number) {
  expect.soft(m.ajouter, `${where} : bouton « Ajouter » trouvé`).not.toBeNull();
  if (!m.ajouter) return;
  expect.soft(m.ajouter.texte, where).toBe("Ajouter");
  expect.soft(m.ajouter.coupe, `${where} : « Ajouter » coupé`).toBe(false);
  expect.soft(m.ajouter.lignes, `${where} : « Ajouter » sur une ligne`).toBe(1);
  expect.soft(Math.min(m.ajouter.margeGauche, m.ajouter.margeDroite), `${where} : vide autour du contenu de « Ajouter »`).toBeGreaterThanOrEqual(8);
  expect.soft(m.ajouter.gauche, `${where} : « Ajouter » collé au bord gauche`).toBeGreaterThanOrEqual(8);
  expect.soft(m.ajouter.droite, `${where} : « Ajouter » collé au bord droit`).toBeLessThanOrEqual(m.largeurEcran - 8);
  expect.soft(m.pdf?.coupe, `${where} : « PDF » coupé`).toBe(false);
  expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
  // Téléphone vertical : « Ajouter » et « PDF » sur la même rangée, moitié-moitié.
  if (width < 640 && m.pdf) {
    expect.soft(m.pdf.haut, `${where} : « PDF » sur la rangée de « Ajouter »`).toBe(m.ajouter.haut);
    expect.soft(Math.abs(m.pdf.largeur - m.ajouter.largeur), `${where} : moitié-moitié`).toBeLessThanOrEqual(1);
  }
  if (m.ouverte) {
    expect.soft(m.lignesDeLaListe.map((item) => item?.texte), where).toEqual(["Inscrire un élève", "Importer les élèves"]);
    for (const item of m.lignesDeLaListe) {
      expect.soft(item?.coupe, `${where} : « ${item?.texte} » coupé`).toBe(false);
      expect.soft(item?.lignes, `${where} : « ${item?.texte} » sur une ligne`).toBe(1);
    }
    expect.soft(m.liste!.gauche, `${where} : liste hors écran à gauche`).toBeGreaterThanOrEqual(0);
    expect.soft(m.liste!.droite, `${where} : liste hors écran à droite`).toBeLessThanOrEqual(m.largeurEcran);
    expect.soft(m.liste!.bas, `${where} : liste hors écran en bas`).toBeLessThanOrEqual(m.hauteurEcran);
    expect.soft(m.couleursListe!.ligne!.couleur, `${where} : texte de la liste lisible`).not.toBe(m.couleursListe!.liste!.fond);
  }
}

async function shoot(page: Page, name: string, sizes: Size[], prepare: () => Promise<void>, darkToo = true) {
  const loading = page.locator(loadingSelector);
  for (const dark of darkToo ? [false, true] : [false]) {
    await setDark(page, dark);
    for (const size of sizes) {
      const [width, height] = size;
      const where = `${name}-${dark ? "sombre" : "clair"}-${width}x${height}`;
      await page.setViewportSize({ width, height });
      await setOrientation(page, size);
      await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
      await page.evaluate(() => { document.querySelector("main")?.scrollTo(0, 0); window.scrollTo(0, 0); });
      await page.waitForTimeout(700);
      await prepare();
      await page.waitForTimeout(1300);
      await page.screenshot({ path: `${OUT}/${where}.png` });
      if (name.startsWith("eleves")) { const m = await measure(page); mesures[where] = m; check(m, where, width); }
    }
  }
  await setDark(page, false);
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("bouton « Ajouter » de l'écran Élèves (captures)", async ({ browser }) => {
  test.setTimeout(2_700_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary", "cashier"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "Complexe Scolaire Les Bâtisseurs de Kinshasa", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"], schoolOptions: ["Scientifique", "Commerciale"] });
    await f.db.doc(`users/${uid("school_admin")}`).update({ name: "Administrateur Fictif", displayName: "Administrateur Fictif" });
    await f.db.doc(`users/${uid("secretary")}`).update({ name: "Secrétaire Fictif", displayName: "Secrétaire Fictif" });
    await f.db.doc(`users/${uid("cashier")}`).update({ name: "Caissière Fictive", displayName: "Caissière Fictive" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    const names = [["Mukendi", "Kasongo", "Patrick", "M"], ["Ilunga", "Mwamba", "Grâce", "F"], ["Kabeya", "Tshibangu", "Daniel", "M"], ["Nsimba", "Lukusa", "Esther", "F"]];
    for (const [index, [nom, postnom, prenom, sexe]] of names.entries()) {
      const id = `s${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom, postnom, prenom, sexe, className: "1ère Primaire", classId: p1, section: "Primaire", status: "ACTIVE", birthDate: "2018-05-12", address: "", phone: "", createdAt: now });
    }

    if (!ONLY_CASHIER) {
      // A. Administrateur : « Ajouter » fermé puis ouvert, 7 tailles, clair et sombre.
      const admin = await f.session(browser, "school_admin", {});
      try {
        const page = admin.page;
        await page.waitForTimeout(3000);
        await page.getByRole("navigation").getByRole("button", { name: "Élèves", exact: true }).first().click({ timeout: 60_000 });
        const ajouter = page.getByRole("button", { name: "Ajouter", exact: true });
        await expect(ajouter).toBeVisible({ timeout: 60_000 });
        await expect(page.getByText("Mukendi Kasongo Patrick").first()).toBeVisible({ timeout: 60_000 });
        const menu = page.locator("[data-ajouter-liste]");
        const close = async () => { if (await menu.isVisible()) { await page.keyboard.press("Escape"); await expect(menu).toBeHidden(); } };
        await shoot(page, "eleves-ajouter-ferme", SIZES, close);
        await shoot(page, "eleves-ajouter-ouvert", SIZES, async () => {
          await close();
          await ajouter.click();
          await expect(menu).toBeVisible();
          // La souris sort de la liste : aucune ligne survolée sur la capture.
          await page.mouse.move(2, 2);
        });
        await close();

        // Clavier : flèche bas ouvre et va à la 1re ligne ; flèches ; Échap ferme et rend la main au bouton.
        await page.setViewportSize({ width: 1440, height: 900 });
        await ajouter.focus();
        await page.keyboard.press("ArrowDown");
        await expect(menu).toBeVisible();
        await expect(page.getByRole("menuitem", { name: "Inscrire un élève" })).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(page.getByRole("menuitem", { name: "Importer les élèves" })).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(page.getByRole("menuitem", { name: "Inscrire un élève" })).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
        await expect(ajouter).toBeFocused();
        await expect(ajouter).toHaveAttribute("aria-expanded", "false");
        // Clic à côté : la liste se ferme.
        await ajouter.click();
        await expect(menu).toBeVisible();
        await page.mouse.click(1300, 800);
        await expect(menu).toBeHidden();
        // Les deux lignes ouvrent le bon formulaire.
        await ajouter.click();
        await page.getByRole("menuitem", { name: "Inscrire un élève" }).click();
        await expect(page.getByRole("dialog", { name: "Inscrire un élève" })).toBeVisible();
        await page.getByRole("button", { name: "Fermer le formulaire élève" }).first().click();
        await ajouter.click();
        await page.getByRole("menuitem", { name: "Importer les élèves" }).click();
        await expect(page.getByRole("dialog", { name: "Importer des élèves depuis Excel" })).toBeVisible();
        mesures.clavier = "flèches, Échap, clic à côté et les deux lignes : vérifiés";
      } finally { await admin.context.close(); }

      // B. Secrétaire : reçoit « Ajouter » (droits donnés par App.tsx).
      const secretary = await f.session(browser, "secretary", {});
      try {
        const page = secretary.page;
        await page.waitForTimeout(3000);
        await page.getByRole("button", { name: "Élèves", exact: true }).last().click({ timeout: 60_000 }).catch(() => undefined);
        await expect(page.getByRole("button", { name: "Ajouter", exact: true })).toBeVisible({ timeout: 60_000 });
        await shoot(page, "secretaire-eleves-ajouter", [[320, 720], [1440, 900]], async () => undefined, false);
        mesures.secretaire = "« Ajouter » présent";
      } finally { await secretary.context.close(); }
    }

    // C. Caissière : écran « Contrôle » et son propre « Inscrire un élève » (fenêtre « Enregistrer »), sans « Ajouter ».
    const cashier = await f.session(browser, "cashier", {});
    try {
      const page = cashier.page;
      await page.waitForTimeout(3000);
      await page.getByRole("button", { name: "Contrôle", exact: true }).last().click({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      await shoot(page, `caissiere-${STEP}-controle`, [[320, 720], [1440, 900]], async () => undefined, false);
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      const form = page.getByRole("dialog", { name: "Enregistrer", exact: true });
      await expect(form).toBeVisible();
      await expect(form.getByRole("button", { name: "Inscrire un élève" })).toBeVisible();
      await shoot(page, `caissiere-${STEP}-enregistrer`, [[320, 720], [1440, 900]], async () => { await form.getByRole("button", { name: "Inscrire un élève" }).scrollIntoViewIfNeeded(); }, false);
      expect(await page.locator("[data-ajouter]").count(), "la caissière ne reçoit jamais « Ajouter »").toBe(0);
      mesures[`caissiere-${STEP}`] = { ajouter: await page.locator("[data-ajouter]").count(), inscrireUnEleve: await form.getByRole("button", { name: "Inscrire un élève" }).count() };
    } finally { await cashier.context.close(); }
  } finally {
    await writeFile(`${OUT}/mesures-${STEP}.json`, JSON.stringify(mesures, null, 2));
    await f.cleanup();
  }
});

import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// Petit lot d'affichage n° 4 (demande de Pacifique) : captures, émulateur local et données fictives seulement.
// A. Accueil sur ordinateur : le chiffre de « Parents actifs » (carte avec une petite phrase dessous) à la même hauteur
//    que les chiffres des autres cartes de sa ligne ;
// B. Élèves à 320 : la liste grisée des options affiche « Aucune option » en entier (plus « Aucune… »).
// Écrans : 320 et 1440, clair et sombre ; « avant » = premier envoi sans la correction.
// Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures-ecrans.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petit-lot-affichage-4";
const now = "2026-12-23T07:00:00.000Z";
type Size = readonly [number, number];
const SIZES: Size[] = [[320, 720], [1440, 900]];
const mesures: Record<string, unknown> = {};

type Mesure = {
  motsCoupes: string[];
  debordeZone: boolean;
  trouvee: boolean;
  debordementPage: number;
  recherche: { texte: string; largeurTexte: number; place: number } | null;
  options: { texte: string; largeurTexte: number; place: number; grisee: boolean } | null;
  chiffres: { carte: string; ligne: number; hauteur: number }[];
  ecartChiffres: number;
};

/** Mots coupés en deux lignes et texte qui dépasse de la zone ; texte d'aide de la recherche des Élèves. */
function measure(page: Page, zone: string) {
  return page.evaluate((selector) => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const rectsOf = (node: Text, start: number, end: number) => {
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, end);
      return [...range.getClientRects()].filter((rect) => rect.width > 0.5);
    };
    const lines = (rects: DOMRect[]) => new Set(rects.map((rect) => Math.round(rect.top + rect.height / 2))).size;
    const roots = [...document.querySelectorAll(selector)].filter(visible);
    const motsCoupes: string[] = [];
    let debordeZone = false;
    for (const root of roots) {
      const box = root.getBoundingClientRect();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        if (!node.textContent?.trim() || !node.parentElement || !visible(node.parentElement) || node.parentElement.closest(".sr-only, option, select")) continue;
        const text = node.textContent;
        const re = /[^ \n\t\u00a0]+/g;
        for (let match = re.exec(text); match; match = re.exec(text)) if (match[0].length > 1 && lines(rectsOf(node, match.index, match.index + match[0].length)) > 1) motsCoupes.push(match[0]);
        if (getComputedStyle(node.parentElement).textOverflow !== "ellipsis") for (const rect of rectsOf(node, 0, text.length)) if (rect.right > box.right + 1 || rect.left < box.left - 1) debordeZone = true;
      }
    }
    const input = document.querySelector<HTMLInputElement>('main [data-page-line="eleves"] label > input');
    const recherche = input && visible(input) ? (() => {
      const style = getComputedStyle(input);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const place = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return { texte: input.placeholder, largeurTexte: Math.round(canvas.measureText(input.placeholder).width * 10) / 10, place: Math.round(place * 10) / 10 };
    })() : null;
    // B. Liste des options : le texte choisi tient dans la liste (flèche comprise si elle est affichée).
    const select = document.querySelector<HTMLSelectElement>('main [data-page-line="eleves"] select[aria-label="Option"]');
    const options = select && visible(select) ? (() => {
      const style = getComputedStyle(select);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const texte = select.selectedOptions[0]?.textContent ?? "";
      const fleche = style.appearance === "none" ? 0 : 16;
      const place = select.clientWidth - parseFloat(style.paddingLeft) - Math.max(parseFloat(style.paddingRight), fleche);
      return { texte, largeurTexte: Math.round(canvas.measureText(texte).width * 10) / 10, place: Math.round(place * 10) / 10, grisee: select.disabled };
    })() : null;
    // A. Chiffres des cartes de l'Accueil : distance entre le haut de la carte et le haut du chiffre, par ligne de cartes.
    const chiffres = [...document.querySelectorAll('[data-testid="sphere-grid"] .sphere-content')].filter(visible).map((card) => {
      const value = card.querySelector(".sphere-value");
      const box = card.getBoundingClientRect();
      return { carte: card.querySelector(".sphere-label")?.textContent ?? "", ligne: Math.round(box.top), hauteur: value ? Math.round((value.getBoundingClientRect().top - box.top) * 10) / 10 : -1 };
    });
    let ecartChiffres = 0;
    for (const row of new Set(chiffres.map((item) => item.ligne))) {
      const heights = chiffres.filter((item) => item.ligne === row && item.hauteur >= 0).map((item) => item.hauteur);
      if (heights.length) ecartChiffres = Math.max(ecartChiffres, Math.max(...heights) - Math.min(...heights));
    }
    return { motsCoupes, debordeZone, trouvee: roots.length > 0, debordementPage: document.documentElement.scrollWidth - window.innerWidth, recherche, options, chiffres, ecartChiffres };
  }, zone) as Promise<Mesure>;
}

/** Le navigateur d'essai se croit toujours à l'horizontale : on lui donne la vraie orientation de la taille essayée. */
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

/** 320 et 1440 × clair et sombre ; chaque mesure est vérifiée (sans arrêter les autres captures). */
async function shoot(page: Page, name: string, zone: string, extra?: (m: Mesure, where: string, size: Size) => void) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse');
  for (const dark of [false, true]) {
    await setDark(page, dark);
    for (const size of SIZES) {
      const [width, height] = size;
      const where = `${name}-${dark ? "sombre" : "clair"}-${width}x${height}`;
      await page.setViewportSize({ width, height });
      await setOrientation(page, size);
      await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
      await page.waitForTimeout(700);
      await page.evaluate(() => { document.querySelector("main")?.scrollTo(0, 0); window.scrollTo(0, 0); });
      await page.waitForTimeout(1300);
      await page.screenshot({ path: `${OUT}/${where}.png` });
      const m = await measure(page, zone);
      mesures[where] = m;
      expect.soft(m.trouvee, `${where} ${zone} trouvée`).toBe(true);
      expect.soft(m.motsCoupes, `${where} : mot coupé`).toEqual([]);
      expect.soft(m.debordeZone, `${where} : texte qui dépasse`).toBe(false);
      expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
      extra?.(m, where, size);
    }
  }
  await setDark(page, false);
}

async function nav(page: Page, label: string) {
  await page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first().click({ timeout: 60_000 });
  await page.waitForTimeout(1500);
}


test("petit lot d'affichage n° 4 : écrans (captures)", async ({ browser }) => {
  test.setTimeout(1_500_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Écrans : émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "Complexe Scolaire Les Bâtisseurs de Kinshasa", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"] });
    await f.db.doc(`users/${uid("school_admin")}`).update({ name: "Administrateur Fictif", displayName: "Administrateur Fictif" });
    await f.db.doc(`users/${uid("secretary")}`).update({ name: "Compte secrétaire ESSAI", displayName: "Compte secrétaire ESSAI" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    for (let index = 0; index < 4; index += 1) {
      const id = `s${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom: `Mukendi${index}`, postnom: "Kasongo", prenom: "Patrick", sexe: index % 2 ? "F" : "M", className: "1ère Primaire", classId: p1, section: "Primaire", status: "ACTIVE", birthDate: "2017-04-05", address: "", phone: "", createdAt: now });
    }

    // A. Administrateur : cartes de l'Accueil.
    {
      const { page, context } = await f.session(browser, "school_admin", {});
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        const grid = page.getByTestId("sphere-grid").first();
        await expect(grid).toContainText("Administrateurs", { timeout: 90_000 });
        await expect(grid).toContainText("avec un élève actif", { timeout: 90_000 });
        await shoot(page, "A-accueil-cartes", '[data-testid="sphere-grid"] .sphere-label', (m, where, size) => {
          if (size[0] >= 640) expect.soft(m.ecartChiffres, `${where} : chiffres des cartes à des hauteurs différentes`).toBeLessThanOrEqual(1);
        });
      } finally { await context.close(); }
    }

    // B. Secrétaire : barre des Élèves.
    {
      const { page, context } = await f.session(browser, "secretary", {});
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(2000);
        await nav(page, "Élèves");
        await expect(page.locator('main [data-page-line="eleves"] label > input').first()).toBeVisible({ timeout: 60_000 });
        // À 1440, les listes de la barre se terminent par « … » (décision de Pacifique du 21/12/2026) : mesuré, non exigé.
        await shoot(page, "B-secretaire-eleves-options", 'main [data-page-line="eleves"]', (m, where, size) => {
          expect.soft(m.options, `${where} : liste des options trouvée`).not.toBeNull();
          if (m.options && size[0] < 640) expect.soft(m.options.largeurTexte, `${where} : « ${m.options.texte} » coupé`).toBeLessThanOrEqual(m.options.place);
        });
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures-ecrans.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});

import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// 23/12/2026 — « Inscrire un élève » seul sur l'écran Élèves, « Importer les élèves » dans le Menu (rubrique « Personnes »,
// juste après « Élèves à placer »), accord de Pacifique. Captures AVANT (main, ACADEA_CAPTURES_ETAPE=avant) et APRÈS (ce lot),
// émulateur local seulement, données fictives. Administrateur : 7 tailles, clair et sombre (écran Élèves et Menu) ;
// Secrétaire et caissière : 320 et 1440, clair et sombre. Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ;
// mesures-<étape>.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/inscrire-menu-import";
const STEP = process.env.ACADEA_CAPTURES_ETAPE === "avant" ? "avant" : "apres";
const AFTER = STEP === "apres";
const now = "2026-12-23T07:00:00.000Z";
type Size = readonly [number, number];
const SIZES: Size[] = [[320, 720], [430, 932], [768, 1024], [640, 360], [915, 412], [1024, 768], [1440, 900]];
const TWO: Size[] = [[320, 720], [1440, 900]];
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

/** Barre de l'écran Élèves : « Inscrire un élève », rangées, débordements. */
function measureBar(page: Page) {
  return page.evaluate(() => {
    const line = document.querySelector('[data-page-line="eleves"]') as HTMLElement | null;
    const button = line?.querySelector('button[aria-label="Inscrire un élève"]') as HTMLElement | null;
    const children = line ? [...line.children].map((child) => child.getBoundingClientRect()) : [];
    const rows = [...new Set(children.map((rect) => Math.round(rect.top)))];
    let inscrire = null as null | Record<string, unknown>;
    if (button && line) {
      const r = button.getBoundingClientRect();
      const range = document.createRange();
      const text = [...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (text) range.selectNodeContents(text);
      const rects = text ? [...range.getClientRects()].filter((rect) => rect.width > 2) : [];
      const lineRect = line.getBoundingClientRect();
      const top = Math.round(r.top);
      inscrire = {
        texte: button.textContent?.trim(), largeur: Math.round(r.width), largeurBarre: Math.round(lineRect.width),
        lignes: new Set(rects.map((rect) => Math.round(rect.top))).size,
        coupe: button.scrollWidth > button.clientWidth + 1 || rects.some((rect) => rect.left < r.left - 0.5 || rect.right > r.right + 0.5),
        seulSurSaRangee: children.filter((rect) => Math.round(rect.top) === top).length === 1,
        gauche: Math.round(r.left), droite: Math.round(r.right),
      };
    }
    return {
      inscrire, rangees: rows.length,
      importerSurEcran: [...document.querySelectorAll("button")].some((element) => element.textContent?.trim() === "Importer les élèves" && !element.closest('[role="dialog"]') && !element.closest("[data-menu-tool]")),
      largeurEcran: window.innerWidth, debordementPage: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

/** Outils de la rubrique « Personnes » ouverte, dans l'ordre affiché. */
function measureMenu(page: Page) {
  return page.evaluate(() => {
    const header = [...document.querySelectorAll("button")].find((element) => (element.textContent ?? "").trim().startsWith("Personnes"));
    const family = header?.closest("section, [data-menu-family], li, div");
    let holder: Element | null | undefined = header?.parentElement;
    while (holder && holder.querySelectorAll("[data-menu-tool], button").length < 3) holder = holder.parentElement;
    const titles = holder ? [...holder.querySelectorAll("h3, strong, .font-bold, .font-semibold")].map((element) => (element.textContent ?? "").trim()).filter(Boolean) : [];
    const card = document.querySelector("[data-menu-import-eleves]") as HTMLElement | null;
    const r = card?.getBoundingClientRect();
    return { titres: [...new Set(titles)], famille: !!family, carteImport: r ? { gauche: Math.round(r.left), droite: Math.round(r.right), coupe: card!.scrollWidth > card!.clientWidth + 1 } : null,
      largeurEcran: window.innerWidth, debordementPage: document.documentElement.scrollWidth - window.innerWidth };
  });
}

function checkBar(m: Awaited<ReturnType<typeof measureBar>>, where: string, [width, height]: Size) {
  expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
  if (!AFTER) return;
  expect.soft(m.importerSurEcran, `${where} : plus de « Importer les élèves » sur l'écran`).toBe(false);
  expect.soft(m.inscrire, `${where} : « Inscrire un élève » trouvé`).not.toBeNull();
  if (!m.inscrire) return;
  expect.soft(m.inscrire.texte, where).toBe("Inscrire un élève");
  expect.soft(m.inscrire.coupe, `${where} : « Inscrire un élève » coupé`).toBe(false);
  expect.soft(m.inscrire.lignes, `${where} : sur une ligne`).toBe(1);
  const desktop = width >= 1024 && height > 500;
  if (desktop) expect.soft(m.rangees, `${where} : ordinateur, tous les boutons sur une ligne`).toBe(1);
  else {
    expect.soft(m.inscrire.seulSurSaRangee, `${where} : seul sur sa rangée`).toBe(true);
    expect.soft(Math.abs((m.inscrire.largeur as number) - (m.inscrire.largeurBarre as number)), `${where} : toute la largeur`).toBeLessThanOrEqual(2);
  }
}

async function shoot(page: Page, name: string, sizes: Size[], prepare: () => Promise<void>, measure?: (where: string, size: Size) => Promise<void>) {
  const loading = page.locator(loadingSelector);
  for (const dark of [false, true]) {
    await setDark(page, dark);
    for (const size of sizes) {
      const [width, height] = size;
      const where = `${name}-${dark ? "sombre" : "clair"}-${width}x${height}`;
      await page.setViewportSize({ width, height });
      await setOrientation(page, size);
      await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
      await page.evaluate(() => { document.querySelector("main")?.scrollTo(0, 0); window.scrollTo(0, 0); });
      await page.waitForTimeout(600);
      await prepare();
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${OUT}/${STEP}-${where}.png` });
      if (measure) await measure(where, size);
    }
  }
  await setDark(page, false);
}

async function openMenuPersonnes(page: Page) {
  await page.getByRole("button", { name: "Menu", exact: true }).last().click({ timeout: 60_000 });
  const header = page.getByRole("button", { name: /^Personnes/ }).first();
  await expect(header).toBeVisible({ timeout: 60_000 });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await page.waitForTimeout(800);
}

async function scrollToPersonnes(page: Page) {
  await page.evaluate(() => {
    const header = [...document.querySelectorAll("button")].find((element) => (element.textContent ?? "").trim().startsWith("Personnes"));
    header?.scrollIntoView({ block: "start" });
  });
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("« Inscrire un élève » seul et « Importer les élèves » dans le Menu (captures)", async ({ browser }) => {
  test.setTimeout(2_700_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "secretary", "cashier"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  // PC lent (23/12/2026) : la page de connexion peut dépasser 20 s ; jusqu'à 3 essais.
  const open = async (role: "school_admin" | "secretary" | "cashier") => {
    for (let attempt = 1; ; attempt += 1) {
      try { return await f.session(browser, role, {}); } catch (error) { if (attempt >= 3) throw error; }
    }
  };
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

    for (const role of ["school_admin", "secretary"] as const) {
      const who = role === "school_admin" ? "administrateur" : "secretaire";
      const sizes = role === "school_admin" ? SIZES : TWO;
      const session = await open(role);
      try {
        const page = session.page;
        await page.waitForTimeout(3000);
        await page.getByRole("button", { name: "Élèves", exact: true }).last().click({ timeout: 60_000 });
        await expect(page.getByRole("button", { name: "Inscrire un élève", exact: true })).toBeVisible({ timeout: 60_000 });
        // Liste parfois lente sur GitHub (23/12/2026) : si les élèves ne sont pas encore là, flèche « Actualiser » de l'en-tête.
        const firstStudent = page.getByText("Mukendi Kasongo Patrick").first();
        if (!(await firstStudent.waitFor({ state: "visible", timeout: 45_000 }).then(() => true, () => false))) {
          await page.getByRole("button", { name: "Actualiser" }).first().click().catch(() => undefined);
          await expect(firstStudent).toBeVisible({ timeout: 90_000 });
        }
        await shoot(page, `${who}-eleves`, sizes, async () => undefined, async (where, size) => {
          const m = await measureBar(page);
          mesures[where] = m;
          checkBar(m, where, size);
        });
        await openMenuPersonnes(page);
        await shoot(page, `${who}-menu-personnes`, sizes, () => scrollToPersonnes(page), async (where) => {
          const m = await measureMenu(page);
          mesures[where] = m;
          expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
          if (AFTER) {
            const placer = m.titres.indexOf("Élèves à placer");
            expect.soft(placer, `${where} : « Élèves à placer » présent`).toBeGreaterThanOrEqual(0);
            expect.soft(m.titres[placer + 1], `${where} : « Importer les élèves » juste après « Élèves à placer »`).toBe("Importer les élèves");
            expect.soft(m.carteImport?.coupe, `${where} : carte coupée`).toBe(false);
          } else expect.soft(m.titres.includes("Importer les élèves"), `${where} : pas d'import dans le Menu avant`).toBe(false);
        });
        if (AFTER) {
          // La carte ouvre bien la même fenêtre d'import (avec « Télécharger le modèle Excel »).
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.locator("[data-menu-import-eleves]").first().click();
          const drawer = page.getByRole("dialog", { name: "Importer des élèves depuis Excel" });
          await expect(drawer).toBeVisible({ timeout: 60_000 });
          await expect(drawer.getByRole("button", { name: "Télécharger le modèle Excel" })).toBeVisible();
          await page.waitForTimeout(800);
          await page.screenshot({ path: `${OUT}/${STEP}-${who}-fenetre-import-1440.png` });
          await page.setViewportSize({ width: 320, height: 720 });
          await page.waitForTimeout(800);
          await page.screenshot({ path: `${OUT}/${STEP}-${who}-fenetre-import-320.png` });
          mesures[`${who}-fenetre-import`] = "ouverte depuis le Menu";
        }
      } finally { await session.context.close(); }
    }

    // Caissière : écran Contrôle, son « Inscrire un élève » (fenêtre « Enregistrer ») et son Menu ; aucun import.
    const cashier = await open("cashier");
    try {
      const page = cashier.page;
      await page.waitForTimeout(3000);
      await page.getByRole("button", { name: "Contrôle", exact: true }).last().click({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      const form = page.getByRole("dialog", { name: "Enregistrer", exact: true });
      await expect(form).toBeVisible();
      await expect(form.getByRole("button", { name: "Inscrire un élève" })).toBeVisible();
      await shoot(page, "caissiere-enregistrer", TWO, async () => { await form.getByRole("button", { name: "Inscrire un élève" }).scrollIntoViewIfNeeded(); });
      const inscrire = await form.getByRole("button", { name: "Inscrire un élève" }).count();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(800);
      await page.getByRole("button", { name: "Menu", exact: true }).last().click({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      await shoot(page, "caissiere-menu", TWO, async () => undefined);
      const importer = await page.getByText("Importer les élèves").count();
      mesures[`caissiere-${STEP}`] = { inscrireUnEleveDansEnregistrer: inscrire, importerLesElevesQuelquePart: importer, navigation: await page.evaluate(() => [...document.querySelectorAll("nav button, nav a")].map((element) => (element.textContent ?? "").trim())) };
      expect(inscrire, "la caissière garde son « Inscrire un élève »").toBe(1);
      expect(importer, "la caissière n'a jamais « Importer les élèves »").toBe(0);
    } finally { await cashier.context.close(); }
  } finally {
    await writeFile(`${OUT}/mesures-${STEP}.json`, JSON.stringify(mesures, null, 2));
    await f.cleanup();
  }
});

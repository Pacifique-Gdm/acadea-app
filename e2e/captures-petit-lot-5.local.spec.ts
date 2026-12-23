import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// Petit lot d'affichage n° 5 (demande de Pacifique) : captures, émulateur local et données fictives seulement.
// Caissière, Contrôle › Enregistrer : « Inscrire un élève » (à côté de « Enregistrer ») jamais coupé, bouton de taille
// normale ; les deux boutons sur leur ligne en 50/50 s'ils tiennent, sinon chacun sur toute la largeur, l'un sous l'autre.
// 320 et 1440, clair et sombre, sur GitHub (police large) ; « avant » = premier envoi sans la correction.
// Images dans ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures-ecrans.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petit-lot-affichage-5";
const now = "2026-12-23T07:00:00.000Z";
type Size = readonly [number, number];
const SIZES: Size[] = [[320, 720], [1440, 900]];
const mesures: Record<string, unknown> = {};

type Bouton = { texte: string; coupe: boolean; largeur: number; hauteur: number; taillePolice: number; gauche: number; haut: number };
type Mesure = { boutons: Bouton[]; largeurRangee: number; disposition: string; debordementPage: number };

/** Les deux boutons du bas de la fenêtre « Enregistrer » : texte entier, taille, place sur la ligne. */
function measure(row: Locator) {
  return row.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const boutons = [...element.querySelectorAll(":scope > button")].map((button) => {
      const r = button.getBoundingClientRect();
      // Seulement le texte (pas l'icône) : une ligne de plus = texte passé à la ligne.
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || node.parentElement?.closest(".sr-only")) continue;
        const range = document.createRange(); range.selectNodeContents(node);
        rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0.5));
      }
      const lignes = new Set(rects.map((rect) => Math.round(rect.top / 4))).size;
      const coupe = button.scrollWidth > button.clientWidth + 1 || rects.some((rect) => rect.left < r.left - 0.5 || rect.right > r.right + 0.5) || lignes > 1;
      return { texte: (button.textContent ?? "").trim(), coupe, largeur: Math.round(r.width * 10) / 10, hauteur: Math.round(r.height * 10) / 10, taillePolice: parseFloat(getComputedStyle(button).fontSize), gauche: Math.round(r.left - box.left), haut: Math.round(r.top - box.top) };
    });
    const memeLigne = boutons.length === 2 && Math.abs(boutons[0].haut - boutons[1].haut) < 2;
    return { boutons, largeurRangee: Math.round(box.width * 10) / 10, disposition: boutons.length < 2 ? "un bouton" : memeLigne ? "50/50" : "l'un sous l'autre", debordementPage: document.documentElement.scrollWidth - window.innerWidth };
  }) as Promise<Mesure>;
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

test("petit lot d'affichage n° 5 : caissière, « Inscrire un élève » (captures)", async ({ browser }) => {
  test.setTimeout(1_500_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["cashier"]);
  const uid = (role: string) => `${f.tag}-${role}`;
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "Complexe Scolaire Les Bâtisseurs de Kinshasa", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"] });
    await f.db.doc(`users/${uid("cashier")}`).update({ name: "Caissière Fictive", displayName: "Caissière Fictive" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    for (let index = 0; index < 3; index += 1) {
      const id = `s${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom: `Mukendi${index}`, postnom: "Kasongo", prenom: "Patrick", sexe: index % 2 ? "F" : "M", className: "1ère Primaire", classId: p1, section: "Primaire", status: "ACTIVE", birthDate: "2017-04-05", address: "", phone: "", createdAt: now });
    }
    let session: Awaited<ReturnType<typeof f.session>> | undefined;
    for (let attempt = 1; !session; attempt += 1) {
      try { session = await f.session(browser, "cashier", {}); } catch (error) { if (attempt >= 3) throw error; }
    }
    const { page, context } = session;
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(3000);
      await page.getByRole("button", { name: "Contrôle", exact: true }).last().click({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      const form = page.getByRole("dialog", { name: "Enregistrer", exact: true });
      await expect(form).toBeVisible({ timeout: 60_000 });
      const inscrire = form.getByRole("button", { name: "Inscrire un élève" });
      await expect(inscrire).toBeVisible({ timeout: 60_000 });
      const row = inscrire.locator("xpath=..");
      mesures.nombreDeBoutonsDansLaRangee = await row.locator(":scope > button").count();
      expect.soft(mesures.nombreDeBoutonsDansLaRangee, "deux boutons : « Inscrire un élève » et « Enregistrer »").toBe(2);
      for (const dark of [false, true]) {
        await setDark(page, dark);
        for (const size of SIZES) {
          const [width, height] = size;
          const where = `caissiere-enregistrer-${dark ? "sombre" : "clair"}-${width}x${height}`;
          await page.setViewportSize({ width, height });
          await setOrientation(page, size);
          await page.waitForTimeout(800);
          await inscrire.scrollIntoViewIfNeeded();
          await page.waitForTimeout(500);
          await page.screenshot({ path: `${OUT}/${where}.png` });
          const m = await measure(row);
          mesures[where] = m;
          expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
          for (const button of m.boutons) {
            expect.soft(button.coupe, `${where} : « ${button.texte} » coupé`).toBe(false);
            expect.soft(button.taillePolice, `${where} : « ${button.texte} » écrit trop petit`).toBeGreaterThanOrEqual(13);
            expect.soft(button.hauteur, `${where} : « ${button.texte} » plus haut qu'un bouton normal`).toBeLessThanOrEqual(48);
          }
          if (m.disposition === "50/50") expect.soft(Math.abs(m.boutons[0].largeur - m.boutons[1].largeur), `${where} : 50/50`).toBeLessThanOrEqual(1);
          else for (const button of m.boutons) expect.soft(button.largeur, `${where} : « ${button.texte} » sur toute la largeur`).toBeGreaterThanOrEqual(m.largeurRangee - 1);
        }
      }
      await setDark(page, false);
    } finally { await context.close(); }
  } finally {
    await writeFile(`${OUT}/mesures-ecrans.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});

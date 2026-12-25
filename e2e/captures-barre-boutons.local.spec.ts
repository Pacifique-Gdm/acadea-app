import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// Barre de boutons au téléphone (demande de Pacifique, 24/12/2026) : émulateurs et données fictives seulement.
// Sur chaque écran ouvert, TOUTES les barres visibles sont mesurées : une seule ligne, même police (14 px, et plus grand
// si le texte est agrandi), texte entier, rien ne sort de la page. À 1440 : aucune barre ne défile.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/barre-boutons";
const SIZES = [[320, 720], [360, 780], [390, 844], [430, 932]] as const;
const now = "2026-12-24T07:00:00.000Z";
const mesures: Array<{ ecran: string; page: number; barres: Array<{ textes: string[]; lignes: number; polices: number[]; retour: boolean; defile: boolean; fondu: string }>; attendu: number }> = [];

async function look(page: Page, width: number, height: number, dark: boolean, text: number) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate(([portrait, isDark, size]) => {
    Object.defineProperty(screen, "orientation", { configurable: true, get: () => ({ type: portrait ? "portrait-primary" : "landscape-primary", angle: portrait ? 0 : 90, addEventListener() {}, removeEventListener() {} }) });
    window.dispatchEvent(new Event("resize"));
    document.documentElement.classList.toggle("dark", Boolean(isDark));
    document.documentElement.classList.toggle("light", !isDark);
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";
    document.documentElement.style.fontSize = size === 100 ? "" : `${size}%`;
  }, [height > width, dark, text] as const);
  await page.waitForTimeout(500);
}

/** Mesure toutes les barres visibles de l'écran ouvert. */
function bars(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-button-bar]")].filter((bar) => bar.getClientRects().length > 0).map((bar) => {
    const buttons = [...bar.querySelectorAll<HTMLElement>("button, label, a")].filter((button) => button.getBoundingClientRect().width > 1);
    const rows = buttons.map((button) => {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      const rects: DOMRect[] = []; const sizes: number[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || node.parentElement?.closest(".sr-only")) continue;
        const range = document.createRange(); range.selectNodeContents(node);
        const found = [...range.getClientRects()].filter((rect) => rect.width > 1);
        if (found.length) { rects.push(...found); sizes.push(parseFloat(getComputedStyle(node.parentElement!).fontSize)); }
      }
      const tops = rects.map((rect) => rect.top);
      return { texte: (button.textContent ?? "").trim(), haut: button.getBoundingClientRect().top, retour: tops.length > 0 && Math.max(...tops) - Math.min(...tops) > 8, sizes };
    });
    const tops = rows.map((row) => row.haut);
    return { textes: rows.map((row) => row.texte), lignes: tops.length && Math.max(...tops) - Math.min(...tops) > 3 ? 2 : 1,
      polices: [...new Set(rows.flatMap((row) => row.sizes))], retour: rows.some((row) => row.retour),
      defile: bar.scrollWidth > bar.clientWidth + 1, fondu: bar.dataset.more ?? "" };
  }));
}

test("barre de boutons : une ligne, même police, sur les vrais écrans", async ({ browser }) => {
  test.setTimeout(1_500_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "super_admin"]);
  const base = { schoolId: f.school, schoolYearId: f.year };
  const classId = `c-${f.tag}`;
  const terminalId = `${f.tag}-terminal`;

  /** Le même écran à toutes les tailles, clair et sombre, puis texte agrandi ; `target` est amené au milieu avant la photo. */
  async function everywhere(page: Page, name: string, target: string) {
    for (const [width, height] of SIZES) for (const [dark, text] of [[false, 100], [true, 100], [false, 125]] as const) {
      await look(page, width, height, dark, text);
      const bar = page.locator(target).locator("visible=true").first();
      await expect(bar).toBeVisible({ timeout: 60_000 });
      await bar.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(400);
      const ecran = `${name}-${width}-${dark ? "sombre" : "clair"}-${text}`;
      await page.screenshot({ path: `${OUT}/${ecran}.png` });
      mesures.push({ ecran, attendu: 14 * text / 100, barres: await bars(page), page: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) });
    }
    await look(page, 1440, 900, false, 100);
    await page.screenshot({ path: `${OUT}/${name}-ordinateur.png` });
    expect.soft((await bars(page)).filter((row) => row.fondu), `${name} : aucune barre ne défile sur ordinateur`).toEqual([]);
  }

  try {
    await f.put(`classes/${classId}`, { ...base, id: classId, name: "1ère Secondaire", section: "Secondaire", active: true, createdAt: now });
    for (let index = 0; index < 3; index += 1) {
      const id = `s${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-26-00${10 + index}`, nom: `Fictif${index}`, postnom: "Essai", prenom: "Élève", sexe: index % 2 ? "F" : "M", className: "1ère Secondaire", classId, section: "Secondaire", status: "ACTIVE", birthDate: "2013-04-05", address: "", phone: "", createdAt: now });
    }
    await f.put(`biometricTerminals/${terminalId}`, { id: terminalId, terminalId, schoolId: f.school, name: "Entrée fictive", brand: "Hikvision", model: "DS-K1T341",
      serialNumber: "ESSAI-BARRE-01", deviceId: "DEV-ESSAI", location: "Entrée fictive", status: "connected", lastSyncAt: now, createdAt: now, updatedAt: now,
      verificationRule: "card_or_fingerprint", keyStatus: "active", keyIssuedAt: now, keyRevokedAt: null });

    const admin = await f.session(browser, "school_admin", { "/api/provision-school-account": provision });
    try {
      const { page } = admin;
      await page.getByRole("button", { name: "Contrôle", exact: true }).last().click({ timeout: 60_000 });
      await look(page, 390, 844, false, 100);
      const control = page.locator("[data-control-buttons]");
      await expect(control).toBeVisible({ timeout: 60_000 });
      // La recherche reste seule au-dessus ; les filtres et les boutons sont dans la même barre, « PDF » en dernier.
      expect((await control.boundingBox())!.y).toBeGreaterThan((await page.getByPlaceholder("Rechercher").locator("visible=true").first().boundingBox())!.y);
      await expect(control.getByLabel("Classe", { exact: true })).toHaveCount(1);
      await expect(control.locator("button").last()).toContainText("PDF");
      await everywhere(page, "1-controle", "[data-control-buttons], [data-page-line]");

      await page.getByRole("button", { name: "Menu", exact: true }).last().click({ timeout: 60_000 });
      await page.getByRole("button", { name: /^Personnes/ }).click({ timeout: 60_000 });
      await page.getByRole("button", { name: /Personnels/ }).locator("visible=true").first().click({ timeout: 60_000 });
      const drawer = page.getByRole("dialog", { name: "Personnels" });
      await expect(drawer).toBeVisible({ timeout: 60_000 });
      await look(page, 320, 720, false, 100);
      const status = drawer.getByRole("button", { name: /Statut/ }).first();
      await status.click();
      // La liste ouverte n'est pas coupée par la barre qui défile.
      const choice = drawer.getByRole("option", { name: "Archivés", exact: true });
      await expect.soft(choice).toBeInViewport({ ratio: 0.9 });
      await page.screenshot({ path: `${OUT}/2-personnel-liste-ouverte-320.png` });
      await status.click();
      await everywhere(page, "2-personnel", '[role="dialog"] [data-button-bar], [role="dialog"] [data-drawer-line]');
    } finally { await admin.context.close(); }

    const superAdmin = await f.session(browser, "super_admin", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
    try {
      const { page } = superAdmin;
      await page.getByRole("button", { name: "Écoles", exact: true }).locator("visible=true").first().click({ timeout: 60_000 });
      await page.getByPlaceholder("Rechercher une école...").fill("École recette locale");
      await page.getByText("École recette locale", { exact: true }).locator("visible=true").first().click({ timeout: 60_000 });
      await everywhere(page, "3-fiche-ecole", '[data-line="actions"]');
      await page.locator('[data-line="actions"]').getByRole("button", { name: "Terminal biométrique", exact: true }).click({ timeout: 60_000 });
      const actions = page.locator(".terminal-actions__grid");
      await expect(actions).toBeVisible({ timeout: 60_000 });
      await expect(actions.locator("button").last()).toHaveText("Supprimer");
      await everywhere(page, "4-terminal", ".terminal-actions__grid");
      await look(page, 320, 720, false, 100);
      const remove = actions.locator("[data-terminal-delete]");
      await remove.scrollIntoViewIfNeeded();
      await expect(remove).toBeInViewport({ ratio: 0.95 });
      await page.screenshot({ path: `${OUT}/5-terminal-barre-au-bout-320.png` });
      await remove.click();
      const question = page.getByRole("dialog", { name: "Supprimer le terminal" });
      await expect(question.getByRole("button", { name: "Oui", exact: true })).toBeDisabled();
      await page.screenshot({ path: `${OUT}/6-terminal-question-320.png` });
      await question.getByRole("button", { name: "Non", exact: true }).click();
      await expect(question).toHaveCount(0);
      expect((await f.db.doc(`biometricTerminals/${terminalId}`).get()).exists, "« Non » ne supprime rien").toBe(true);
    } finally { await superAdmin.context.close(); }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
  for (const m of mesures) {
    expect.soft(m.page, `${m.ecran} : rien ne sort de la page`).toBeLessThanOrEqual(0);
    expect.soft(m.barres.length, `${m.ecran} : au moins une barre`).toBeGreaterThan(0);
    for (const row of m.barres) {
      const name = `${m.ecran} ${row.textes.join(" | ")}`;
      expect.soft(row.lignes, `${name} : une seule ligne`).toBe(1);
      expect.soft(row.retour, `${name} : texte sur une ligne`).toBe(false);
      for (const size of row.polices) expect.soft(Math.abs(size - m.attendu), `${name} : même police`).toBeLessThan(0.1);
      expect.soft(Boolean(row.fondu), `${name} : le fondu dit que la barre défile`).toBe(row.defile);
    }
  }
});

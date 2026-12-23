import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// « Super admin en vertical » (demande de Pacifique, 23/12/2026) : captures « après » sur les émulateurs (données fictives,
// projet demo-acadea, aucun service distant). Tiroir d'une école (Informations), « Modifier les informations de l'école »
// et tiroir « Terminal biométrique », à 1440, 390 et 320, clair et sombre. mesures.json vérifie par programme qu'il n'y a
// qu'une colonne (chaque élément commence au bord gauche et prend toute la largeur) et la version affichée (1.96.5).
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/super-admin-vertical";
const ETAPE = process.env.ACADEA_CAPTURES_ETAPE || "apres";
const SIZES = [[1440, 900], [390, 844], [320, 720]] as const;
const now = "2026-12-23T07:00:00.000Z";
const expectedVersion = JSON.parse(readFileSync("package.json", "utf8")).version as string;

type Colonne = { selecteur: string; trouve: boolean; largeur?: number; elements?: number; uneColonne?: boolean; debordementPage?: number };

function oneColumn(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const box = document.querySelector(sel);
    const debordementPage = document.documentElement.scrollWidth - window.innerWidth;
    if (!box) return { selecteur: sel, trouve: false, debordementPage };
    const c = box.getBoundingClientRect();
    const kids = [...box.children].filter((k) => k.getBoundingClientRect().height > 0).map((k) => { const r = k.getBoundingClientRect(); return { left: r.left - c.left, width: r.width }; });
    const uneColonne = kids.length > 0 && kids.every((k) => Math.abs(k.left) <= 1 && Math.abs(k.width - c.width) <= 1);
    return { selecteur: sel, trouve: true, largeur: Math.round(c.width * 10) / 10, elements: kids.length, uneColonne, debordementPage };
  }, selector) as Promise<Colonne>;
}

async function setDark(page: Page, dark: boolean) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value);
    document.documentElement.classList.toggle("light", !value);
    document.documentElement.style.colorScheme = value ? "dark" : "light";
  }, dark);
  await page.waitForTimeout(300);
}

async function scrollTo(page: Page, selector: string) {
  await page.locator(selector).first().evaluate((node) => node.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(400);
}

test("Super admin en vertical : captures du tiroir d'une école et du terminal", async ({ browser }) => {
  test.setTimeout(1_500_000);
  if (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES") test.skip(true, "Émulateurs locaux seulement.");
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["super_admin"]);
  const terminalId = `${f.tag}-terminal`;
  await f.put(`biometricTerminals/${terminalId}`, {
    id: terminalId, terminalId, schoolId: f.school, name: "Entrée principale fictive", brand: "Hikvision", model: "DS-K1T341",
    serialNumber: "ESSAI-VERTICAL-01", deviceId: "DEV-ESSAI", location: "Entrée fictive", notes: "Note fictive de l'essai",
    status: "connected", lastSyncAt: now, createdAt: now, updatedAt: now, verificationRule: "card_or_fingerprint",
  });
  const mesures: Record<string, unknown> = { etape: ETAPE, versionAttendue: expectedVersion, resultats: [] as unknown[] };
  try {
    const { page, context } = await f.session(browser, "super_admin", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
    try {
      // Version affichée sous « Déconnexion » (Menu du Super admin).
      await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").last().click();
      const versionText = (await page.getByLabel("Version de l'application").first().textContent({ timeout: 60_000 })) ?? "";
      const version = versionText.replace(/^Version\s*/, "").trim();
      mesures.versionAffichee = version;
      expect.soft(version, "version affichée").toBe(expectedVersion);
      for (const [width, height] of SIZES) {
        for (const dark of [false, true]) {
          const theme = dark ? "sombre" : "clair";
          const tag = `${ETAPE}-${width}-${theme}`;
          const shot = (name: string) => page.screenshot({ path: `${OUT}/${name}-${tag}.png` });
          // Chaque série repart de l'écran d'accueil (aucun tiroir ouvert).
          await page.setViewportSize({ width, height });
          await page.reload();
          await expect(page.getByRole("button", { name: "Écoles", exact: true }).locator("visible=true").first()).toBeVisible({ timeout: 60_000 });
          await setDark(page, dark);
          await page.getByRole("button", { name: "Écoles", exact: true }).locator("visible=true").first().click();
          await page.getByPlaceholder("Rechercher une école...").fill("École recette locale");
          await page.getByText("École recette locale", { exact: true }).locator("visible=true").first().click({ timeout: 60_000 });
          // 1. Fiche « Informations »
          await page.getByRole("button", { name: "Informations", exact: true }).click();
          await expect(page.locator("[data-school-info-fields]")).toBeVisible({ timeout: 60_000 });
          await scrollTo(page, "[data-school-info-fields]");
          await shot("1-informations-haut");
          (mesures.resultats as unknown[]).push({ tag, ecran: "informations", ...(await oneColumn(page, "[data-school-info-fields]")) });
          await page.getByText("Administrateurs", { exact: true }).last().scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          await shot("1-informations-suite");
          // 2. Modifier les informations
          await page.locator('[data-line="actions"]').getByRole("button", { name: "Modifier", exact: true }).click();
          await expect(page.locator('[data-form-grid="single"]')).toBeVisible({ timeout: 60_000 });
          await page.waitForTimeout(500);
          await shot("2-modifier-haut");
          (mesures.resultats as unknown[]).push({ tag, ecran: "modifier", ...(await oneColumn(page, '[data-form-grid="single"]')) });
          await page.getByText("Niveau de l'école", { exact: true }).last().scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          await shot("2-modifier-suite");
          await page.getByRole("button", { name: "Annuler", exact: true }).last().click();
          await page.waitForTimeout(800);
          // 3. Terminal biométrique
          await page.locator('[data-line="actions"]').getByRole("button", { name: "Terminal biométrique", exact: true }).click();
          await expect(page.locator(`[data-terminal-actions="${terminalId}"]`)).toBeVisible({ timeout: 60_000 });
          await scrollTo(page, `[data-terminal-actions="${terminalId}"]`);
          await shot("3-terminal-fiche");
          (mesures.resultats as unknown[]).push({ tag, ecran: "terminal-renseignements", ...(await oneColumn(page, "[data-terminal-fields]")) });
          (mesures.resultats as unknown[]).push({ tag, ecran: "terminal-blocs", ...(await oneColumn(page, `[data-terminal-sync="${terminalId}"]`)) });
          await scrollTo(page, `[data-terminal-sync="${terminalId}"]`);
          await shot("3-terminal-sync");
          await page.getByText("Vérification exigée", { exact: true }).first().evaluate((node) => node.scrollIntoView({ block: "start" }));
          await page.waitForTimeout(300);
          await shot("3-terminal-verification");
        }
      }
    } finally {
      await context.close();
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
  for (const r of mesures.resultats as Colonne[]) {
    expect.soft(r.trouve, `${JSON.stringify(r)} : bloc trouvé`).toBe(true);
    expect.soft(r.uneColonne, `${JSON.stringify(r)} : une seule colonne`).toBe(true);
    expect.soft(r.debordementPage ?? 0, `${JSON.stringify(r)} : rien ne déborde`).toBeLessThanOrEqual(0);
  }
});

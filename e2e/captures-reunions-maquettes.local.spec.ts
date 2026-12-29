import { mkdir, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// MAQUETTES (Pacifique, 29/12/2026) : « Réunions » pour l'Administrateur, le Secrétaire et l'enseignant invité, à 320 puis sur ordinateur.
// Page de dessin seulement (e2e/fixtures/reunions-maquettes.tsx) : aucune donnée, aucun code d'écran dans l'application.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
test.use({ locale: "fr-FR", launchOptions: { args: ["--lang=fr-FR"], env: { ...process.env, LANG: "fr_FR.UTF-8", LANGUAGE: "fr_FR" } as Record<string, string> } });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/reunions-maquettes";
const MANAGER = [["menu", "Menu"], ["liste", "Liste"], ["creation", "Création"], ["detail", "Détail"], ["modification", "Modification"], ["annulation", "Annuler, confirmation"], ["cloche", "Cloche (rien de nouveau)"]] as const;
const ROLES = [["school_admin", "Administrateur", MANAGER], ["secretary", "Secrétaire", MANAGER], ["teacher", "Enseignant invité", [["accueil", "Accueil, Mes réunions"], ["cloche", "Cloche"]]]] as const;
const SIZES = [[320, 640], [1440, 800]] as const;

async function shoot(page: Page, role: string, vue: string, width: number, least: number) {
  const name = `maquette-${role}-${vue}-${width}`;
  await page.setViewportSize({ width, height: least });
  await page.goto(`/e2e/fixtures/reunions-maquettes.html?role=${role}&vue=${vue}`);
  await expect(page.locator(vue === "menu" || vue === "accueil" ? "main h1, main h3" : "[data-drawer-panel]").first()).toBeVisible({ timeout: 60_000 });
  // Le serveur GitHub n'a qu'une police très large ; celle-ci a la largeur des polices de téléphone.
  await page.addStyleTag({ content: "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }" });
  // Page assez haute pour voir tout l'écran sur une seule image.
  const missing = await page.evaluate(() => { const box = document.querySelector("[data-drawer-body]") ?? document.querySelector("main")!; return box.scrollHeight - box.clientHeight; });
  if (missing > 0) await page.setViewportSize({ width, height: least + missing + 4 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  const seen = await page.evaluate(() => {
    const visible = [...document.querySelectorAll<HTMLElement>("[role=dialog] *, main *")].filter((el) => el.offsetParent && el.getBoundingClientRect().width > 0);
    return {
      page: document.documentElement.scrollWidth - window.innerWidth,
      bars: [...document.querySelectorAll<HTMLElement>("[role=dialog] [data-button-bar]")].filter((bar) => bar.scrollWidth > bar.clientWidth + 1).map((bar) => bar.innerText),
      cut: visible.filter((el) => el.matches("button, span") && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== "inline").map((el) => el.innerText),
      hours: [...document.querySelectorAll<HTMLElement>("[data-meeting-hour]")].filter((el) => el.getClientRects().length > 1 || el.getBoundingClientRect().height > 30).map((el) => el.innerText),
      // Avertissements, encadrés et explications justifiés, mots jamais coupés ; « Créée par… » reste à gauche.
      ragged: [...document.querySelectorAll<HTMLElement>("[data-maquette-avertissement], [data-maquette-note], [data-maquette-confirmation] p")].filter((el) => getComputedStyle(el).textAlign !== "justify" || getComputedStyle(el).hyphens === "auto").map((el) => el.innerText),
      justified: [...document.querySelectorAll<HTMLElement>("[data-meeting-trace]")].filter((el) => getComputedStyle(el).textAlign === "justify").map((el) => el.innerText),
      text: document.body.innerText,
    };
  });
  expect.soft(seen.page, name).toBeLessThanOrEqual(0);
  expect.soft(seen.bars, `${name} : boutons qui ne tiennent pas`).toEqual([]);
  expect.soft(seen.cut, `${name} : texte coupé`).toEqual([]);
  expect.soft(seen.hours, `${name} : heure coupée`).toEqual([]);
  expect.soft(seen.ragged, `${name} : texte justifié, sans coupure`).toEqual([]);
  expect.soft(seen.justified, `${name} : « Créée par » à gauche`).toEqual([]);
  expect.soft(seen.text, name).not.toMatch(/undefined|NaN|school_admin|Heure changée|\d{4}-\d{2}-\d{2}/);
}

test("Maquettes « Réunions » : Administrateur, Secrétaire et enseignant invité", async ({ page, browser }) => {
  test.setTimeout(600_000);
  await mkdir(OUT, { recursive: true });
  for (const [width, least] of SIZES) for (const [role, , views] of ROLES) for (const [vue] of views) await shoot(page, role, vue, width, vue === "cloche" && role === "teacher" ? least + 200 : least);
  const board = await browser.newPage();
  for (const [width] of SIZES) {
    const rows = await Promise.all(ROLES.map(async ([role, label, views]) => `<h2>${label}</h2><div class="row">${(await Promise.all(views.map(async ([vue, title]) => `<figure><figcaption>${title}</figcaption><img src="data:image/png;base64,${(await readFile(`${OUT}/maquette-${role}-${vue}-${width}.png`)).toString("base64")}"></figure>`))).join("")}</div>`));
    const columns = width === 320 ? 7 : 3;
    await board.setViewportSize({ width: width === 320 ? 2400 : 2280, height: 900 });
    await board.setContent(`<style>body{margin:0;padding:16px;background:#fff;font:700 20px 'Liberation Sans',Arial}h2{margin:18px 0 8px;font-size:30px}.row{display:grid;gap:14px;align-items:start;grid-template-columns:repeat(${columns},1fr)}figure{margin:0}figcaption{margin-bottom:4px}img{width:100%;border:1px solid #64748b}</style><h2>Réunions, maquettes, ${width === 320 ? "téléphone 320" : "ordinateur"} : données fictives</h2>${rows.join("")}`);
    await board.waitForFunction(() => [...document.images].every((image) => image.complete && image.naturalWidth > 0));
    await board.screenshot({ path: `${OUT}/planche-maquettes-${width}.png`, fullPage: true });
  }
});

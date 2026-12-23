import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import manageSchool from "../api/manage-school.js";
import { fixture } from "./support/emulatorRecipe";
import { openStudentsImportFromMenu } from "./support/importStudentsMenu";
import { buildXlsx } from "../src/services/studentExcelFile";
import { IMPORT_HEADERS } from "../src/utils/studentExcelImport";
import { schoolToday } from "../src/modules/biometrics/presenceDesk";

// 22/12/2026 — petit lot d'affichage 1.86.2 : captures FINALES, émulateur local seulement, données fictives.
// 1. « Attribué automatiquement à l'enregistrement » (Matricule, Modifier le personnel) entier à 320 px ;
// 2. « Annuler | Enregistrer le terminal » à 50/50 ; 3. « Passages du jour » : plus de « aucun envoi reçu » quand un
// passage est listé (terminal supprimé) ; 4. « Ouvrir « Élèves à placer » (1) » sans « (1) » seul ; 5. message orange
// « sans sexe renseigné » sans guillemet seul en bout de ligne. Clair ET sombre, 7 tailles. Images dans
// ACADEA_CAPTURES_DIR (jamais dans Git) ; mesures.json vérifie tout par programme.
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petit-lot-1.86.2";
const now = "2026-12-22T07:00:00.000Z";
const SIZES = [[320, 720], [430, 932], [640, 360], [800, 360], [915, 412], [1024, 768], [1440, 900]] as const;
const mesures: Record<string, unknown> = {};

type Mesure = {
  zones: { zone: string; trouvee: boolean; boutons: { texte: string; deborde: boolean }[]; motsCoupes: string[]; guillemetsSeuls: string[]; debordeZone: boolean }[];
  paire: { largeurs: number[]; hauteurs: number[] } | null;
  debordementPage: number;
};

/** Mesures dans le navigateur : texte qui sort de son bouton ou de sa zone, mot coupé en deux lignes, guillemet seul. */
function measure(page: Page, zones: string[]) {
  return page.evaluate((selectors) => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
    const textNodes = (root: Element) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent?.trim()) nodes.push(node as Text);
      return nodes;
    };
    const rectsOf = (node: Text, start: number, end: number) => {
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, end);
      return [...range.getClientRects()].filter((rect) => rect.width > 0.5);
    };
    const lines = (rects: DOMRect[]) => new Set(rects.map((rect) => Math.round(rect.top + rect.height / 2))).size;
    const out = selectors.map((selector) => {
      const roots = [...document.querySelectorAll(selector)].filter(visible);
      const motsCoupes: string[] = [], guillemetsSeuls: string[] = [];
      let debordeZone = false;
      for (const root of roots) {
        const box = root.getBoundingClientRect();
        for (const node of textNodes(root)) {
          const text = node.textContent ?? "";
          // Mots (séparés par une espace ordinaire) : un mot sur deux lignes = coupé au milieu.
          const re = /[^ \n\t]+/g;
          for (let match = re.exec(text); match; match = re.exec(text)) {
            for (const part of match[0].split("\u00a0")) {
              const at = text.indexOf(part, match.index);
              if (part.length > 1 && lines(rectsOf(node, at, at + part.length)) > 1) motsCoupes.push(part);
            }
          }
          // Guillemet français : sur la même ligne que le mot qu'il entoure.
          for (let i = 0; i < text.length; i += 1) {
            const ch = text[i];
            if (ch !== "«" && ch !== "»") continue;
            let j = ch === "«" ? i + 1 : i - 1;
            while (j >= 0 && j < text.length && /\s/.test(text[j])) j += ch === "«" ? 1 : -1;
            if (j < 0 || j >= text.length) continue;
            const a = rectsOf(node, i, i + 1)[0], b = rectsOf(node, j, j + 1)[0];
            if (a && b && Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) > 2) guillemetsSeuls.push(text.slice(Math.max(0, i - 12), i + 12));
          }
          for (const rect of rectsOf(node, 0, text.length)) if (rect.right > box.right + 1 || rect.left < box.left - 1) debordeZone = true;
        }
      }
      const boutons = roots.flatMap((root) => [...(root.matches("button") ? [root] : []), ...root.querySelectorAll("button")]).filter(visible).map((button) => {
        const r = button.getBoundingClientRect();
        const rects = textNodes(button).flatMap((node) => rectsOf(node, 0, (node.textContent ?? "").length));
        const deborde = button.scrollWidth > button.clientWidth + 1 || rects.some((rect) => rect.left < r.left - 0.5 || rect.right > r.right + 0.5 || rect.top < r.top - 0.5 || rect.bottom > r.bottom + 0.5);
        return { texte: (button.textContent ?? "").trim(), deborde };
      });
      return { zone: selector, trouvee: roots.length > 0, boutons, motsCoupes, guillemetsSeuls, debordeZone };
    });
    const pair = document.querySelector("[data-terminal-form-actions]");
    const paire = pair && visible(pair) ? (() => {
      const buttons = [...pair.querySelectorAll(":scope > button")].map((button) => button.getBoundingClientRect());
      return { largeurs: buttons.map((rect) => Math.round(rect.width * 10) / 10), hauteurs: buttons.map((rect) => Math.round(rect.height * 10) / 10) };
    })() : null;
    return { zones: out, paire, debordementPage: document.documentElement.scrollWidth - window.innerWidth };
  }, zones) as Promise<Mesure>;
}

async function setDark(page: Page, dark: boolean) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value);
    document.documentElement.classList.toggle("light", !value);
    document.documentElement.style.colorScheme = value ? "dark" : "light";
  }, dark);
}

/** 7 tailles × clair et sombre ; chaque mesure est vérifiée (sans arrêter les autres captures). */
async function shoot(page: Page, name: string, zones: string[], locate: () => Promise<unknown>, extra?: (m: Mesure, where: string) => void) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse');
  for (const dark of [false, true]) {
    await setDark(page, dark);
    for (const [width, height] of SIZES) {
      const where = `${name}-${dark ? "sombre" : "clair"}-${width}x${height}`;
      await page.setViewportSize({ width, height });
      await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
      await page.waitForTimeout(600);
      await locate();
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${OUT}/${where}.png` });
      const m = await measure(page, zones);
      mesures[where] = m;
      for (const zone of m.zones) {
        expect.soft(zone.trouvee, `${where} ${zone.zone} trouvée`).toBe(true);
        expect.soft(zone.motsCoupes, `${where} ${zone.zone} : mot coupé`).toEqual([]);
        expect.soft(zone.guillemetsSeuls, `${where} ${zone.zone} : guillemet seul`).toEqual([]);
        expect.soft(zone.debordeZone, `${where} ${zone.zone} : texte qui dépasse`).toBe(false);
        for (const button of zone.boutons) expect.soft(button.deborde, `${where} « ${button.texte} » dépasse de son bouton`).toBe(false);
      }
      expect.soft(m.debordementPage, `${where} : défilement de côté`).toBeLessThanOrEqual(0);
      extra?.(m, where);
    }
  }
  await setDark(page, false);
}

/** Fait défiler jusqu'à l'élément et le marque (de nouveau à chaque taille : l'écran peut le recréer). */
const into = (locator: Locator, mark?: string) => async () => {
  await locator.first().scrollIntoViewIfNeeded().catch(() => undefined);
  if (mark) await locator.first().evaluate((el, name) => el.setAttribute(name, ""), mark).catch(() => undefined);
};

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("petit lot d'affichage 1.86.2 (captures)", async ({ browser }) => {
  test.setTimeout(2_400_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "cashier", "super_admin"]);
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "C.S. Exemple", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"], schoolOptions: ["Scientifique", "Commerciale", "Pédagogie"] });
    await f.db.doc(`users/${f.tag}-school_admin`).update({ name: "Administrateur Fictif", displayName: "Administrateur Fictif" });
    await f.db.doc(`users/${f.tag}-cashier`).update({ name: "Caissier Fictif", displayName: "Caissier Fictif" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    for (const letter of ["A", "B"]) await f.put(`classes/${p1}-${letter}`, { ...base, id: `${p1}-${letter}`, name: `1ère Primaire ${letter}`, parentClassId: p1, subClassLabel: letter, section: "Primaire", active: true, createdAt: now });
    // Un élève actif sans sexe renseigné : message orange de l'écran Élèves.
    await f.put(`students/s-${f.tag}`, { ...base, id: `s-${f.tag}`, matricule: "ACD-26-0012", nom: "Mukendi", postnom: "Kasongo", prenom: "Patrick", sexe: "", className: "1ère Primaire A", classId: `${p1}-A`, section: "Primaire", status: "ACTIVE", birthDate: "2017-04-05", address: "", phone: "", createdAt: now });
    // Terminal enregistré mais qui n'a encore rien envoyé, et un passage d'aujourd'hui venu d'un terminal SUPPRIMÉ
    // (sa fiche n'existe plus) : c'est le cas qui affichait « aucun envoi reçu » au-dessus d'un passage listé.
    await f.put(`biometricTerminals/${f.tag}-t1`, { id: `${f.tag}-t1`, schoolId: f.school, name: "Entrée principale", brand: "ZKTeco", model: "SpeedFace-V5L", serialNumber: "SN-ESSAI-0001", deviceId: "", location: "Entrée principale", terminalId: `${f.tag}-t1`, status: "unconfigured", notes: "", createdAt: now, updatedAt: now, keyStatus: "none", lastSyncAt: null });
    const today = schoolToday(undefined);
    await f.put(`biometricPassages/${f.tag}-p1`, { id: `${f.tag}-p1`, schoolId: f.school, schoolYearId: f.year, terminalId: `${f.tag}-ancien`, serialNumber: "SN-ANCIEN-01", personNumber: "PER000001", personType: "staff", personId: `${f.tag}-cashier`, localDate: today, localTime: "07:12", occurredAt: `${today}T07:12:00+01:00`, verification: "fingerprint", outcome: "present", flags: [], lateAfter: "07:30", terminalTime: null, clockDriftSeconds: 0, correctedLocalTime: null, receivedAt: now, createdAt: now });

    // 1. Super admin : drawer « Terminal biométrique » (carte, formulaire « Annuler | Enregistrer le terminal »).
    {
      // Liste des écoles et chiffres de la plateforme : lus par le serveur (sinon l'école disparaît sur grand écran).
      const { page, context } = await f.session(browser, "super_admin", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(3000);
        await page.getByRole("navigation").getByRole("button", { name: "Écoles", exact: true }).first().click({ timeout: 60_000 });
        await page.getByRole("button", { name: /C\.S\. Exemple/ }).first().click({ timeout: 60_000 });
        await page.getByRole("button", { name: "Terminal biométrique", exact: true }).first().click({ timeout: 60_000 });
        const drawer = page.getByRole("dialog", { name: "Terminal biométrique" });
        await expect(drawer).toBeVisible({ timeout: 30_000 });
        const card = drawer.locator(`[data-terminal-actions="${f.tag}-t1"]`);
        await expect(card).toBeVisible({ timeout: 30_000 });
        await shoot(page, "1-terminal-carte", [`[data-terminal-actions="${f.tag}-t1"]`], into(card));
        await drawer.locator(`[data-terminal-edit="${f.tag}-t1"]`).click();
        const pair = drawer.locator("[data-terminal-form-actions]");
        await expect(pair).toBeVisible({ timeout: 30_000 });
        await shoot(page, "2-terminal-formulaire", ["[data-terminal-form-actions]"], into(pair), (m, where) => {
          expect.soft(m.paire, `${where} : paire trouvée`).not.toBeNull();
          if (!m.paire) return;
          expect.soft(m.paire.largeurs.length, where).toBe(2);
          expect.soft(Math.abs(m.paire.largeurs[0] - m.paire.largeurs[1]), `${where} : même largeur`).toBeLessThanOrEqual(1);
          expect.soft(Math.abs(m.paire.hauteurs[0] - m.paire.hauteurs[1]), `${where} : même hauteur`).toBeLessThanOrEqual(1);
        });
      } finally { await context.close(); }
    }

    // 2. Administrateur : Passages du jour, Modifier le personnel (Matricule), Élèves (message orange), import Excel.
    {
      const { page, context } = await f.session(browser, "school_admin", { "/api/provision-school-account": provision });
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(3000);
        // Élèves : message orange « sans sexe renseigné ».
        await page.getByRole("navigation").getByRole("button", { name: "Élèves", exact: true }).first().click();
        const notice = page.getByRole("status").filter({ hasText: "sans sexe renseigné" }).first();
        await expect(notice).toBeVisible({ timeout: 60_000 });
        await shoot(page, "5-eleves-message-orange", ["[data-capture-notice]"], into(notice, "data-capture-notice"));

        // Import Excel : compte rendu avec le bouton « Ouvrir « Élèves à placer » (1) ».
        await page.setViewportSize({ width: 1440, height: 900 });
        // 23/12/2026 : « Importer les élèves » est passé dans le Menu (famille « Personnes »).
        await openStudentsImportFromMenu(page);
        const entry = page.getByRole("dialog", { name: "Importer des élèves depuis Excel" });
        await expect(entry).toBeVisible();
        const rows = [[...IMPORT_HEADERS], ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "1ère Primaire", "", "A"], ["Nsimba", "Lukusa", "Esther", "F", "11/11/2009", "1ère Sciences", "", ""]];
        await entry.locator('input[type="file"]').setInputFiles({ name: "eleves-2026.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(buildXlsx([{ name: "Élèves", rows, widths: rows[0].map(() => 18) }])) });
        await entry.getByRole("button", { name: "Voir l'aperçu" }).click();
        const preview = page.getByRole("dialog", { name: "Aperçu avant d'enregistrer" });
        await expect(preview).toBeVisible({ timeout: 30_000 });
        await preview.getByRole("button", { name: /Enregistrer les 2 élèves prêts \(dont 1 à placer\)/ }).click();
        const report = page.getByRole("dialog", { name: "Import terminé" });
        await expect(report).toBeVisible({ timeout: 180_000 });
        const toPlace = report.getByRole("button", { name: "Ouvrir « Élèves à placer » (1)" });
        await expect(toPlace).toBeVisible();
        await shoot(page, "4-import-bouton-eleves-a-placer", ["[data-capture-a-placer]"], into(toPlace, "data-capture-a-placer"), (m, where) => {
          // « (1) » jamais seul : « Élèves à placer » (1) reste d'un bloc (mesuré : au plus 2 lignes, « Ouvrir » seul au-dessus).
          expect.soft(m.zones[0].motsCoupes, where).toEqual([]);
        });
        await page.getByRole("button", { name: "Fermer l'import Excel" }).first().click();
        await page.waitForTimeout(800);

        // Menu → École et organisation → Empreintes et Cartes : « Passages du jour ».
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).first().click();
        await page.waitForTimeout(1500);
        const family = page.getByRole("button", { name: /École et organisation/ }).first();
        if (await family.count() && await family.getAttribute("aria-expanded") === "false") await family.click();
        await page.locator('[data-menu-tool="biometrics"]').first().click({ timeout: 30_000 });
        const desk = page.getByRole("dialog", { name: /Empreintes et Cartes/ });
        await expect(desk).toBeVisible({ timeout: 30_000 });
        // 1.94.0 (PR 388) : « Passages du jour » est derrière l'onglet « Passages ».
        await desk.locator('[data-tab="passages"]').first().click({ timeout: 30_000 }).catch(() => undefined);
        const passages = desk.locator("section", { has: page.getByRole("heading", { name: "Passages du jour" }) }).first();
        await expect(passages).toContainText("Terminal supprimé (SN-ANCIEN-01)", { timeout: 60_000 });
        const description = await passages.locator("h3 + p").first().textContent();
        mesures["passages-du-jour-description"] = description;
        expect.soft(description ?? "", "« aucun envoi reçu » alors qu'un passage est listé").not.toContain("aucun envoi reçu");
        await shoot(page, "3-passages-du-jour", ["[data-capture-passages] > div:first-child"], into(passages, "data-capture-passages"));
        await page.getByRole("button", { name: /Fermer Empreintes et Cartes/ }).first().click().catch(() => page.keyboard.press("Escape"));
        await page.waitForTimeout(800);

        // Menu → Personnes → Personnel → Caissier Fictif → Actions → Modifier : Matricule « Attribué automatiquement ».
        await page.setViewportSize({ width: 1440, height: 900 });
        const people = page.getByRole("button", { name: /Personnes/ }).first();
        if (await people.count() && await people.getAttribute("aria-expanded") === "false") await people.click();
        await page.locator('[data-menu-tool="personnel"]').first().click({ timeout: 30_000 });
        await page.getByRole("button", { name: "Caissier Fictif" }).first().click({ timeout: 30_000 });
        await page.getByRole("button", { name: /Actions/ }).first().click({ timeout: 30_000 });
        await page.getByRole("menuitem", { name: /Modifier/ }).click();
        const matricule = page.locator("[data-readonly-field]", { hasText: "Attribué automatiquement" }).first();
        await expect(matricule).toBeVisible({ timeout: 30_000 });
        await shoot(page, "6-personnel-matricule", ["[data-capture-matricule]"], into(matricule, "data-capture-matricule"));
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";
import { buildXlsx, readXlsxBytes } from "../src/services/studentExcelFile";
import { CLASSES_SHEET_NAME, IMPORT_HEADERS, PHONE_IGNORED_MESSAGE } from "../src/utils/studentExcelImport";

// 20/12/2026 — Import Excel des élèves, variante B (1.85.0) : captures FINALES, émulateur local seulement, données fictives.
// Bouton « Inscrire » | « Importer » (320, horizontale, ordinateur), entrée, modèle téléchargé, aperçu, compte rendu,
// « Élèves à placer ». Images dans ACADEA_CAPTURES_DIR (jamais dans Git).
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/import-excel";
const now = "2026-12-20T07:00:00.000Z";
const mesures: Record<string, unknown> = {};
// 21/12/2026 : 320 de large, téléphone à l'horizontale (800x360) et ordinateur 1440, demandés par la mère.
const MAIN_ANCIEN = [[320, 720], [800, 360], [1440, 900]] as const;
// 21/12/2026 (décision de Pacifique, solution 1) : vertical 320 et 430, horizontale 640x360 et 915x412, ordinateur 1024 et 1440.
// 21/12/2026 (2e demande) : + 800x360 ; marge ≥ 10 px, « PDF » écrit, « Rechercher » entier sur ordinateur.
const BOUTON = [[320, 720], [430, 932], [640, 360], [800, 360], [915, 412], [1024, 768], [1440, 900]] as const;
// 21/12/2026 (Pacifique) : modèle, aperçu et compte rendu aussi aux 7 tailles ; les autres écrans aux 3 tailles d'avant.
const MAIN = BOUTON;

async function shoot(page: Page, name: string, sizes: readonly (readonly [number, number])[], fullPage = false) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse');
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/${name}-${width}x${height}.png`, fullPage });
    mesures[`${name}-${width}x${height}`] = await page.evaluate(() => {
      // Contenu visible d'un bouton (icône comprise) : lignes du texte, marges entre ce contenu et les bords du bouton.
      const content = (button: Element) => {
        const range = document.createRange();
        const rects: DOMRect[] = [];
        for (const node of button.childNodes) {
          if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) { range.selectNodeContents(node); rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 2)); }
          if (node instanceof Element) {
            const box = node.getBoundingClientRect();
            if (box.width > 2 && getComputedStyle(node).display !== "none") {
              if (node.tagName.toLowerCase() === "svg") rects.push(box);
              else { range.selectNodeContents(node); rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 2)); }
            }
          }
        }
        return rects;
      };
      const bar = document.querySelector("[data-inscrire-importer]");
      const buttons = bar ? [...bar.querySelectorAll("button")].map((button) => {
        const r = button.getBoundingClientRect();
        const range = document.createRange();
        const textNode = [...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
        if (textNode) range.selectNodeContents(textNode);
        const textRects = textNode ? [...range.getClientRects()].filter((rect) => rect.width > 2) : [];
        const rects = content(button);
        const left = Math.min(...rects.map((rect) => rect.left)), right = Math.max(...rects.map((rect) => rect.right));
        return { texte: button.textContent?.trim(), largeur: Math.round(r.width), taillePolice: getComputedStyle(button).fontSize,
          lignesDuNom: new Set(textRects.map((rect) => Math.round(rect.top))).size,
          coupe: button.scrollWidth > button.clientWidth + 1 || left < r.left || right > r.right,
          margeGauche: Math.round(left - r.left), margeDroite: Math.round(r.right - right), rangee: Math.round(r.top) };
      }) : [];
      const line = document.querySelector('[data-page-line="eleves"]');
      const rows = line ? [...new Set([...line.children].map((child) => Math.round(child.getBoundingClientRect().top)))].sort((x, y) => x - y) : [];
      const pdfButton = line?.querySelector(".pdf-export-button");
      const pdf = pdfButton?.getBoundingClientRect();
      const pdfRange = document.createRange();
      const pdfText = pdfButton ? [...pdfButton.querySelectorAll("*"), pdfButton].flatMap((el) => [...el.childNodes]).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === "PDF") : undefined;
      if (pdfText) pdfRange.selectNodeContents(pdfText);
      const pdfMot = !!pdfText && [...pdfRange.getClientRects()].some((rect) => rect.width > 8 && rect.height > 6);
      const search = line?.querySelector("label input") as HTMLInputElement | null;
      let rechercheEntier = false;
      if (search) {
        const style = getComputedStyle(search);
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        rechercheEntier = ctx.measureText(search.placeholder).width <= search.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 0.5;
      }
      const searchTop = search ? Math.round(search.closest("label")!.getBoundingClientRect().top) : -1;
      const pairTop = bar ? Math.round(bar.getBoundingClientRect().top) : -1;
      return { boutons: buttons, rangeesDeLaBarre: rows.length, ligneDuPdf: pdf ? rows.indexOf(Math.round(pdf.top)) + 1 : 0, pdfMot,
        pdfSurLaLigneDesFiltres: pdf ? Math.round(pdf.top) === searchTop : false, pdfSurLaLigneDesBoutons: pdf ? Math.round(pdf.top) === pairTop : false,
        boutonsSurLeurRangee: pairTop < searchTop, rechercheEntier, debordement: document.documentElement.scrollWidth - window.innerWidth };
    });
  }
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("import Excel des élèves, variante B (captures)", async ({ browser }) => {
  test.setTimeout(1_800_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin"]);
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    await f.db.doc(`schools/${f.school}`).update({ name: "C.S. Exemple", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"], schoolOptions: ["Scientifique", "Commerciale", "Pédagogie"] });
    await f.db.doc(`users/${f.tag}-school_admin`).update({ name: "Secrétaire Fictif", displayName: "Secrétaire Fictif" });
    const p1 = `p1-${f.tag}`;
    await f.put(`classes/${p1}`, { ...base, id: p1, name: "1ère Primaire", section: "Primaire", active: true, createdAt: now });
    for (const letter of ["A", "B"]) await f.put(`classes/${p1}-${letter}`, { ...base, id: `${p1}-${letter}`, name: `1ère Primaire ${letter}`, parentClassId: p1, subClassLabel: letter, section: "Primaire", active: true, createdAt: now });
    await f.put(`students/e-${f.tag}`, { ...base, id: `e-${f.tag}`, matricule: "ACD-26-0012", nom: "Mwamba", postnom: "Ilunga", prenom: "Jean", sexe: "M", className: "4ème Primaire", section: "Primaire", status: "ACTIVE", birthDate: "2016-05-12", address: "", phone: "", createdAt: now });

    const { page, context } = await f.session(browser, "school_admin", { "/api/provision-school-account": provision });
    try {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.waitForTimeout(3000);
      await page.getByRole("navigation").getByRole("button", { name: "Élèves", exact: true }).first().click();
      const inscrire = page.getByRole("button", { name: "Inscrire un élève", exact: true });
      await expect(inscrire).toBeVisible({ timeout: 60_000 });
      await expect(inscrire).toHaveText("Inscrire un élève");
      await expect(page.getByRole("button", { name: "Importer les élèves", exact: true })).toHaveText("Importer les élèves");
      await shoot(page, "1-bouton-inscrire-importer", BOUTON);
      // Demandes de Pacifique (21/12/2026) : aucun nom coupé ni sur deux lignes, au moins 10 px de vide entre le texte et
      // chaque bord, « PDF » toujours écrit, pas de défilement de la page ; sur ordinateur, les deux boutons et le PDF sur la
      // ligne des filtres et « Rechercher » entier ; ailleurs, les deux boutons sur une rangée à eux, en haut.
      for (const [width, height] of BOUTON) {
        type Bouton = { texte: string; largeur: number; lignesDuNom: number; coupe: boolean; margeGauche: number; margeDroite: number; rangee: number };
        const m = mesures[`1-bouton-inscrire-importer-${width}x${height}`] as { boutons: Bouton[]; pdfMot: boolean; pdfSurLaLigneDesFiltres: boolean; pdfSurLaLigneDesBoutons: boolean; boutonsSurLeurRangee: boolean; rechercheEntier: boolean; debordement: number };
        const where = `${width}x${height}`;
        expect(m.boutons.map((b) => b.texte), where).toEqual(["Inscrire un élève", "Importer les élèves"]);
        expect(m.boutons[0].largeur, where).toBe(m.boutons[1].largeur);
        expect(m.boutons[0].rangee, where).toBe(m.boutons[1].rangee);
        for (const b of m.boutons) {
          expect(b.lignesDuNom, `${where} ${b.texte}`).toBe(1);
          expect(b.coupe, `${where} ${b.texte}`).toBe(false);
          expect(Math.min(b.margeGauche, b.margeDroite), `${where} ${b.texte}`).toBeGreaterThanOrEqual(10);
        }
        expect(m.pdfMot, `${where} : mot « PDF »`).toBe(true);
        expect(m.debordement, where).toBeLessThanOrEqual(0);
        if (width >= 1024) {
          expect(m.pdfSurLaLigneDesFiltres && m.pdfSurLaLigneDesBoutons, `${where} : PDF sur la ligne`).toBe(true);
          expect(m.rechercheEntier, `${where} : « Rechercher » entier`).toBe(true);
        } else expect(m.boutonsSurLeurRangee, `${where} : rangée à eux`).toBe(true);
      }
      // Le formulaire garde son titre complet.
      await page.setViewportSize({ width: 1366, height: 768 });
      await inscrire.click();
      await expect(page.getByRole("dialog", { name: "Inscrire un élève" })).toBeVisible();
      await shoot(page, "1b-formulaire-inscrire-un-eleve", [[1366, 768]]);
      await page.getByRole("button", { name: "Fermer le formulaire élève" }).first().click();

      await page.getByRole("button", { name: "Importer les élèves", exact: true }).click();
      const drawer = page.getByRole("dialog", { name: "Importer des élèves depuis Excel" });
      await expect(drawer).toBeVisible();
      await shoot(page, "2-import-entree", MAIN_ANCIEN);

      // Modèle téléchargé, relu et montré tel qu'il est dans le fichier.
      await page.setViewportSize({ width: 1366, height: 768 });
      const [download] = await Promise.all([page.waitForEvent("download"), drawer.getByRole("button", { name: "Télécharger le modèle Excel" }).click()]);
      expect(download.suggestedFilename()).toBe("modele-eleves-acadea.xlsx");
      const template = await readXlsxBytes(new Uint8Array(await readFile(await download.path() as string)));
      expect(template.rows[0]).toEqual([...IMPORT_HEADERS]);

      // Fichier d'une école (comme la maquette) : prêts, à placer, à corriger, et une colonne Téléphone qui doit être IGNORÉE
      // (décision de Pacifique, 21/12/2026 : aucun téléphone par l'import).
      const rows = [[...IMPORT_HEADERS, "Téléphone"],
        ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "1ère Primaire", "", "A", "+243 000 000 101"],
        ["Ilunga", "Mwamba", "Grâce", "F", "03/09/2018", "2ème Primaire", "", "", "0810000102"],
        ["Kabeya", "Tshibangu", "Daniel", "M", "21/06/2010", "1ère Humanité", "Scientifique", "", "+243 000 000 103"],
        ["Nsimba", "Lukusa", "Esther", "F", "11/11/2009", "1ère Sciences", "", "", ""],
        ["Mukendi", "Kasongo", "Patrick", "", "05/04/2017", "3ème Primaire", "", "", ""],
        ["Lumbu", "Ngoy", "Sarah", "F", "30/08/2008", "2ème Humanité", "", "", ""],
        ["Kalala", "Mbuyi", "David", "M", "17/01/2019", "1ère Primaire", "", "", ""],
        ["Kabeya", "Tshibangu", "Daniel", "M", "21/06/2010", "1ère Humanité", "Scientifique", "", ""],
        ["Tshala", "Kabongo", "Ruth", "F", "31/02/2017", "3ème Primaire", "", "", ""],
        ["Mwamba", "Ilunga", "Jean", "M", "12/05/2016", "4ème Primaire", "", "", ""],
        ["Kanku-Mbala", "Ngalula", "Bénédicte", "F", "07/07/2021", "Maternelle 3", "", "", ""],
        ["Ngalula", "Kazadi", "Christian", "M", "19/01/2008", "3ème Humanité", "Pédagogie", "", ""]];
      await drawer.locator('input[type="file"]').setInputFiles({ name: "eleves-2026.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(buildXlsx([{ name: "Élèves", rows, widths: rows[0].map(() => 18) }])) });
      await drawer.getByRole("button", { name: "Voir l'aperçu" }).click();
      const preview = page.getByRole("dialog", { name: "Aperçu avant d'enregistrer" });
      await expect(preview).toBeVisible({ timeout: 30_000 });
      await expect(preview).toContainText(PHONE_IGNORED_MESSAGE);
      await shoot(page, "4-apercu", MAIN);

      await preview.getByRole("button", { name: /Enregistrer les 6 élèves prêts \(dont 1 à placer\)/ }).click();
      const report = page.getByRole("dialog", { name: "Import terminé" });
      await expect(report).toBeVisible({ timeout: 180_000 });
      await expect(report).toContainText("ils ne doivent aucun frais tant qu'ils ne sont pas placés");
      await shoot(page, "5-compte-rendu", MAIN);
      // Aucun téléphone enregistré : chaque élève créé par l'import a un téléphone vide.
      const created = (await f.db.collection("students").where("schoolId", "==", f.school).get()).docs.map((doc) => doc.data()).filter((student) => student.matricule !== "ACD-26-0012");
      expect(created).toHaveLength(6);
      for (const student of created) expect(student.phone ?? "", `${student.nom}`).toBe("");
      mesures["telephones-enregistres"] = created.map((student) => ({ nom: student.nom, telephone: student.phone ?? "" }));

      await report.getByRole("button", { name: "Ouvrir « Élèves à placer » (1)" }).click();
      const toPlace = page.getByRole("dialog", { name: "Élèves à placer" });
      await expect(toPlace).toContainText("Fichier : 1ère Sciences", { timeout: 30_000 });
      await shoot(page, "6-eleves-a-placer", MAIN_ANCIEN);
      await toPlace.getByRole("button", { name: "Fermer la liste des élèves à placer" }).first().click();
      await shoot(page, "7-liste-eleves-a-placer", MAIN_ANCIEN);

      // Modèle : rendu fidèle du contenu du fichier téléchargé (les 2 feuilles visibles).
      const classesSheet = await readXlsxBytes(new Uint8Array(await readFile(await download.path() as string)), CLASSES_SHEET_NAME);
      const table = (cells: unknown[][]) => `<table>${cells.map((row, index) => `<tr><th>${index + 1}</th>${row.map((cell) => `<td>${String(cell ?? "").replace(/</g, "&lt;")}</td>`).join("")}</tr>`).join("")}</table>`;
      const page2 = await context.newPage();
      await page2.setContent(`<html><body style="font-family:Calibri,Arial,sans-serif;margin:16px"><h2>modele-eleves-acadea.xlsx — feuille « Élèves » (titres, listes à choisir)</h2>${table(template.rows)}<h2>Feuille « Classes de l'école » (faite par Acadéa au téléchargement)</h2>${table(classesSheet.rows)}<style>table{border-collapse:collapse;margin-bottom:16px}td,th{border:1px solid #ccc;padding:4px 8px;font-size:13px}tr:first-child td{background:#14213d;color:#fff;font-weight:bold}</style></body></html>`);
      for (const [width, height] of MAIN) {
        await page2.setViewportSize({ width, height });
        await page2.screenshot({ path: `${OUT}/3-modele-excel-${width}x${height}.png`, fullPage: true });
      }
      await page2.close();
    } finally { await context.close(); }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 2));
    await f.cleanup();
  }
});

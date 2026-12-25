import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { expect, test } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// 24/12/2026 (Pacifique) : onglet Présence du Directeur de discipline. La classe est déjà le titre de la carte : plus de
// colonnes « Classe » ni « Option », « Sexe » à côté du nom, « Sous-classe » seulement si la carte en mélange ; la barre
// de défilement reste visible en bas de l'écran. Même chose dans le PDF. Page d'essai locale, données fictives.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");

const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/cartes-par-classe";
const TAILLES = [[320, 720], [390, 844], [844, 390], [1440, 900]] as const;
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const MERCREDI = new Date("2026-12-23T10:00:00");

test("Présence : une carte par classe, écran et PDF", async ({ browser }) => {
  test.setTimeout(300_000);
  await mkdir(OUT, { recursive: true });
  const mesures: Record<string, unknown> = {};
  for (const theme of ["clair", "sombre"]) for (const [width, height] of TAILLES) {
    const nom = `${width}x${height}-${theme}`;
    const context = await browser.newContext({ viewport: { width, height }, screen: { width, height }, colorScheme: theme === "sombre" ? "dark" : "light" });
    const page = await context.newPage();
    await page.clock.setFixedTime(MERCREDI);
    await page.route("**/*", (route) => ["127.0.0.1", "localhost"].includes(new URL(route.request().url()).hostname) || !route.request().url().startsWith("http") ? route.continue() : route.abort());
    await page.goto(`/e2e/fixtures/cartes-par-classe.html?theme=${theme}`);
    const cartes = page.locator("[data-attendance-class]");
    // 5ème Primaire : 2 élèves sans sous-classe, puis 10 de sous-classes fermées A et B = deux cartes (regroupement d'avant).
    await expect(cartes).toHaveCount(4);
    const matricules = await cartes.locator("tbody tr td:nth-child(2) span").allTextContents();
    expect(matricules, `${nom} : tous les élèves`).toHaveLength(36);
    expect(new Set(matricules).size, `${nom} : aucun élève en double`).toBe(36);
    for (let index = 0; index < 4; index += 1) {
      const carte = cartes.nth(index);
      await carte.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.waitForTimeout(400);
      const titre = (await carte.locator("h2").textContent())!;
      const melange = index === 3;
      const colonnes = await carte.locator("th").evaluateAll((cells) => cells.map((cell) => cell.firstChild?.textContent ?? ""));
      const barre = await carte.evaluate((el) => {
        const boite = el.querySelector<HTMLElement>(".overflow-x-auto")!;
        const rail = el.querySelector<HTMLElement>(".relief-barre")?.getBoundingClientRect();
        return { defile: boite.scrollWidth > boite.clientWidth + 1, visible: Boolean(rail && rail.height > 0 && rail.top >= 0 && rail.bottom <= window.innerHeight), debordePage: document.documentElement.scrollWidth - window.innerWidth };
      });
      mesures[`${nom}-carte${index + 1}-${titre}`] = { colonnes, barre };
      await page.screenshot({ path: join(OUT, `presence-${nom}-carte${index + 1}.png`) });
      expect(colonnes.slice(0, melange ? 4 : 3), `${nom} ${titre}`).toEqual(["N°", "Nom et post-nom", "Sexe", ...(melange ? ["Sous-classe"] : [])]);
      expect(JOURS, `${nom} ${titre}`).toContain(colonnes[melange ? 4 : 3]);
      expect(new Set(await carte.locator("tbody tr td:nth-child(3)").allTextContents()), `${nom} ${titre}`).toEqual(new Set(["Masculin", "Féminin"]));
      expect(barre.debordePage, `${nom} ${titre}`).toBeLessThanOrEqual(0);
      if (barre.defile) expect(barre.visible, `Barre de défilement ${nom} ${titre}`).toBe(true);
      // Téléphone vertical : tableau poussé jusqu'à « Sexe » (et « Sous-classe »), lisible en entier à côté du nom.
      if (width < 500) {
        await carte.locator(".overflow-x-auto").evaluate((el) => { el.scrollLeft = 150; });
        await page.waitForTimeout(200);
        await page.screenshot({ path: join(OUT, `presence-${nom}-carte${index + 1}-sexe.png`) });
      }
      // Tableau poussé vers la droite : les jours de la semaine restent lisibles jusqu'au dernier.
      if (barre.defile && index === 0) {
        await carte.locator(".overflow-x-auto").evaluate((el) => { el.scrollLeft = el.scrollWidth; });
        await page.waitForTimeout(200);
        await page.screenshot({ path: join(OUT, `presence-${nom}-carte1-a-droite.png`) });
      }
    }
    if (width === 1440 && theme === "clair") {
      await page.getByRole("button", { name: "PDF" }).first().click();
      await expect(page.locator("[data-pdf-download]")).toHaveAttribute("href", /^blob:/, { timeout: 90_000 });
      const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector<HTMLAnchorElement>("[data-pdf-download]")!.href)).arrayBuffer())));
      const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, standardFontDataUrl: `${resolve("node_modules/pdfjs-dist/standard_fonts")}/` }).promise;
      let texte = "";
      for (let numero = 1; numero <= pdf.numPages; numero += 1) {
        const feuille = await pdf.getPage(numero);
        texte += ` ${(await feuille.getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ")}`;
        const viewport = feuille.getViewport({ scale: 1.5 });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await feuille.render({ canvasContext: canvas.getContext("2d") as never, viewport, canvas: canvas as never }).promise;
        await writeFile(join(OUT, `pdf-presence-page-${numero}.png`), canvas.toBuffer("image/png"));
      }
      mesures.pdf = { pages: pdf.numPages, sexe: (texte.match(/Masculin|Féminin/g) ?? []).length };
      expect((texte.match(/Masculin|Féminin/g) ?? []).length).toBe(36);
    }
    await context.close();
  }
  await writeFile(join(OUT, "mesures.json"), JSON.stringify(mesures, null, 2));
});

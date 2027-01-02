import { mkdir } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { parcourirRangee } from "./support/rangeeBoutons";

// « PDF » n'est plus figé à droite (Pacifique, 30/12/2026) : il défile dans la même rangée que Générer, Vérifier, Valider, Publier
// et les filtres. Écrans réels, données fictives, sans émulateur. Photos au début, au milieu et à la fin de la rangée.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
test.use({ actionTimeout: 15_000 });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/rangee-horaires";
const TAILLES = [[320, 720], [360, 780], [390, 844], [1440, 900]] as const;

/** Les vrais fichiers sont gardés ; seuls le jeton de connexion et les réponses du serveur sont remplacés. */
async function connecter(page: Page) {
  for (const file of ["/src/modules/studies/hourBlocksClient.ts", "/src/services/staffLabels.ts"])
    await page.route((url) => url.pathname.endsWith(file), async (route) => { const response = await route.fetch(); await route.fulfill({ response, body: (await response.text()).replace(/await getCurrentFirebaseIdToken\(\)/g, '"essai"') }); });
  await page.route(/\/api\/[a-z-]+(\?.*)?$/, async (route) => {
    const action = (route.request().postDataJSON() as { action?: string } | null)?.action;
    if (action === "hour-blocks-list") return route.fulfill({ json: { blocks: [] } });
    if (action === "staff-labels") return route.fulfill({ json: { labels: {} } });
    if (action === "school-leave") return route.fulfill({ json: { today: "2027-01-06", canEdit: false, pauses: [], leaves: [] } });
    return route.fulfill({ json: {} });
  });
}
async function verifier(page: Page, nom: string, width: number, bar: Locator) {
  await expect(bar.locator(".pdf-export-button")).toBeVisible();
  await page.waitForTimeout(400);
  const vu = await parcourirRangee(bar);
  console.log(nom, width, JSON.stringify(vu));
  expect.soft(vu, `${nom} à ${width}`).toMatchObject({ jamaisEntiers: [], defauts: [], signe: true });
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${nom} à ${width} : la page ne déborde pas`).toBeLessThanOrEqual(0);
  for (const [place, part] of (vu.defile ? [["debut", 0], ["milieu", 0.5], ["fin", 1]] : [["entier", 0]]) as [string, number][]) {
    await bar.evaluate((node, x) => { node.scrollLeft = x; }, vu.fin * part);
    await page.screenshot({ path: `${OUT}/${nom}-${width}-${place}.png` });
  }
  await bar.evaluate((node) => { node.scrollLeft = 0; });
  return vu;
}

test("Horaires : chaque bouton de la rangée se voit en entier, aucun n'en cache un autre", async ({ page }) => {
  test.setTimeout(180_000);
  await mkdir(OUT, { recursive: true });
  await connecter(page);
  for (const [width, height] of TAILLES) {
    await page.setViewportSize({ width, height });
    await page.goto("/e2e/fixtures/horaire-publie-changement.html?ecran=horaire");
    const vu = await verifier(page, "horaires", width, page.locator("[data-button-bar]").filter({ has: page.locator(".pdf-export-button") }));
    expect(vu.boutons).toEqual(["Mode d’affichage", "Filtrer l’horaire", "PDF"]);
    // 31/12/2026 : les étapes ont leur place à elles ; ces trois éléments tiennent, ou défilent avec un nom de classe long.
    if (width >= 640) continue;
    // Au clavier, « PDF », dernier de la rangée, est montré en entier.
    const bar = page.locator("[data-button-bar]").filter({ has: page.locator(".pdf-export-button") });
    await bar.getByLabel("Filtrer l’horaire").press("Tab");
    expect.soft(await bar.evaluate((node) => { const cadre = node.getBoundingClientRect(), box = document.activeElement!.getBoundingClientRect(); return [document.activeElement!.textContent?.trim(), box.left >= cadre.left - 1 && box.right <= cadre.right + 1]; }), `clavier à ${width}`).toEqual(["PDF", true]);
  }
});

test("autres rangées finies par « PDF » : fiche de cotes, statistiques des élèves", async ({ page }) => {
  test.setTimeout(180_000);
  await mkdir(OUT, { recursive: true });
  await connecter(page);
  for (const ecran of ["cotes", "statistiques"]) for (const [width, height] of TAILLES) {
    await page.setViewportSize({ width, height });
    await page.goto(`/e2e/fixtures/rangees-pdf.html?ecran=${ecran}`);
    // Une classe précise choisie : la rangée des statistiques est alors à sa plus grande largeur.
    if (ecran === "statistiques") await page.getByLabel("Type de filtre").selectOption("class");
    const bouton = page.locator(".pdf-export-button").locator("visible=true").first();
    await verifier(page, ecran, width, page.locator("[data-button-bar]").filter({ has: bouton }).last());
  }
});

import { expect, test, type Page } from "@playwright/test";

// Horaire VRAIMENT généré (Pacifique, 01/01/2027) : école fictive de 14 classes et 376 heures, écran réel, aucune faute au contrôle écrit à part.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
test.use({ actionTimeout: 15_000 });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/horaire-genere";

async function connecter(page: Page) {
  const patch = (file: string, change: (body: string) => string) => page.route((url) => url.pathname.endsWith(file), async (route) => { const response = await route.fetch({ timeout: 90_000 }); await route.fulfill({ response, body: change(await response.text()) }); });
  for (const file of ["/src/modules/studies/hourBlocksClient.ts", "/src/services/provisioning.ts", "/src/services/staffLabels.ts"]) await patch(file, (body) => body.replace(/await getCurrentFirebaseIdToken\(\)/g, '"essai"'));
  await patch("/src/modules/leave/useSchoolLeave.ts", (body) => body.replace(/!canUseFirestoreData\(\)/g, "false"));
  await page.route(/\/api\/[a-z-]+(\?.*)?$/, async (route) => {
    const action = String(((route.request().postDataJSON() ?? {}) as Record<string, unknown>).action ?? "");
    if (action === "school-leave") return route.fulfill({ json: { today: "2027-01-06", canEdit: false, pauses: [], leaves: [] } });
    if (action === "hour-blocks-list") return route.fulfill({ json: { blocks: [] } });
    if (action === "staff-labels") return route.fulfill({ json: { labels: { d: { name: "Marie Kasongo", functionLabel: "Directrice des études" } } } });
    return route.fulfill({ json: {} });
  });
}

for (const [width, height, theme] of [[320, 720, "clair"], [320, 720, "sombre"], [390, 844, "clair"], [1440, 900, "clair"]] as const) {
  test(`horaire généré d'une école réaliste, ${width} ${theme}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await connecter(page);
    await page.goto(`/e2e/fixtures/horaire-genere.html?theme=${theme}`);
    await expect(page.getByLabel("Filtrer l’horaire")).toBeVisible({ timeout: 90_000 });
    const vu = await page.evaluate(() => { const w = window as unknown as { __fautes: string[]; __cours: number; __duree: number }; return { fautes: w.__fautes, cours: w.__cours, duree: w.__duree }; });
    console.log(`durée dans le navigateur, ${width} ${theme} : ${vu.duree} ms`);
    expect(vu.cours).toBe(376);
    // Une récréation au milieu d'un bloc est permise (décision de Pacifique, 01/01/2027) ; rien d'autre ne l'est.
    expect(vu.fautes.filter((item) => !item.startsWith("bloc coupé par la récréation"))).toEqual([]);
    for (const [mode, choix, nom] of [["class", "7ème CTEB", "classe-matin"], ["class", "4ème Humanité", "classe-apres-midi-samedi"], ["class", "1ère Primaire", "classe-primaire"], ["teacher", "", "enseignant-partage"]] as const) {
      await page.getByLabel("Mode d’affichage").selectOption(mode);
      const filtre = page.getByLabel("Filtrer l’horaire");
      if (choix) await filtre.selectOption({ label: choix }); else await filtre.selectOption("prof-math-0-0");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/${nom}-${width}-${theme}.png`, fullPage: true });
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${nom} à ${width} : la page ne déborde pas`).toBeLessThanOrEqual(0);
      expect.soft(await page.evaluate(() => document.body.innerText), nom).not.toMatch(/undefined|\bnull\b|NaN|PUBLISHED|DRAFT|monday|prof-|m-7e/);
    }
  });
}

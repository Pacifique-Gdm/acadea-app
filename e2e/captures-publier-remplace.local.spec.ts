import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// Avant « Publier » (Pacifique, 30/12/2026) : l'écran dit quel horaire l'école suit, et ce qui le remplacera tout de suite.
// Écran réel, données fictives, sans émulateur : la version 7 est validée. « Non » n'envoie rien ; « Oui, remplacer » envoie une fois.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
test.use({ actionTimeout: 15_000 });
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/publier-remplace";
const TAILLES = [[320, 720], [360, 780], [1440, 900]] as const;

async function connecter(page: Page) {
  const envois: string[] = [];
  for (const file of ["/src/modules/studies/hourBlocksClient.ts", "/src/services/staffLabels.ts", "/src/modules/studies/timetableWorkflowClient.ts"])
    await page.route((url) => url.pathname.endsWith(file), async (route) => { const response = await route.fetch(); await route.fulfill({ response, body: (await response.text()).replace(/await getCurrentFirebaseIdToken\(\)/g, '"essai"') }); });
  await page.route(/\/api\/[a-z-]+(\?.*)?$/, async (route) => {
    const action = (route.request().postDataJSON() as { action?: string } | null)?.action ?? "";
    if (action === "hour-blocks-list") return route.fulfill({ json: { blocks: [] } });
    if (action === "staff-labels") return route.fulfill({ json: { labels: {} } });
    if (action === "school-leave") return route.fulfill({ json: { today: "2027-01-06", canEdit: false, pauses: [], leaves: [] } });
    if (action.startsWith("timetable")) envois.push(action);
    return route.fulfill({ json: {} });
  });
  return envois;
}
const texte = async (locator: ReturnType<Page["locator"]>) => (await locator.innerText()).replace(/\u00a0/g, " ").trim();

const CAS: { publie: string; ligne: string; question: string }[] = [
  // « groupe » et « ecole » se publient à une date depuis le 31/12/2026 : captures-horaires-onglets.local.spec.ts et l'essai plus bas.
  { publie: "sections", ligne: "L’école suit actuellement la version 5 (CTEB + Secondaire) et la version 6 (Primaire).", question: "L’école suit la version 5 (CTEB + Secondaire) et la version 6 (Primaire). Si vous publiez la version 7, elle les remplacera immédiatement pour toutes les classes concernées." },
  { publie: "section-suit-ecole", ligne: "L’école suit actuellement la version 5 (toute l’école).", question: "L’école suit la version 5 (toute l’école). Si vous publiez la version 7, elle la remplacera immédiatement pour toutes les classes concernées." },
  { publie: "aucun", ligne: "", question: "" },
];
for (const { publie, ligne, question } of CAS) test(`publier : ${publie}`, async ({ page }) => {
  test.setTimeout(150_000);
  await mkdir(OUT, { recursive: true });
  const envois = await connecter(page);
  for (const [width, height] of TAILLES) {
    await page.setViewportSize({ width, height });
    await page.goto(`/e2e/fixtures/horaire-publie-changement.html?ecran=horaire&publie=${publie}`);
    const annonce = page.locator("[data-published-now]"), bouton = (nom: string) => page.getByRole("button", { name: nom, exact: true });
    await page.getByRole("tab", { name: "En préparation" }).click({ timeout: 40_000 });
    // La publication immédiate garde sa protection : « Vérifier » d'abord.
    await expect(bouton("Vérifier")).toBeEnabled({ timeout: 40_000 });
    await expect(bouton("Publier")).toBeDisabled();
    if (ligne) expect(await texte(annonce)).toBe(ligne); else await expect(annonce).toHaveCount(0);
    await page.screenshot({ path: `${OUT}/${publie}-${width}-ecran.png` });
    await bouton("Vérifier").click();
    await bouton("Publier").click();
    const fenetre = page.getByRole("dialog", { name: /Publier cet horaire/ });
    await expect(fenetre).toBeVisible();
    const [non, oui] = question ? ["Non", "Oui, remplacer"] : ["Annuler", "Publier"];
    if (question) expect(await texte(fenetre.locator("[data-publish-replaces]"))).toBe(question); else await expect(fenetre.locator("[data-publish-replaces]")).toHaveCount(0);
    await expect(fenetre.getByText(/il ne peut pas attendre une date/)).toHaveCount(question ? 1 : 0);
    await page.waitForTimeout(400);
    const boites = await Promise.all([non, oui].map((nom) => fenetre.getByRole("button", { name: nom, exact: true }).boundingBox()));
    expect(Math.abs(boites[0]!.width - boites[1]!.width), "boutons de largeur égale").toBeLessThanOrEqual(1);
    for (const boite of boites) expect(boite!.x + boite!.width <= width && boite!.y + boite!.height <= height, "boutons entiers à l'écran").toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${OUT}/${publie}-${width}-confirmation.png` });
    await fenetre.getByRole("button", { name: non, exact: true }).click();
    await expect(fenetre).toHaveCount(0);
    expect(envois, `« ${non} » n'envoie rien`).toEqual([]);
  }
  await page.locator("button", { hasText: /^Publier$/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: question ? "Oui, remplacer" : "Publier", exact: true }).click();
  await expect.poll(() => envois).toEqual(["timetable-publish"]);
});

for (const publie of ["groupe", "ecole"]) test(`publier : ${publie}, jamais tout de suite quand un horaire du même choix est suivi`, async ({ page }) => {
  const envois = await connecter(page);
  await page.goto(`/e2e/fixtures/horaire-publie-changement.html?ecran=horaire&publie=${publie}`);
  await page.getByRole("tab", { name: "En préparation" }).click({ timeout: 40_000 });
  await page.getByRole("button", { name: "Vérifier", exact: true }).click();
  await expect(page.getByText("Horaire vérifié sans conflit")).toBeVisible();
  // Sans la date de l'école (congés pas encore lus), « Publier » attend : aucune publication immédiate possible.
  await expect(page.getByRole("button", { name: "Publier", exact: true })).toBeDisabled();
  await expect(page.locator("[data-publish-replaces]")).toHaveCount(0);
  expect(envois).toEqual([]);
});

test("horaires en cours de chargement : aucune version annoncée", async ({ page }) => {
  await connecter(page);
  await page.goto("/e2e/fixtures/horaire-publie-changement.html?ecran=horaire&publie=chargement");
  await expect(page.getByRole("heading", { name: "Horaires", exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(page.locator("[data-published-now]")).toHaveCount(0);
});

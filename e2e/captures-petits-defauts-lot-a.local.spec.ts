import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// 26/12/2026 — petits défauts, lot A : écrans réels, données fictives, l'essai répond à la place du serveur.
// 1. Menu du personnel : aucune famille ne descend après son premier affichage ; 2. titres des familles sans mot coupé ;
// 3. historique de paie : date en jj/mm/aaaa.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petits-defauts-lot-a";
const SIZES = [[320, 720], [390, 844], [1440, 900]] as const;
const STAFF = ["teacher", "study_director", "discipline_director", "pedagogical_advisor", "orientation_advisor"];
type Answer = "partagee" | "rien" | "echec";

const payment = { id: "p1", kind: "salary", schoolId: "ecole-essai", schoolYearId: "annee-essai", beneficiaryId: "b", beneficiaryName: "Compte fictif", jobTitle: "Enseignant", amount: 100, netPaid: 100, currency: "USD", paidAt: "2026-12-25", createdAt: "2026-12-25T09:00:00.000Z", periodMonth: 12, periodYear: 2026, reference: "SAL-0001", recoveries: [], recoveredAmount: 0, deduction: 0, cnss: 0, tax: 0 };

async function serve(page: Page, answer: Answer, delay: number) {
  await page.route("**/api/manage-financial-transaction", async (route) => {
    const { action } = route.request().postDataJSON() as { action: string };
    if (action === "list-payroll-history") return route.fulfill({ json: { payments: [payment], nextCursor: null } });
    if (action !== "fee-allocation.get-my-shares") return route.fulfill({ status: 503, json: { error: "Essai" } });
    await new Promise((resolve) => setTimeout(resolve, delay));
    await (answer === "echec" ? route.abort() : route.fulfill({ json: { operational: false, schoolId: "ecole-essai", rubricIds: answer === "partagee" ? ["r"] : [] } })).catch(() => undefined);
  });
}
const open = (page: Page, query: string) => page.goto(`/e2e/fixtures/menu-familles-roles.html?connecte=1&${query}`);
const tab = (page: Page, name: string) => page.locator("nav").getByRole("button", { name, exact: true }).first();
const families = (page: Page) => page.locator("[data-menu-family]");
const money = (page: Page) => page.locator('[data-menu-family="argent"]');
/** Position de chaque famille par rapport au début de la liste. */
const places = (page: Page) => families(page).evaluateAll((items) => { const top = items[0]!.getBoundingClientRect().top; return items.map((item) => [item.getAttribute("data-menu-family"), Math.round(item.getBoundingClientRect().top - top)]); });
/** Mots des titres de famille écrits sur deux lignes, ou qui sortent de leur place. */
const brokenWords = (page: Page) => page.locator('[id^="menu-famille-"]:not([id*="outils"])').evaluateAll((titles) => titles.flatMap((title) => {
  const node = title.firstChild!, text = node.textContent ?? "", limit = title.parentElement!.getBoundingClientRect().right + 1;
  return [...text.matchAll(/\S+/g)].filter((word) => {
    const range = document.createRange(); range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
    const rects = [...range.getClientRects()];
    return new Set(rects.map((rect) => Math.round(rect.top))).size > 1 || rects.some((rect) => rect.right > limit);
  }).map((word) => word[0]);
}));

test.beforeAll(() => mkdir(OUT, { recursive: true }));

for (const role of STAFF) for (const [width, height] of SIZES) test(`Menu stable et mots entiers, ${role}, ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await serve(page, "partagee", 1_500);
  await open(page, `role=${role}`);
  await tab(page, "Menu").click();
  // La réponse n'est pas arrivée : rien n'est montré à moitié, puis toutes les familles arrivent ensemble.
  await expect(families(page).first()).toBeVisible();
  await expect(money(page)).toBeVisible();
  const first = await places(page);
  await page.waitForTimeout(1_500);
  expect(await places(page)).toEqual(first);
  expect(await brokenWords(page)).toEqual([]);
  await page.screenshot({ path: `${OUT}/menu-${role}-${width}.png` });
});

test("Réponse trop lente : le Menu s'affiche sans la Répartition, rien ne bouge, elle est là à l'ouverture suivante", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await serve(page, "partagee", 6_000);
  await open(page, "role=study_director");
  await tab(page, "Menu").click();
  await expect(families(page).first()).toBeVisible({ timeout: 5_000 });
  await expect(money(page)).toHaveCount(0);
  const first = await places(page);
  await page.waitForTimeout(6_000);
  expect(await places(page)).toEqual(first);
  await page.locator("nav").getByRole("button").first().click();
  await tab(page, "Menu").click();
  await expect(money(page)).toBeVisible();
});

for (const answer of ["rien", "echec"] as const) test(`Réponse « ${answer} » : Menu affiché, Répartition montrée à personne`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await serve(page, answer, 300);
  await open(page, "role=teacher");
  await tab(page, "Menu").click();
  await expect(families(page).first()).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(money(page)).toHaveCount(0);
});

for (const [width, height] of SIZES) test(`Coordination et historique de paie, ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await serve(page, "rien", 0);
  await open(page, "role=coordination_admin");
  await expect(families(page).first()).toBeVisible();
  expect(await brokenWords(page)).toEqual([]);
  await page.screenshot({ path: `${OUT}/menu-coordination-${width}.png` });
  await open(page, "ecran=paie");
  await expect(page.getByText("Date : 25/12/2026")).toBeVisible();
  await expect(page.getByText("2026-12-25")).toHaveCount(0);
  await page.screenshot({ path: `${OUT}/historique-paie-${width}.png` });
});

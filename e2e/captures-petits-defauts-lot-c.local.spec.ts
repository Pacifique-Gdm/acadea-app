import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// 26/12/2026 — petits défauts, lot C : écrans réels de paie, données fictives, l'essai répond à la place du serveur.
// 1. Dates affichées en jj/mm/aaaa ; 2. historique de paie au téléphone : boutons sous le texte, sur une ligne, à 50/50.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petits-defauts-lot-c";
const base = { schoolId: "ecole-essai", schoolYearId: "annee-essai", beneficiaryId: "b", beneficiaryName: "Compte fictif Essai", jobTitle: "Enseignant", currency: "USD", paidAt: "2026-12-25", createdAt: "2026-12-25T09:00:00.000Z", recoveries: [], recoveredAmount: 0, deduction: 0, cnss: 0, tax: 0 };
const salary = { ...base, id: "p1", kind: "salary", amount: 100, netPaid: 100, periodMonth: 12, periodYear: 2026, reference: "SAL-0001" };
const advance = { ...base, id: "a1", kind: "advance", amount: 40, netPaid: 40, paidAt: "2026-12-10", reference: "AVA-0001" };
const ANSWERS: Record<string, unknown> = {
  "list-payroll-history": { payments: [salary, { ...salary, id: "p2", kind: "bonus", reference: "PRI-0001" }], nextCursor: null },
  "list-personnel-payments": { payments: [salary, advance] },
  "list-payroll-personnel": { personnel: [{ id: "b", name: "Compte fictif Essai", jobTitle: "Enseignant", hasAccount: true }] },
  "list-payroll-advances": { advances: [advance] },
  "list-payroll-cash-balance": { schoolId: "ecole-essai", schoolYearId: "annee-essai", currency: "USD", availableCents: 50_000, receivedCents: 50_000, spentCents: 0 },
  "fee-allocation.spend-options": { operational: false, required: false, currency: "USD", rubrics: [] },
};

async function open(page: Page, ecran: string, width: number, height: number) {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.route("**/api/manage-financial-transaction", async (route) => {
    const answer = ANSWERS[(route.request().postDataJSON() as { action: string }).action];
    await route.fulfill(answer ? { json: answer } : { status: 503, json: { error: "Essai" } });
  });
  await page.goto(`/e2e/fixtures/menu-familles-roles.html?connecte=1&ecran=${ecran}`);
}
const noRawDate = (page: Page) => expect(page.getByText(/2026-12-\d\d/)).toHaveCount(0);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

for (const [width, height] of [[320, 720], [390, 844], [1440, 900]] as const) {
  test(`Historique de paie, ${width}`, async ({ page }) => {
    await open(page, "paie", width, height);
    const card = page.locator("article").first();
    await expect(card).toContainText("Date : 25/12/2026", { timeout: 20_000 });
    const text = (await card.locator(":scope > div").first().boundingBox())!;
    const [edit, pdf] = await card.getByRole("button").evaluateAll((buttons) => buttons.map((button) => { const box = button.getBoundingClientRect(); return { top: box.top, width: box.width, left: box.left }; }));
    expect(Math.abs(edit!.top - pdf!.top)).toBeLessThanOrEqual(1);
    if (width < 640) {
      expect(edit!.top).toBeGreaterThanOrEqual(text.y + text.height);
      expect(Math.abs(edit!.width - pdf!.width)).toBeLessThanOrEqual(1);
      expect(edit!.width + pdf!.width).toBeGreaterThan(text.width - 12);
    } else expect(edit!.left).toBeGreaterThanOrEqual(text.x + text.width);
    await noRawDate(page);
    await fits(page);
    await page.screenshot({ path: `${OUT}/historique-paie-${width}.png` });
  });
  test(`Paiements du personnel et avances, ${width}`, async ({ page }) => {
    await open(page, "paiements", width, height);
    await expect(page.getByText("Payé le 25/12/2026")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Payé le 10/12/2026")).toBeVisible();
    await noRawDate(page);
    await page.screenshot({ path: `${OUT}/paiements-personnel-${width}.png` });
    await open(page, "payer", width, height);
    await page.getByLabel("Bénéficiaire").selectOption("b", { timeout: 20_000 });
    const line = page.getByText("AVA-0001 — 10/12/2026 — solde");
    await expect(line).toBeVisible();
    await noRawDate(page);
    // Le champ de saisie garde sa date au format du navigateur.
    await expect(page.getByLabel("Date réelle du paiement")).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
    await line.scrollIntoViewIfNeeded();
    await fits(page);
    await page.screenshot({ path: `${OUT}/avances-${width}.png` });
  });
}

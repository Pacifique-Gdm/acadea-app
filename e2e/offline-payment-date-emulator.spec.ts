import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import gradingHandler from "../api/manage-teacher-grading.js";
import enrollmentHandler from "../api/provision-school-account.js";
import financialHandler from "../api/manage-financial-transaction.js";
import { readCashBalance } from "../api/_lib/cashBalance.js";
import { fixture as recipeFixture, type Handler } from "./support/emulatorRecipe";

// Lot « date de saisie hors ligne » (14/12/2026, oui de Pacifique, ARGENT) : essai au centime avec une VRAIE coupure
// de réseau. Saisie hors ligne le jour J (horloge simulée), envoi le lendemain : paidAt = J, un seul paiement, reçu
// unique, reste à payer et caisse justes au centime ; refus clairs (futur, hors année, plus de 30 jours) sans rien
// écrire, et paiement refusé jamais effacé de l'appareil. Captures 320 et 1366 dans l'artefact de l'essai.
test.skip(process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES", "Essai réservé aux émulateurs locaux demo-acadea.");

const DAY = 86_400_000;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test("paiement hors ligne : date de la saisie, refus clairs, jamais perdu (au centime)", async ({ browser }) => {
  test.setTimeout(300_000);
  const f = recipeFixture();
  const realNow = Date.now();
  const studentId = `${f.tag}-date-student`, feeId = `${f.tag}-date-fee`, classId = `${f.tag}-date-class`;
  let context: BrowserContext | undefined;
  try {
    await f.seed(["cashier"]);
    // Année ouverte avant-hier : une saisie d'il y a 3 jours est « hors année » ; celle d'il y a 26 h est dans l'année.
    await f.db.doc(`schoolYears/${f.year}`).update({ startsAt: isoDay(realNow - 2 * DAY), endsAt: isoDay(realNow + 200 * DAY) });
    await f.put(`classes/${classId}`, { id: classId, schoolId: f.school, schoolYearId: f.year, name: "7ème CTEB", section: "CTEB", active: true });
    await f.put(`students/${studentId}`, { id: studentId, schoolId: f.school, schoolYearId: f.year, classId, className: "7ème CTEB", section: "CTEB",
      status: "ACTIVE", nom: "DATE", postnom: "Hors", prenom: "Ligne", matricule: `${f.tag}-002`, sexe: "M", birthDate: "2013-01-01" });
    await f.put(`feeTypes/${feeId}`, { id: feeId, schoolId: f.school, schoolYearId: f.year, name: "Minerval date", amount: 1000, currency: "CDF", active: true });
    const cashBefore = await readCashBalance({ db: f.db, schoolId: f.school, schoolYearId: f.year, currency: "CDF", yearCurrency: "CDF" });
    const calls: Array<{ status: number; body: Record<string, unknown> }> = [];
    // Enveloppe d'observation : chaque réponse du serveur financier est notée (statut et demande), sans rien changer.
    const watch = (handler: Handler): Handler => async (req, res) => {
      const response = res as { statusCode?: number; end: (value: string) => unknown };
      let status = 200;
      const observed = Object.create(response, {
        statusCode: { set(value: number) { status = value; response.statusCode = value; }, get() { return status; } },
      });
      const out = await handler(req, observed);
      calls.push({ status, body: ((req as { body?: Record<string, unknown> }).body ?? {}) });
      return out;
    };
    const handlers = { "/api/manage-financial-transaction": watch(financialHandler as Handler),
      "/api/manage-teacher-grading": gradingHandler as Handler, "/api/provision-school-account": enrollmentHandler as Handler };
    const session = await f.session(browser, "cashier", handlers, { dropNextWriteResponse: false }, async (target) => {
      await target.clock.install({ time: realNow });
      await target.addInitScript(() => window.addEventListener("acadea:offline-context-ready", () => {
        (window as Window & { acadeaOfflineContextReady?: boolean }).acadeaOfflineContextReady = true;
      }));
    });
    context = session.context;
    const page = session.page;
    await page.setViewportSize({ width: 1366, height: 900 });
    await expect.poll(() => page.evaluate(() => Boolean((window as Window & { acadeaOfflineContextReady?: boolean }).acadeaOfflineContextReady)), { timeout: 60_000 }).toBe(true);

    // VRAIE coupure de réseau.
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await page.getByRole("button", { name: "Voir les opérations" }).click();
    const panel = page.getByRole("region", { name: "État des opérations hors connexion" });
    await expect(panel).toBeVisible();
    const capture = async (time: number, amount: string) => {
      await page.clock.setSystemTime(time);
      await panel.getByLabel("Élève", { exact: true }).selectOption(studentId);
      await panel.getByLabel("Type de frais").selectOption(feeId);
      await panel.getByLabel("Montant provisoire").fill(amount);
      await panel.getByRole("button", { name: "Enregistrer le brouillon local" }).click();
      await expect(panel.getByText("Brouillon local enregistré.", { exact: false })).toBeVisible();
    };
    const dayJ = realNow - 26 * 3_600_000;
    await capture(dayJ, "125,35");                    // jour J (hier) : doit être accepté avec paidAt = J
    await capture(realNow + 6 * 3_600_000, "10");     // futur (horloge avancée de 6 h, dans les 8 h du droit hors ligne) : refus
    await capture(realNow - 3 * DAY, "20");           // avant l'ouverture de l'année : refus
    await capture(realNow - 31 * DAY, "30");          // plus de 30 jours : jamais envoyé, refusé sur l'appareil
    await page.clock.setSystemTime(realNow);
    await page.evaluate(() => window.dispatchEvent(new Event("focus"))); // retour sur l'application : la liste est relue
    expect((await f.db.collection("payments").where("studentId", "==", studentId).get()).empty).toBe(true);
    await expect(panel.getByText("4 paiements en attente d'envoi")).toBeVisible();
    await expect(panel.getByText("3 paiements ne sont pas encore envoyés depuis hier : connectez-vous à Internet.")).toBeVisible();
    await shot(page, "1366-panneau-compteur-et-message-24h");
    await panel.getByRole("button", { name: "Fermer" }).click();
    await expect(page.getByRole("button", { name: "4 paiements en attente d'envoi" })).toBeVisible();
    await expect(page.getByText("3 paiements ne sont pas encore envoyés depuis hier", { exact: false })).toBeVisible();
    await shot(page, "1366-entete-compteur-et-message-24h");
    await page.setViewportSize({ width: 320, height: 760 });
    await expect(page.getByRole("button", { name: "4 paiements en attente d'envoi" })).toBeVisible();
    await noHorizontalOverflow(page);
    await shot(page, "320-entete-compteur-et-message-24h");
    // Les deux messages se ferment : ils ne cachent plus ni le compteur ni un bouton ; le compteur reste.
    await page.getByRole("button", { name: "Masquer", exact: true }).click();
    await page.getByRole("button", { name: "Fermer ce message" }).click();
    await expect(page.getByText("3 paiements ne sont pas encore envoyés depuis hier", { exact: false })).toHaveCount(0);
    await page.getByRole("button", { name: "4 paiements en attente d'envoi" }).click({ trial: true });
    await shot(page, "320-messages-fermes-compteur-rouge");
    // Avertissement avant « Déconnexion » (existant), sans se déconnecter.
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await page.getByRole("button", { name: "Déconnexion", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("4 brouillons non envoyés");
    // 125,35 + 10 + 20 + 30 = 185,35 FC, au centime.
    await expect(dialog).toContainText(/4 paiements \(185,35\sFC\)/);
    await expect(dialog).toContainText("de l'argent reçu n'est pas encore dans la caisse d'Acadéa");
    await noHorizontalOverflow(page);
    // Barre du bas : aucun nom coupé à 320.
    expect(await page.locator(".mobile-bottom-navigation__label").evaluateAll((labels) =>
      labels.filter((label) => label.scrollWidth > label.clientWidth).map((label) => label.textContent))).toEqual([]);
    expect(await page.locator("[data-install-label]").evaluateAll((labels) =>
      labels.filter((label) => (label.firstElementChild as HTMLElement).offsetWidth > label.clientWidth).length)).toBe(0);
    await shot(page, "320-avertissement-deconnexion");
    await page.setViewportSize({ width: 1366, height: 900 });
    await shot(page, "1366-avertissement-deconnexion");
    await dialog.getByRole("button", { name: "Voir les brouillons" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByText("4 paiements en attente d'envoi")).toBeVisible();
    await panel.getByRole("button", { name: "Fermer" }).click();
    await page.keyboard.press("Escape");

    // Retour du réseau le lendemain : envoi automatique.
    await context.setOffline(false);
    await expect.poll(async () => (await f.db.collection("payments").where("studentId", "==", studentId).get()).size, { timeout: 60_000 }).toBe(1);
    await expect.poll(() => calls.filter((call) => call.body.action === "create-payment" && call.status === 409).length, { timeout: 60_000 }).toBe(2);
    const payment = (await f.db.collection("payments").where("studentId", "==", studentId).get()).docs[0].data();
    const sent = calls.find((call) => call.body.action === "create-payment" && call.status === 200)!;
    expect(payment).toMatchObject({ amount: 125.35, currency: "CDF", paidAt: isoDay(dayJ), offlineProposal: true, proposedAt: sent.body.proposedAt });
    expect(payment.createdAt.slice(0, 10)).toBe(isoDay(Date.now()));
    expect(calls.filter((call) => call.body.action === "create-payment").map((call) => call.body.amount).sort()).toEqual([10, 125.35, 20]);
    // Reste à payer au centime : 1 000,00 − 125,35 = 874,65.
    const paidMinor = (await f.db.collection("payments").where("studentId", "==", studentId).get()).docs.reduce((sum, row) => sum + Math.round(row.data().amount * 100), 0);
    expect(100_000 - paidMinor).toBe(87_465);
    // Numéro REC unique dans l'école.
    const receipts = (await f.db.collection("payments").where("schoolId", "==", f.school).get()).docs.map((row) => row.data().receiptNumber);
    expect(new Set(receipts).size).toBe(receipts.length);
    expect(payment.receiptNumber).toMatch(/^REC-\d{4}-\d{4}$/);
    // Caisse : +125,35 FC exactement.
    const cashAfter = await readCashBalance({ db: f.db, schoolId: f.school, schoolYearId: f.year, currency: "CDF", yearCurrency: "CDF" });
    expect(cashAfter.availableCents - cashBefore.availableCents).toBe(12_535);
    // L'horloge simulée avance pendant la saisie : même heure à moins d'une minute, jamais l'heure d'envoi.
    const capturedLag = Date.parse(String(sent.body.proposedAt)) - dayJ;
    expect(capturedLag).toBeGreaterThanOrEqual(0);
    expect(capturedLag).toBeLessThan(60_000);
    expect((await f.db.collection("payments").where("studentId", "==", studentId).get()).size).toBe(1);

    // Les trois paiements refusés restent sur l'appareil, avec le message simple, sans bouton d'abandon.
    await page.getByRole("button", { name: "Voir les opérations" }).first().click().catch(async () => {
      await page.getByRole("button", { name: /en attente d'envoi/ }).click();
    });
    await expect(panel.getByText("Ce paiement n'a pas été enregistré", { exact: false })).toHaveCount(3);
    await expect(panel.getByText("Montrez-le à l'Administrateur", { exact: false })).toHaveCount(3);
    await expect(panel.getByText("dans le futur", { exact: false })).toHaveCount(1);
    await expect(panel.getByText("en dehors de l'année scolaire", { exact: false })).toHaveCount(1);
    await expect(panel.getByText("dans les 30 jours", { exact: false })).toHaveCount(1);
    await expect(panel.getByRole("button", { name: "Abandonner après vérification" })).toHaveCount(0);
    await shot(page, "1366-paiements-refuses-gardes");
    await page.setViewportSize({ width: 320, height: 760 });
    await noHorizontalOverflow(page);
    await shot(page, "320-paiements-refuses-gardes");
    await page.setViewportSize({ width: 1366, height: 900 });
    await panel.getByRole("button", { name: "Fermer" }).click();

    // Reçu : « Saisi hors ligne le … à … » (copie du contenu du PDF au moment de sa fabrication).
    await page.evaluate(() => {
      const store = window as Window & { acadeaReceiptHtml?: string };
      new MutationObserver(() => {
        const element = document.querySelector<HTMLElement>(".acadea-pdf");
        if (element?.textContent?.includes("Reçu")) store.acadeaReceiptHtml = element.outerHTML;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole("button", { name: "Contrôle", exact: true }).last().click();
    await page.getByRole("button", { name: "Historique", exact: true }).click();
    await page.getByTitle("Voir le reçu PDF").first().click();
    const receiptHtml = await expect.poll(() => page.evaluate(() => (window as Window & { acadeaReceiptHtml?: string }).acadeaReceiptHtml ?? ""), { timeout: 30_000 })
      .toContain("Saisi hors ligne le").then(() => page.evaluate(() => (window as Window & { acadeaReceiptHtml?: string }).acadeaReceiptHtml ?? ""));
    expect(receiptHtml).toContain(payment.receiptNumber);
    const receiptPage = await context.newPage();
    for (const width of [1366, 320]) {
      await receiptPage.setViewportSize({ width, height: 1000 });
      await receiptPage.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0">${receiptHtml.replace('style="position: absolute; left: 0px; top: 0px; z-index: -1; pointer-events: none;"', "")}</body>`);
      await receiptPage.screenshot({ path: test.info().outputPath(`${width}-recu-saisi-hors-ligne.png`), fullPage: true });
    }
    await receiptPage.close();
    console.info(`[essai-centime] paidAt=${payment.paidAt} proposedAt=${payment.proposedAt} createdAt=${payment.createdAt} amount=${payment.amount} reste=${(100_000 - paidMinor) / 100} recu=${payment.receiptNumber} caisse+=${(cashAfter.availableCents - cashBefore.availableCents) / 100}`);
  } finally {
    await context?.close();
    await f.cleanup();
  }
});

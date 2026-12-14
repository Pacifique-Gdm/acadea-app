import { readFileSync, mkdirSync } from "node:fs";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import gradingHandler from "../api/manage-teacher-grading.js";
import enrollmentHandler from "../api/provision-school-account.js";
import financialHandler from "../api/manage-financial-transaction.js";
import { readCashBalance } from "../api/_lib/cashBalance.js";

// Lot « date de saisie hors ligne » (14/12/2026, oui de Pacifique, ARGENT) : essai au centime avec une VRAIE coupure
// de réseau. Saisie hors ligne le jour J (horloge simulée), envoi le lendemain : paidAt = J, un seul paiement, reçu
// unique, reste à payer et caisse justes au centime ; refus clairs (futur, hors année, plus de 30 jours) sans rien
// écrire, et paiement refusé jamais effacé de l'appareil.
const origin = "http://127.0.0.1:4173";
const local = process.env.ACADEA_E2E_LOCAL_EMULATORS === "YES";
test.skip(!local, "Essai réservé aux émulateurs locaux demo-acadea.");
if (local && (process.env.VITE_FIREBASE_PROJECT_ID !== "demo-acadea" || process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080"
  || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" || process.env.ACADEA_E2E_BASE_URL !== origin
  || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) {
  throw new Error("Émulateurs demo-acadea exclusivement requis.");
}
const fixture = local ? JSON.parse(readFileSync("test-results/offline-staging-fixture.json", "utf8")) as {
  projectId: string; tag: string; ids: Record<string, string>; users: Record<string, { uid: string; email: string }>;
} : null;
const db = local ? getFirestore(getApps()[0] ?? initializeApp({ projectId: "demo-acadea" })) : null;
const captures = process.env.ACADEA_CAPTURES_DIR ?? "";

type ApiHandler = (request: unknown, response: unknown) => Promise<void>;
const handlers: Record<string, ApiHandler> = {
  "/api/manage-teacher-grading": gradingHandler,
  "/api/provision-school-account": enrollmentHandler,
  "/api/manage-financial-transaction": financialHandler,
};
async function invoke(handler: ApiHandler, method: string, headers: Record<string, string>, body: unknown) {
  let status = 200, payload: unknown = null;
  const response = {
    status(value: number) { status = value; return this; }, json(value: unknown) { payload = value; return this; },
    setHeader() { return this; }, end(value: string) { payload = JSON.parse(value); return this; },
    set statusCode(value: number) { status = value; },
  };
  await handler({ method, headers, body }, response);
  return { status, payload: payload as Record<string, unknown> };
}

const DAY = 86_400_000;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
async function shot(page: Page, name: string) {
  if (!captures) return;
  mkdirSync(captures, { recursive: true });
  await page.screenshot({ path: `${captures}/${name}.png` });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test("paiement hors ligne : date de la saisie, refus clairs, jamais perdu (au centime)", async ({ browser }) => {
  test.setTimeout(300_000);
  const { tag, ids } = fixture!;
  const studentId = `${tag}-date-student`, feeId = `${tag}-date-fee`;
  const realNow = Date.now();
  // Année ouverte avant-hier : une saisie d'il y a 3 jours est « hors année » ; celle d'il y a 26 h est dans l'année.
  await db!.doc(`schoolYears/${ids.year}`).update({ startsAt: isoDay(realNow - 2 * DAY), endsAt: isoDay(realNow + 200 * DAY) });
  await db!.doc(`students/${studentId}`).create({ id: studentId, schoolId: ids.school, fixtureId: tag, schoolYearId: ids.year, classId: ids.class,
    className: "1ère Primaire", section: "Primaire", status: "ACTIVE", nom: "DATE", postnom: "Hors", prenom: "Ligne", matricule: `${tag}-002`, sexe: "M", birthDate: "2015-01-01" });
  await db!.doc(`feeTypes/${feeId}`).create({ id: feeId, schoolId: ids.school, fixtureId: tag, schoolYearId: ids.year, name: "Minerval date", amount: 1000, currency: "CDF", active: true });
  const cashBefore = await readCashBalance({ db: db!, schoolId: ids.school, schoolYearId: ids.year, currency: "CDF", yearCurrency: "CDF" });

  const context: BrowserContext = await browser.newContext({ baseURL: origin, serviceWorkers: "allow", viewport: { width: 1366, height: 900 } });
  const calls: Array<{ status: number; body: Record<string, unknown> }> = [];
  await context.route("**/api/**", async (route) => {
    const handler = handlers[new URL(route.request().url()).pathname];
    if (!handler) return route.fulfill({ status: 404, body: "API E2E absente" });
    const body = (route.request().postData() ? route.request().postDataJSON() : {}) as Record<string, unknown>;
    const outcome = await invoke(handler, route.request().method(), route.request().headers(), body);
    calls.push({ status: outcome.status, body });
    return route.fulfill({ status: outcome.status, contentType: "application/json", body: JSON.stringify(outcome.payload) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.clock.install({ time: realNow });
  await page.addInitScript(() => window.addEventListener("acadea:offline-context-ready", () => {
    (window as Window & { acadeaOfflineContextReady?: boolean }).acadeaOfflineContextReady = true;
  }));
  try {
    await page.goto("/login");
    await page.getByPlaceholder("email@ecole.com").fill(fixture!.users.cashier.email);
    await page.getByPlaceholder("Votre mot de passe").fill(process.env.ACADEA_E2E_PASSWORD!);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await page.waitForURL((url) => url.pathname !== "/login");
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
    await capture(realNow + 2 * DAY, "10");           // futur : refus
    await capture(realNow - 3 * DAY, "20");           // avant l'ouverture de l'année : refus
    await capture(realNow - 31 * DAY, "30");          // plus de 30 jours : jamais envoyé, refusé sur l'appareil
    await page.clock.setSystemTime(realNow);
    expect((await db!.collection("payments").where("studentId", "==", studentId).get()).empty).toBe(true);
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
    // Avertissement avant « Déconnexion » (existant), sans se déconnecter.
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await page.getByRole("button", { name: "Déconnexion", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("4 brouillons non envoyés");
    await shot(page, "320-avertissement-deconnexion");
    await page.setViewportSize({ width: 1366, height: 900 });
    await shot(page, "1366-avertissement-deconnexion");
    await dialog.getByRole("button", { name: "Rester connecté" }).click();
    await page.keyboard.press("Escape");

    // Retour du réseau le lendemain : envoi automatique.
    await context.setOffline(false);
    await expect.poll(async () => (await db!.collection("payments").where("studentId", "==", studentId).get()).size, { timeout: 60_000 }).toBe(1);
    await expect.poll(() => calls.filter((call) => call.body.action === "create-payment" && call.status === 409).length, { timeout: 60_000 }).toBe(2);
    const payment = (await db!.collection("payments").where("studentId", "==", studentId).get()).docs[0].data();
    const sent = calls.find((call) => call.body.action === "create-payment" && call.status === 200)!;
    expect(payment).toMatchObject({ amount: 125.35, currency: "CDF", paidAt: isoDay(dayJ), offlineProposal: true, proposedAt: new Date(dayJ).toISOString() });
    expect(payment.createdAt.slice(0, 10)).toBe(isoDay(Date.now()));
    expect(calls.filter((call) => call.body.action === "create-payment").map((call) => call.body.amount).sort()).toEqual([10, 125.35, 20]);
    // Reste à payer au centime : 1 000,00 − 125,35 = 874,65.
    const paidMinor = (await db!.collection("payments").where("studentId", "==", studentId).get()).docs.reduce((sum, row) => sum + Math.round(row.data().amount * 100), 0);
    expect(100_000 - paidMinor).toBe(87_465);
    // Numéro REC unique dans l'école.
    const receipts = (await db!.collection("payments").where("schoolId", "==", ids.school).get()).docs.map((row) => row.data().receiptNumber);
    expect(new Set(receipts).size).toBe(receipts.length);
    expect(payment.receiptNumber).toMatch(/^REC-\d{4}-\d{4}$/);
    // Caisse : +125,35 FC exactement.
    const cashAfter = await readCashBalance({ db: db!, schoolId: ids.school, schoolYearId: ids.year, currency: "CDF", yearCurrency: "CDF" });
    expect(cashAfter.availableCents - cashBefore.availableCents).toBe(12_535);
    expect(sent.body.proposedAt).toBe(new Date(dayJ).toISOString());
    expect((await db!.collection("payments").where("studentId", "==", studentId).get()).size).toBe(1);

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
    await page.getByTitle("Voir le reçu PDF").first().click();
    const receiptHtml = await expect.poll(() => page.evaluate(() => (window as Window & { acadeaReceiptHtml?: string }).acadeaReceiptHtml ?? ""), { timeout: 30_000 })
      .toContain("Saisi hors ligne le").then(() => page.evaluate(() => (window as Window & { acadeaReceiptHtml?: string }).acadeaReceiptHtml ?? ""));
    expect(receiptHtml).toContain(payment.receiptNumber);
    const receiptPage = await context.newPage();
    for (const width of [1366, 320]) {
      await receiptPage.setViewportSize({ width, height: 1000 });
      await receiptPage.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0">${receiptHtml.replace('style="position: absolute; left: 0px; top: 0px; z-index: -1; pointer-events: none;"', "")}</body>`);
      if (captures) await receiptPage.screenshot({ path: `${captures}/${width}-recu-saisi-hors-ligne.png`, fullPage: true });
    }
    await receiptPage.close();
    console.info(`[essai-centime] paidAt=${payment.paidAt} proposedAt=${payment.proposedAt} createdAt=${payment.createdAt} amount=${payment.amount} reste=${(100_000 - paidMinor) / 100} recu=${payment.receiptNumber} caisse+=${(cashAfter.availableCents - cashBefore.availableCents) / 100}`);
  } finally { await context.close(); }
});

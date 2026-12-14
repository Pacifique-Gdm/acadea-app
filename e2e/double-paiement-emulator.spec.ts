import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import gradingHandler from "../api/manage-teacher-grading.js";
import enrollmentHandler from "../api/provision-school-account.js";
import financialHandler from "../api/manage-financial-transaction.js";
import { readCashBalance } from "../api/_lib/cashBalance.js";
import { fixture as recipeFixture, invoke, type Handler } from "./support/emulatorRecipe";

// Garde-fou du double paiement (14/12/2026, demande de Pacifique, ARGENT) : essai au centime. Connexion coupée pendant
// un paiement en ligne, (a) après l'enregistrement puis ressaisie hors ligne, (b) avant l'enregistrement, (c) avec
// rechargement de la page entre les deux : toujours UN SEUL paiement, UN SEUL reçu REC, caisse et reste justes.
// Puis le compteur du haut : en attente en orange, refusés en rouge. Captures 320 et 1366 dans l'artefact.
test.skip(process.env.ACADEA_E2E_LOCAL_EMULATORS !== "YES", "Essai réservé aux émulateurs locaux demo-acadea.");

const DAY = 86_400_000;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
type Cut = "avant" | "après" | null;

async function shots(page: Page, name: string) {
  for (const width of [320, 1366]) {
    await page.setViewportSize({ width, height: width === 320 ? 760 : 900 });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`${width}-${name}.png`) });
  }
}

test("double paiement : coupure avant ou après l'enregistrement, rechargement, un seul paiement au centime", async ({ browser }) => {
  test.setTimeout(400_000);
  const f = recipeFixture();
  const now = Date.now();
  const classId = `${f.tag}-dp-class`, feeId = `${f.tag}-dp-fee`;
  const ids = { a: `${f.tag}-dp-a`, b: `${f.tag}-dp-b`, c: `${f.tag}-dp-c`, d: `${f.tag}-dp-d` };
  const names = { a: "ALPHA", b: "BETA", c: "GAMMA", d: "DELTA" };
  let context: BrowserContext | undefined;
  try {
    await f.seed(["cashier"]);
    await f.db.doc(`schoolYears/${f.year}`).update({ startsAt: isoDay(now - 30 * DAY), endsAt: isoDay(now + 200 * DAY) });
    await f.put(`classes/${classId}`, { id: classId, schoolId: f.school, schoolYearId: f.year, name: "7ème CTEB", section: "CTEB", active: true });
    for (const key of ["a", "b", "c", "d"] as const) await f.put(`students/${ids[key]}`, { id: ids[key], schoolId: f.school, schoolYearId: f.year, classId,
      className: "7ème CTEB", section: "CTEB", status: "ACTIVE", nom: names[key], postnom: "FICTIF", prenom: "Test", matricule: `${f.tag}-${key}`, sexe: "M", birthDate: "2013-01-01" });
    await f.put(`feeTypes/${feeId}`, { id: feeId, schoolId: f.school, schoolYearId: f.year, name: "Minerval fictif", amount: 1000, currency: "CDF", active: true });
    const cash = () => readCashBalance({ db: f.db, schoolId: f.school, schoolYearId: f.year, currency: "CDF", yearCurrency: "CDF" });
    const payments = async (studentId: string) => (await f.db.collection("payments").where("studentId", "==", studentId).get()).docs.map((row) => row.data());
    const cashBefore = await cash();
    const handlers = { "/api/manage-financial-transaction": financialHandler as Handler,
      "/api/manage-teacher-grading": gradingHandler as Handler, "/api/provision-school-account": enrollmentHandler as Handler };
    const session = await f.session(browser, "cashier", handlers, { dropNextWriteResponse: false }, async (target) => {
      await target.addInitScript(() => window.addEventListener("acadea:offline-context-ready", () => {
        (window as Window & { acadeaOfflineContextReady?: boolean }).acadeaOfflineContextReady = true;
      }));
    });
    context = session.context;
    const page = session.page;
    await page.setViewportSize({ width: 1366, height: 900 });
    const ready = () => expect.poll(() => page.evaluate(() => Boolean((window as Window & { acadeaOfflineContextReady?: boolean }).acadeaOfflineContextReady)), { timeout: 60_000 }).toBe(true);
    await ready();

    // Coupures : « après » = le serveur enregistre puis la réponse se perd ; « avant » = la demande n'arrive jamais.
    let cut: Cut = null;
    const sent: Record<string, unknown>[] = [];
    await page.route("**/api/manage-financial-transaction", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body?.action !== "create-payment") return route.fallback();
      sent.push(body);
      if (!cut) return route.fallback();
      if (cut === "après") {
        cut = "avant"; // la connexion reste coupée ensuite
        const result = await invoke(financialHandler as Handler, route.request().headers().authorization || "", body);
        expect(result.status).toBe(200);
      }
      return route.abort("connectionreset");
    });
    const numbers = (studentId: string) => new Set(sent.filter((body) => body.studentId === studentId).map((body) => body.clientRequestId));
    const form = page.getByRole("dialog", { name: "Enregistrer", exact: true });
    const openForm = async () => {
      await page.getByRole("button", { name: "Contrôle", exact: true }).last().click();
      await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await expect(form).toBeVisible();
    };
    const fill = async (key: keyof typeof names, amount: string) => {
      await form.getByPlaceholder("Rechercher par nom, postnom, prénom ou matricule").fill(names[key]);
      await form.getByRole("button", { name: new RegExp(`${names[key]} FICTIF Test`) }).click();
      await form.getByLabel("Type de frais", { exact: true }).selectOption(feeId);
      await form.getByPlaceholder("Montant", { exact: true }).fill(amount);
    };
    const save = () => form.getByRole("button", { name: "Enregistrer", exact: true }).click();
    const closeForm = async () => {
      await page.getByRole("button", { name: "Fermer Enregistrer" }).click();
      const discard = page.getByRole("button", { name: "Abandonner", exact: true });
      await discard.click({ timeout: 3_000 }).catch(() => undefined); // question posée seulement si une saisie reste à l'écran
      await expect(form).toHaveCount(0);
    };
    const uncertain = form.getByText("La connexion a coupé avant la réponse.", { exact: false });
    const panel = page.getByRole("region", { name: "État des opérations hors connexion" });
    const offlineEntry = async (studentId: string, amount: string) => {
      await panel.getByLabel("Élève", { exact: true }).selectOption(studentId);
      await panel.getByLabel("Type de frais").selectOption(feeId);
      await panel.getByLabel("Montant provisoire").fill(amount);
      await panel.getByRole("button", { name: "Enregistrer le brouillon local" }).click();
    };

    // (a) Réponse perdue APRÈS l'enregistrement, puis même saisie hors ligne.
    await openForm();
    await fill("a", "125.35");
    cut = "après";
    await save();
    await expect(uncertain).toBeVisible();
    expect(await payments(ids.a)).toHaveLength(1);
    const original = (await payments(ids.a))[0];
    await shots(page, "a-connexion-coupee-message");
    await page.setViewportSize({ width: 1366, height: 900 });
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await closeForm();
    await expect(page.getByRole("button", { name: "1 paiement en attente d'envoi" })).toBeVisible();
    await page.getByRole("button", { name: "Voir les opérations" }).first().click();
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("listitem").getByText("ALPHA FICTIF Test", { exact: false })).toBeVisible();
    await expect(panel.getByRole("listitem").getByText(/125,35/)).toBeVisible();
    await offlineEntry(ids.a, "125,35");
    await expect(panel.getByText("a déjà été envoyé et attend sa vérification", { exact: false })).toBeVisible();
    await panel.getByText("a déjà été envoyé et attend sa vérification", { exact: false }).scrollIntoViewIfNeeded();
    await shots(page, "a-ressaisie-hors-ligne-refusee");
    await page.setViewportSize({ width: 1366, height: 900 });
    expect(await payments(ids.a)).toHaveLength(1);
    cut = null;
    await context.setOffline(false);
    await expect(panel.getByText(`Vérifié et enregistré une seule fois : reçu ${original.receiptNumber as string}`)).toBeVisible({ timeout: 60_000 });
    expect(await payments(ids.a)).toEqual([original]);
    expect(numbers(ids.a).size).toBe(1);
    await panel.getByRole("listitem").first().scrollIntoViewIfNeeded();
    await shots(page, "a-verifie-un-seul-recu");
    await page.setViewportSize({ width: 1366, height: 900 });
    await panel.getByRole("button", { name: "Fermer" }).click();

    // (b) + (c) Coupure AVANT l'enregistrement, page rechargée, même saisie refaite en ligne : même numéro interne.
    await openForm();
    await fill("b", "40.10");
    cut = "avant";
    await save();
    await expect(uncertain).toBeVisible();
    expect(await payments(ids.b)).toHaveLength(0);
    await page.reload();
    await ready();
    await expect(page.getByRole("button", { name: "1 paiement en attente d'envoi" })).toBeVisible({ timeout: 30_000 });
    await openForm();
    await fill("b", "40.10");
    await save();
    await expect(uncertain).toBeVisible();
    cut = null;
    await save().catch(() => undefined); // la vérification automatique peut avoir déjà vidé la saisie
    await expect.poll(async () => (await payments(ids.b)).length, { timeout: 60_000 }).toBe(1);
    await expect(form.getByPlaceholder("Montant", { exact: true })).toHaveValue("");
    expect((await payments(ids.b))[0]).toMatchObject({ amount: 40.1, currency: "CDF", paidAt: isoDay(Date.now()) });
    expect(numbers(ids.b).size).toBe(1);

    // (a) + (c) Réponse perdue APRÈS l'enregistrement, page rechargée : vérifié tout seul, puis ressaisie avertie.
    await fill("c", "75.05");
    cut = "après";
    await save();
    await expect(uncertain).toBeVisible();
    cut = null;
    await page.reload();
    await expect(page.getByText("Opérations synchronisées et confirmées par le serveur.")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: /en attente d'envoi/ })).toHaveCount(0);
    await ready();
    expect(await payments(ids.c)).toHaveLength(1);
    expect(numbers(ids.c).size).toBe(1);
    const receiptC = (await payments(ids.c))[0].receiptNumber as string;
    await openForm();
    await fill("c", "75.05");
    await save();
    await expect(form.getByText(`est déjà enregistré : reçu ${receiptC}`, { exact: false })).toBeVisible();
    expect(await payments(ids.c)).toHaveLength(1);
    await shots(page, "c-ressaisie-apres-verification");
    await page.setViewportSize({ width: 1366, height: 900 });
    await closeForm();

    // Au centime : 125,35 + 40,10 + 75,05 = 240,50 ; trois reçus différents ; restes à payer justes.
    const all = (await f.db.collection("payments").where("schoolId", "==", f.school).get()).docs.map((row) => row.data());
    expect(all).toHaveLength(3);
    expect(new Set(all.map((row) => row.receiptNumber)).size).toBe(3);
    for (const row of all) expect(row.receiptNumber).toMatch(/^REC-\d{4}-\d{4}$/);
    expect((await cash()).availableCents - cashBefore.availableCents).toBe(24_050);
    const rest = async (studentId: string) => 100_000 - (await payments(studentId)).reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
    expect([await rest(ids.a), await rest(ids.b), await rest(ids.c)]).toEqual([87_465, 95_990, 92_495]);

    // Compteur du haut : refusés en rouge, en attente en orange ; élève et montant dans la liste.
    await context.setOffline(true);
    await page.getByRole("button", { name: "Voir les opérations" }).first().click();
    await offlineEntry(ids.d, "2000");
    await expect(panel.getByText("Brouillon local enregistré.", { exact: false })).toBeVisible();
    await offlineEntry(ids.d, "3000");
    await expect(panel.getByText("2 paiements en attente d'envoi")).toBeVisible();
    await context.setOffline(false);
    await expect(panel.getByText("2 paiements refusés")).toBeVisible({ timeout: 60_000 });
    await context.setOffline(true);
    await offlineEntry(ids.d, "5,05");
    await expect(panel.getByText("1 paiement en attente d'envoi")).toBeVisible();
    await expect(panel.getByRole("listitem").getByText("DELTA FICTIF Test", { exact: false })).toHaveCount(3);
    await panel.getByText("2 paiements refusés").scrollIntoViewIfNeeded();
    await shots(page, "liste-eleve-et-montant");
    await panel.getByRole("button", { name: "Fermer" }).click();
    await expect(page.getByRole("button", { name: "2 paiements refusés" })).toBeVisible();
    await expect(page.getByRole("button", { name: "1 paiement en attente d'envoi" })).toBeVisible();
    await shots(page, "compteur-orange-et-rouge");
    expect(await payments(ids.d)).toHaveLength(0);
    console.info(`[essai-centime] double paiement : 3 saisies coupées, ${all.length} paiements, caisse +${((await cash()).availableCents - cashBefore.availableCents) / 100}, reçus ${all.map((row) => row.receiptNumber).join(", ")}`);
  } catch (error) {
    await context?.pages()[0]?.screenshot({ path: test.info().outputPath("echec.png"), fullPage: true }).catch(() => undefined);
    throw error;
  } finally {
    await context?.close();
    await f.cleanup();
  }
});

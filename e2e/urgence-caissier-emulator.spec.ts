import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import financial from "../api/manage-financial-transaction.js";
import { fixture } from "./support/emulatorRecipe";

// 14/12/2026 (urgence de Pacifique) : chaque caissier ouvre « Enregistrer un paiement » et encaisse sans message rouge,
// quelles que soient ses sections ; Administrateur et Secrétariat voient les montants. Données fictives, émulateur seulement.
const ALL = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
async function proof(page: Page, name: string, errors: string[]) {
  await page.screenshot({ path: test.info().outputPath(`echec-${name}.png`), fullPage: true }).catch(() => undefined);
  const text = await page.locator("body").innerText().catch(() => "");
  console.log(`ÉCHEC ${name} | ${page.url()} | erreurs : ${errors.slice(0, 4).join(" // ").slice(0, 900)} | écran : ${text.replace(/\s+/g, " ").slice(0, 700)}`);
}
const watch = (errors: string[]) => async (context: BrowserContext) => { context.on("page", (page) => {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
}); };
// Aucun de ces messages ne doit apparaître quand tout marche.
const NETWORK = /Connexion Internet instable|Pas d'Internet|Impossible de joindre Acadéa|Accès refusé/;
const UNREACHABLE = /Impossible de joindre Acadéa/;

async function seedSchool(f: ReturnType<typeof fixture>) {
  await f.seed(["school_admin", "secretary"]);
  await f.db.doc(`schools/${f.school}`).update({ educationLevels: ALL, schoolType: "Mixte", currency: "USD" });
  await f.db.doc(`schoolYears/${f.year}`).update({ currency: "USD" });
  await f.db.doc(`users/${f.accounts.secretary.uid}`).update({ sectionIds: ALL, section: "Maternelle" });
  const cashiers: Record<string, string[] | null> = { "section": ["Secondaire"], "sans-section": null, "toute-ecole": ALL };
  for (const [key, sections] of Object.entries(cashiers)) {
    const uid = `${f.tag}-${key}`;
    f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
    await f.auth.createUser(f.accounts[key]);
    await f.auth.setCustomUserClaims(uid, { role: "cashier", schoolId: f.school });
    await f.put(`users/${uid}`, { id: uid, role: "cashier", schoolId: f.school, name: `Caissier ${key}`, email: f.accounts[key].email, status: "active", active: true,
      activeSchoolYearId: f.year, ...(sections ? { sectionIds: sections, section: sections[0] } : {}) });
    // Un élève par caissier : 200,00 attendus, 30,00 déjà payés.
    const student = `${f.tag}-eleve-${key}`;
    await f.put(`students/${student}`, { id: student, schoolId: f.school, schoolYearId: f.year, nom: `ELEVE${key.replace("-", "").toUpperCase()}`, postnom: "FICTIF", prenom: "TEST",
      matricule: `M-${key}`, className: "1ère Secondaire", section: "Secondaire", status: "ACTIVE",
      sexe: "M", sortName: `eleve${key.replace("-", "")} fictif test`, searchArchived: false });
    await f.put(`payments/${f.tag}-p-${key}`, { id: `${f.tag}-p-${key}`, schoolId: f.school, schoolYearId: f.year, studentId: student, feeTypeId: `${f.tag}-fee`, amount: 30, currency: "USD",
      receiptNumber: `REC-${key}`, createdAt: "2026-11-24T07:52:05.081Z", paidAt: "2026-11-24", cashierName: "Caissier fictif" });
  }
  await f.put(`feeTypes/${f.tag}-fee`, { id: `${f.tag}-fee`, schoolId: f.school, schoolYearId: f.year, name: "Frais scolaires", className: "1ère Secondaire", section: "Secondaire", amount: 200 });
}

async function openPayment(page: Page, key: string) {
  await page.getByRole("button", { name: "Contrôle", exact: true }).last().click();
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Enregistrer", exact: true });
  const name = `ELEVE${key.replace("-", "").toUpperCase()}`;
  await form.getByPlaceholder("Rechercher par nom, postnom, prénom ou matricule").fill(name);
  await form.getByRole("button", { name: new RegExp(`${name} FICTIF TEST`) }).click();
  await expect(form.getByText(/170,00/).first()).toBeVisible({ timeout: 60_000 });
  await expect(form.getByText("Recherche des arriérés antérieurs…")).toHaveCount(0, { timeout: 60_000 });
  return form;
}

for (const key of ["section", "sans-section", "toute-ecole"]) {
  test(`caissier ${key} : formulaire sans message rouge, paiement au centime, aucun double`, async ({ browser }) => {
    test.setTimeout(300_000);
    const f = fixture();
    try {
      await seedSchool(f);
      const errors: string[] = [];
      const { page, context } = await f.session(browser, key, { "/api/manage-financial-transaction": financial }, undefined, watch(errors));
      try {
        page.setDefaultTimeout(60_000);
        const form = await openPayment(page, key);
        await expect(form.getByRole("alert")).toHaveCount(0);
        for (const width of [320, 1366]) { await page.setViewportSize({ width, height: 900 }); await page.screenshot({ path: test.info().outputPath(`caissier-${key}-${width}.png`) }); }
        await form.getByPlaceholder("Montant", { exact: true }).fill("10,25");
        await form.getByRole("button", { name: "Enregistrer", exact: true }).click();
        const rows = () => f.db.collection("payments").where("studentId", "==", `${f.tag}-eleve-${key}`).get();
        await expect.poll(async () => (await rows()).size, { timeout: 60_000 }).toBe(2);
        await expect(form.getByRole("alert")).toHaveCount(0);
        expect((await rows()).docs.map((doc) => doc.data().amount).sort()).toEqual([10.25, 30]);
      } catch (error) { await proof(page, key, errors); throw error; } finally { await context.close(); }
    } finally { await f.cleanup(); }
  });
}

test("téléphone coupé de notre serveur mais relié à la base : « Impossible de joindre Acadéa », aucun paiement créé", async ({ browser }) => {
  test.setTimeout(300_000);
  const f = fixture();
  try {
    await seedSchool(f);
    const errors: string[] = [];
    const { page, context } = await f.session(browser, "toute-ecole", { "/api/manage-financial-transaction": financial }, undefined, watch(errors));
    try {
      page.setDefaultTimeout(60_000);
      await page.route("**/api/manage-financial-transaction", (route) => route.request().method() === "POST" ? route.abort("connectionrefused") : route.fallback());
      // Coupé de notre serveur, donc aussi de /version.json, lu juste avant d'envoyer un paiement.
      await page.route("**/version.json*", (route) => route.abort("connectionrefused"));
      const form = await openPayment(page, "toute-ecole");
      await expect(form.getByText(UNREACHABLE)).toHaveCount(1);
      await form.getByPlaceholder("Montant", { exact: true }).fill("10,25");
      await form.getByRole("button", { name: "Enregistrer", exact: true }).click();
      await expect(form.getByText(UNREACHABLE)).toHaveCount(2);
      await expect(form.getByText(/Rien n'est enregistré/)).toHaveCount(1);
      await expect(page.getByText(/Connexion Internet instable|Pas d'Internet/)).toHaveCount(0);
      for (const width of [320, 1366]) { await page.setViewportSize({ width, height: 1100 }); await page.screenshot({ path: test.info().outputPath(`coupe-du-serveur-${width}.png`) }); }
      expect((await f.db.collection("payments").where("studentId", "==", `${f.tag}-eleve-toute-ecole`).get()).size).toBe(1);
    } catch (error) { await proof(page, "coupe", errors); throw error; } finally { await context.close(); }
  } finally { await f.cleanup(); }
});

for (const role of ["school_admin", "secretary"]) {
  test(`${role} : élèves et montants visibles sans message rouge`, async ({ browser }) => {
    test.setTimeout(300_000);
    const f = fixture();
    try {
      await seedSchool(f);
      const errors: string[] = [];
      const { page, context } = await f.session(browser, role, { "/api/manage-financial-transaction": financial }, undefined, watch(errors));
      try {
        page.setDefaultTimeout(60_000);
        await page.getByRole("button", { name: "Élèves", exact: true }).last().click();
        const row = page.getByText(/ELEVETOUTEECOLE/).filter({ visible: true }).first();
        if (!(await row.isVisible({ timeout: 5_000 }).catch(() => false))) await page.getByText(/1ère Secondaire/).filter({ visible: true }).first().click({ timeout: 20_000 }).catch(() => undefined);
        await expect(row).toBeVisible({ timeout: 30_000 });
        await row.click();
        await expect(page.getByText(/170,00/).filter({ visible: true }).first()).toBeVisible();
        await expect(page.getByText(NETWORK)).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath(`${role}-eleve.png`) });
        if (role === "school_admin") {
          await page.getByRole("button", { name: "Contrôle", exact: true }).last().click();
          await expect(page.getByText(/170,00/).filter({ visible: true }).first()).toBeVisible();
          await expect(page.getByText(NETWORK)).toHaveCount(0);
          await page.screenshot({ path: test.info().outputPath("admin-controle.png") });
        }
      } catch (error) { await proof(page, role, errors); throw error; } finally { await context.close(); }
    } finally { await f.cleanup(); }
  });
}

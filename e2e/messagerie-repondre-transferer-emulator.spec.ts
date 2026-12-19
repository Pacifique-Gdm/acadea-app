// PR 354 (1.81.0) : couleurs, « Répondre » et « Transférer » de la Boîte à Messagerie, avec les vrais handlers.
// Émulateurs demo-acadea seulement, comptes et messages fictifs, aucun service distant.
// Captures 320, 430 et 1440, en clair et en sombre, gardées dans les preuves de GitHub (test-results).
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { fixture, type Handler } from "./support/emulatorRecipe";
import messageRecipients from "../api/message-recipients.js";
import sendSchoolMessage from "../api/send-school-message.js";

const capturesDir = () => process.env.ESSAI_CAPTURES || test.info().outputPath("captures-messagerie");
const handlers: Record<string, Handler> = { "/api/message-recipients": messageRecipients as Handler, "/api/send-school-message": sendSchoolMessage as Handler };
// Les vrais handlers reçoivent TOUS les en-têtes (dont X-Idempotency-Key, exigée pour envoyer et transférer).
async function route(context: BrowserContext) {
  await context.route("**/api/**", async (r) => {
    const request = r.request(), url = new URL(request.url());
    const handler = handlers[url.pathname];
    if (!handler || request.resourceType() === "script") return r.fallback();
    let status = 200, body = "{}";
    await handler({ method: request.method(), headers: request.headers(), query: Object.fromEntries(url.searchParams), body: request.postData() ? request.postDataJSON() : {} }, {
      set statusCode(value: number) { status = value; }, get statusCode() { return status; }, setHeader() {}, end(value: string) { body = value; },
    });
    return r.fulfill({ status, contentType: "application/json", body });
  });
}

async function shot(page: Page, name: string, locate?: () => Promise<void>) {
  const captures = capturesDir();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [320, 430, 1440]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 900 });
      await page.waitForTimeout(600);
      if (locate) await locate();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${name} déborde à ${width} px`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${captures}/${name}-${width}-${scheme === "light" ? "clair" : "sombre"}.png`, fullPage: false });
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 1000 });
}

const card = (page: Page, text: string) => page.locator("article.msg-carte", { hasText: text }).first();
// Le serveur Vite de test prépare parfois de nouveaux modules à la première ouverture de la boîte et recharge
// la page (même cas que « Préparation à l'avance » dans authenticated-emulator-ci.yml) : on rouvre alors la boîte.
async function openBox(page: Page) {
  const feed = page.getByText("Messages et notifications").first();
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const bell = page.getByRole("button", { name: "Boîte à Messagerie" }).first();
    await expect(bell).toBeVisible({ timeout: 60_000 });
    await bell.click();
    const opened = await feed.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false);
    if (opened) {
      await page.waitForTimeout(3_000);
      if (await feed.isVisible()) return;
    }
    await page.waitForLoadState("load").catch(() => undefined);
  }
  throw new Error("La Boîte à Messagerie ne s'ouvre pas.");
}

test("Répondre et Transférer dans la Boîte à Messagerie", async ({ browser }) => {
  test.setTimeout(900_000);
  mkdirSync(capturesDir(), { recursive: true });
  const f = fixture();
  let current: Page | undefined;
  const pageErrors: string[] = [];
  try {
    await f.seed(["school_admin", "cashier", "teacher", "secretary", "pedagogical_advisor"]);
    const names: Record<string, string> = { school_admin: "Amani Mukendi", cashier: "Bahati Kasongo", teacher: "Chantal Ilunga", secretary: "Daniel Tshibola", pedagogical_advisor: "Esther Mbuyi" };
    for (const [role, name] of Object.entries(names)) await f.db.doc(`users/${f.tag}-${role}`).update({ name, displayName: name });
    const uid = (role: string) => `${f.tag}-${role}`;

    // Parent fictif avec un élève de l'année active.
    const parentUid = `${f.tag}-parent`, parentId = `${f.tag}-pA`, studentId = `${f.tag}-s1`;
    f.accounts.parent = { uid: parentUid, email: `${parentUid}@example.invalid`, password: "LocalOnly-" + randomUUID() + "!" };
    await f.auth.createUser(f.accounts.parent);
    await f.auth.setCustomUserClaims(parentUid, { role: "parent", schoolId: f.school, parentId });
    await f.put(`users/${parentUid}`, { id: parentUid, role: "parent", schoolId: f.school, parentId, name: "Fanny Lukusa", email: f.accounts.parent.email, status: "active", active: true, activeSchoolYearId: f.year });
    await f.put(`parents/${parentId}`, { id: parentId, schoolId: f.school, schoolYearId: f.year, userId: parentUid, fullName: "Fanny Lukusa", name: "Fanny Lukusa", lastName: "Lukusa", firstName: "Fanny", phone: "+243000000000", email: f.accounts.parent.email, studentIds: [studentId], active: true, createdAt: new Date().toISOString() });
    await f.put(`students/${studentId}`, { id: studentId, schoolId: f.school, schoolYearId: f.year, parentId, matricule: "E2E-001", nom: "Lukusa", postnom: "Mbala", prenom: "Gloire", sexe: "M", birthDate: "2012-03-04", address: "Kinshasa", phone: "+243000000000", className: "1ère Secondaire", section: "Secondaire", status: "ACTIVE", createdAt: new Date().toISOString() });

    const message = (id: string, value: Record<string, unknown>) => f.put(`messages/${f.tag}-${id}`, {
      id: `${f.tag}-${id}`, schoolId: f.school, schoolYearId: f.year, recipientParentId: "school", threadId: `${f.tag}-${id}`, conversationId: `${f.tag}-${id}`, attachments: [], ...value,
      participantIds: [value.senderId, ...(value.recipientIds as string[])],
    });
    await message("m1", { senderId: uid("cashier"), senderName: names.cashier, senderRole: "cashier", recipientIds: [uid("school_admin")], subject: "Arriérés de la 1ère", body: "Trois élèves de la 1ère ont encore des arriérés du premier trimestre.", createdAt: "2026-12-18T08:00:00.000Z" });
    await message("m2", { senderId: uid("school_admin"), senderName: names.school_admin, senderRole: "school_admin", recipientIds: [uid("secretary")], subject: "Réunion du personnel", body: "Réunion du personnel vendredi à 14 h.", createdAt: "2026-12-18T07:00:00.000Z" });
    await message("m3", { senderId: uid("pedagogical_advisor"), senderName: names.pedagogical_advisor, senderRole: "pedagogical_advisor", recipientIds: [uid("teacher")], subject: "Visite de classe", body: "Je passerai dans votre classe jeudi à 10 h.", createdAt: "2026-12-18T06:00:00.000Z" });
    await f.put(`messages/${f.tag}-m4`, { id: `${f.tag}-m4`, schoolId: f.school, schoolYearId: f.year, senderId: `${f.tag}-coord`, senderName: "Coordination fictive", senderRole: "coordination_admin", recipientIds: [parentUid], participantIds: [`${f.tag}-coord`, parentUid], recipientParentId: parentId, threadParentId: parentId, parentId, subject: "Rentrée du deuxième trimestre", body: "La rentrée du deuxième trimestre aura lieu le 5 janvier.", attachments: [], createdAt: "2026-12-18T05:00:00.000Z" });

    // 1. Administrateur : carte reçue (Répondre + Transférer), carte envoyée, fenêtre Transférer.
    const admin = await f.session(browser, "school_admin", {}, undefined, route);
    let page = admin.page;
    current = page;
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    await openBox(page);
    await expect(card(page, "Trois élèves de la 1ère ont encore")).toBeVisible({ timeout: 30_000 });
    await expect(card(page, "Réunion du personnel")).toBeVisible();
    await expect(card(page, "Trois élèves de la 1ère ont encore").getByRole("button", { name: "Répondre" })).toBeVisible();
    await expect(card(page, "Réunion du personnel").getByRole("button", { name: "Répondre" })).toHaveCount(0);
    await shot(page, "1-admin-carte-recue-et-envoyee", () => card(page, "Trois élèves de la 1ère ont encore").scrollIntoViewIfNeeded());
    await card(page, "Trois élèves de la 1ère ont encore").getByRole("button", { name: "Répondre" }).click();
    await expect(page.getByLabel("Votre réponse")).toBeVisible();
    await page.getByLabel("Votre réponse").fill("Merci, je préviens les parents.");
    await shot(page, "2-admin-bouton-repondre", () => page.getByLabel("Votre réponse").scrollIntoViewIfNeeded());
    await card(page, "Trois élèves de la 1ère ont encore").getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(page.getByText("Réponse envoyée.")).toBeVisible({ timeout: 30_000 });
    await card(page, "Trois élèves de la 1ère ont encore").getByRole("button", { name: "Transférer" }).click();
    const forwardBox = page.locator("[data-message-forward]").first();
    await expect(forwardBox.getByText(names.teacher)).toBeVisible({ timeout: 30_000 });
    // Jamais un parent, la Coordination, le Super admin ni soi-même dans la liste.
    await expect(forwardBox.getByText("Fanny Lukusa")).toHaveCount(0);
    await expect(forwardBox.getByText(names.school_admin)).toHaveCount(0);
    await expect(forwardBox.getByText("En transférant, vous assumez la responsabilité de ce message.")).toBeVisible();
    await forwardBox.locator("label", { hasText: names.teacher }).click();
    await shot(page, "3-admin-fenetre-transferer", () => forwardBox.scrollIntoViewIfNeeded());
    await forwardBox.getByRole("button", { name: "Transférer", exact: true }).click();
    await expect(page.getByText("Message transféré.")).toBeVisible({ timeout: 30_000 });
    await admin.context.close();

    // 2. Enseignant : répond au conseiller qui lui a écrit (trou 1) et retransfère au Secrétaire.
    const teacher = await f.session(browser, "teacher", {}, undefined, route);
    page = teacher.page;
    current = page;
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    await openBox(page);
    await expect(card(page, "Visite de classe")).toBeVisible({ timeout: 30_000 });
    await expect(card(page, "Visite de classe").getByRole("button", { name: "Répondre" })).toBeVisible();
    await card(page, "Visite de classe").getByRole("button", { name: "Répondre" }).click();
    await page.getByLabel("Votre réponse").fill("Bien reçu, je vous attends jeudi.");
    await card(page, "Visite de classe").getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(page.getByText("Réponse envoyée.")).toBeVisible({ timeout: 30_000 });
    await shot(page, "4-enseignant-repond-au-conseiller", () => card(page, "Visite de classe").scrollIntoViewIfNeeded());
    // Preuve que le message transféré ARRIVE dans la boîte du destinataire, avec son auteur d'origine.
    const forwarded = card(page, "Tr : Arriérés de la 1ère");
    await expect(forwarded).toBeVisible({ timeout: 30_000 });
    await expect(forwarded).toContainText(`Message d'origine : ${names.cashier} (Caissier)`);
    await expect(forwarded).toContainText(`Transféré par ${names.school_admin} (Administrateur)`);
    await expect(forwarded).toContainText("qui en assume le transfert");
    await expect(forwarded).toContainText("Trois élèves de la 1ère ont encore des arriérés du premier trimestre.");
    await expect(page.locator("article.msg-carte", { hasText: "Tr : Re :" })).toHaveCount(0);
    await shot(page, "4b-enseignant-message-transfere-recu", () => forwarded.scrollIntoViewIfNeeded());
    await forwarded.getByRole("button", { name: "Transférer" }).click();
    const box2 = page.locator("[data-message-forward]").first();
    await expect(box2.getByText(names.secretary)).toBeVisible({ timeout: 30_000 });
    await box2.locator("label", { hasText: names.secretary }).click();
    await box2.getByRole("button", { name: "Transférer", exact: true }).click();
    await expect(page.getByText("Message transféré.")).toBeVisible({ timeout: 30_000 });
    await teacher.context.close();

    // 3. Secrétaire : message transféré deux fois (auteur d'origine + chaîne complète).
    const secretary = await f.session(browser, "secretary", {}, undefined, route);
    page = secretary.page;
    current = page;
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    await openBox(page);
    const twice = card(page, "Tr : Arriérés de la 1ère");
    await expect(twice).toBeVisible({ timeout: 30_000 });
    await expect(twice).toContainText(`Message d'origine : ${names.cashier} (Caissier)`);
    await expect(twice).toContainText(`Transféré par ${names.school_admin} (Administrateur)`);
    await expect(twice).toContainText(`puis ${names.teacher} (Enseignant)`);
    await twice.getByText("Détail des transferts (2)").click();
    await shot(page, "5-secretaire-transfere-deux-fois", () => twice.scrollIntoViewIfNeeded());
    await secretary.context.close();

    // 4. Parent devant un message de la Coordination : aucun bouton.
    const parent = await f.session(browser, "parent", {}, undefined, route);
    page = parent.page;
    current = page;
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    await openBox(page);
    const fromCoord = card(page, "Rentrée du deuxième trimestre");
    await expect(fromCoord).toBeVisible({ timeout: 30_000 });
    await expect(fromCoord.getByRole("button")).toHaveCount(0);
    await shot(page, "6-parent-coordination-sans-bouton", () => fromCoord.scrollIntoViewIfNeeded());
    await parent.context.close();
  } catch (error) {
    // Preuve en cas d'échec : image et texte de la page (comptes fictifs seulement).
    if (current && !current.isClosed()) {
      await current.screenshot({ path: test.info().outputPath("echec.png"), fullPage: true }).catch(() => undefined);
      writeFileSync(test.info().outputPath("echec.html"), `${pageErrors.join("\n")}\n----\n${await current.evaluate(() => document.body.innerText).catch(() => "")}`);
    }
    throw error;
  } finally {
    await f.cleanup();
  }
});

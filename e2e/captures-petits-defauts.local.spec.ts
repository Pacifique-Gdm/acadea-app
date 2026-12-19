import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// 19/12/2026 — lot « Petits défauts » (1.83.1) : captures FINALES, émulateur local seulement, données fictives.
// Messagerie (nom « Messagerie », texte justifié, parent sans « Parent : », nom puis fonction au téléphone),
// formulaire du personnel (« Choisir une photo », dates « jj/mm/aaaa ») et barre du haut à l'horizontale (1.80.5)
// pour l'Administrateur, le Caissier et la Coordination. Images dans ACADEA_CAPTURES_DIR (jamais dans Git).
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/petits-defauts";
const now = "2026-12-19T07:00:00.000Z";
const mesures: Record<string, unknown> = {};
const LONG = "Bonjour, je voudrais savoir si mon enfant peut rattraper l'interrogation de mathématiques qu'il a manquée mardi, car il était malade et nous avons le certificat médical du centre de santé. Merci de me dire quel jour il peut passer.";

function measure(page: Page) {
  return page.evaluate(() => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
    const bars = new Set<Element>();
    document.querySelectorAll("[data-page-line], [data-barre-haut], [data-drawer-toolbar] > *").forEach((el) => bars.add(el));
    const out = [...bars].filter(visible).map((bar) => {
      const kids = [...bar.children].filter(visible);
      const tops = [...new Set(kids.map((kid) => Math.round(kid.getBoundingClientRect().top / 6)))];
      return { barre: (bar.getAttribute("data-page-line") ?? bar.className.toString().slice(0, 50)) || "barre", elements: kids.length, lignes: tops.length };
    });
    // Un « — » seul sur sa ligne : une ligne de texte d'expéditeur qui ne contient que le tiret.
    const tiretSeul = [...document.querySelectorAll("[data-expediteur]")].filter(visible).some((el) => {
      const range = document.createRange(); range.selectNodeContents(el);
      return [...range.getClientRects()].some((rect) => rect.width > 0 && rect.width < 14);
    });
    return { barres: out, tiretSeul, debordement: document.documentElement.scrollWidth - window.innerWidth };
  });
}

async function shoot(page: Page, name: string, sizes: readonly (readonly [number, number])[], locate?: () => Promise<unknown>) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse');
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
    await page.waitForTimeout(700);
    if (locate) await locate();
    await page.screenshot({ path: `${OUT}/${name}-${width}x${height}.png` });
    mesures[`${name}-${width}x${height}`] = await measure(page);
  }
}

const HORIZONTAL = [[640, 360], [800, 360], [915, 412], [1024, 768], [320, 720]] as const;
const MAIN = [[320, 720], [1366, 768], [915, 412]] as const;

async function nav(page: Page, label: string) {
  const button = page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first();
  if (!(await button.count())) return false;
  await button.click();
  await page.waitForTimeout(1500);
  return true;
}

async function openBox(page: Page) {
  const feed = page.getByText("Messages et notifications").first();
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const bell = page.getByRole("button", { name: "Messagerie", exact: true }).first();
    await expect(bell).toBeVisible({ timeout: 60_000 });
    await bell.click();
    if (await feed.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false)) { await page.waitForTimeout(2500); if (await feed.isVisible()) return; }
    await page.waitForLoadState("load").catch(() => undefined);
  }
  throw new Error("La Messagerie ne s'ouvre pas.");
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("petits défauts : messagerie, formulaire du personnel, barre horizontale (captures)", async ({ browser }) => {
  test.setTimeout(1_800_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "cashier", "coordination_admin", "super_admin"]);
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    const uid = (role: string) => `${f.tag}-${role}`;
    const names: Record<string, string> = { school_admin: "Amani Mukendi Grâce", cashier: "Kabongo Ilunga Marie-Claire", coordination_admin: "Coordination fictive" };
    for (const [role, name] of Object.entries(names)) await f.db.doc(`users/${uid(role)}`).update({ name, displayName: name });
    const classId = `c-${f.tag}`;
    await f.put(`classes/${classId}`, { ...base, id: classId, name: "1ère Humanité Scientifique", section: "Secondaire", option: "Sciences", active: true, createdAt: now });
    // Parent fictif et son enfant.
    const parentUid = `${f.tag}-parent`, parentId = `${f.tag}-pA`, studentId = `${f.tag}-s1`;
    f.accounts.parent = { uid: parentUid, email: `${parentUid}@example.invalid`, password: "LocalOnly-" + randomUUID() + "!" };
    await f.auth.createUser(f.accounts.parent);
    await f.auth.setCustomUserClaims(parentUid, { role: "parent", schoolId: f.school, parentId });
    await f.put(`users/${parentUid}`, { id: parentUid, role: "parent", schoolId: f.school, parentId, name: "Lukusa Mbala Fanny", email: f.accounts.parent.email, status: "active", active: true, activeSchoolYearId: f.year });
    await f.put(`parents/${parentId}`, { ...base, id: parentId, userId: parentUid, fullName: "Lukusa Mbala Fanny", name: "Lukusa Mbala Fanny", lastName: "Lukusa", firstName: "Fanny", phone: "+243000000000", email: f.accounts.parent.email, studentIds: [studentId], active: true, createdAt: now });
    const names4 = [["Lukusa", "Mbala", "Gloire", "M"], ["Kalombo", "Mukendi", "Grâce", "F"], ["Tshala", "Ngoie", "Albertine", "F"]];
    for (const [index, [nom, postnom, prenom, sexe]] of names4.entries()) {
      const id = index === 0 ? studentId : `e-${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, ...(index === 0 ? { parentId } : {}), matricule: `ACD-27-017${index}`, nom, postnom, prenom, sexe, className: "1ère Humanité Scientifique", classId, section: "Secondaire", option: "Sciences", status: "ACTIVE", birthDate: "2010-01-01", address: "", phone: "", createdAt: now });
    }
    // Messages reçus par l'Administrateur : un parent (texte long) et le Caissier.
    await f.put(`messages/${f.tag}-mp`, { ...base, id: `${f.tag}-mp`, senderId: parentUid, senderName: "Lukusa Mbala Fanny", senderRole: "parent", parentId, threadParentId: parentId, recipientParentId: "school", schoolRecipient: "admin", recipientIds: [uid("school_admin")], participantIds: [parentUid, uid("school_admin")], subject: "Interrogation manquée", body: LONG, attachments: [], threadId: `${f.tag}-mp`, conversationId: `${f.tag}-mp`, createdAt: "2026-12-19T08:00:00.000Z" });
    await f.put(`messages/${f.tag}-mc`, { ...base, id: `${f.tag}-mc`, senderId: uid("cashier"), senderName: names.cashier, senderRole: "cashier", recipientParentId: "school", recipientIds: [uid("school_admin")], participantIds: [uid("cashier"), uid("school_admin")], subject: "Arriérés de la 1ère", body: "Trois élèves de la 1ère Humanité ont encore des arriérés du premier trimestre ; je propose d'envoyer un avertissement écrit aux parents avant la fin de la semaine.", attachments: [], threadId: `${f.tag}-mc`, conversationId: `${f.tag}-mc`, createdAt: "2026-12-19T07:30:00.000Z" });
    // Coordination.
    const coordinationId = `${f.tag}-coord`;
    await f.put(`coordinations/${coordinationId}`, { id: coordinationId, name: "Coordination fictive", status: "active" });
    await f.put(`coordinationSchools/${coordinationId}__${f.school}`, { coordinationId, schoolId: f.school, active: true });
    await f.auth.setCustomUserClaims(uid("coordination_admin"), { role: "coordination_admin", schoolId: f.school, coordinationId });
    await f.db.doc(`users/${uid("coordination_admin")}`).update({ coordinationId });

    // 1. Administrateur : Messagerie, formulaire du personnel, barre horizontale.
    {
      const { page, context } = await f.session(browser, "school_admin", { "/api/provision-school-account": provision });
      try {
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.waitForTimeout(3000);
        await openBox(page);
        const parentCard = page.locator("article.msg-carte", { hasText: "Interrogation manquée" }).first();
        await expect(parentCard).toBeVisible({ timeout: 30_000 });
        await expect(parentCard).not.toContainText("Parent : ");
        await expect(parentCard).toContainText("Parent de :");
        await shoot(page, "1-admin-messagerie", MAIN, () => parentCard.scrollIntoViewIfNeeded());
        const cashierCard = page.locator("article.msg-carte", { hasText: "Arriérés de la 1ère" }).first();
        await shoot(page, "2-admin-messagerie-caissier", MAIN, () => cashierCard.scrollIntoViewIfNeeded());
        await page.keyboard.press("Escape");
        await page.waitForTimeout(800);
        await page.setViewportSize({ width: 1366, height: 768 });
        if (await nav(page, "Élèves")) await shoot(page, "admin-eleves", HORIZONTAL);
        if (await nav(page, "Contrôle")) await shoot(page, "admin-controle", HORIZONTAL);
        // Formulaire « Modifier le personnel ».
        await page.setViewportSize({ width: 1366, height: 768 });
        await nav(page, "Menu");
        const family = page.getByRole("button", { name: /Personnes/ }).first();
        if (await family.count() && await family.getAttribute("aria-expanded") === "false") await family.click();
        const tool = page.locator('[data-menu-tool="personnel"]').first();
        if (await tool.count()) {
          await tool.click();
          await page.getByRole("button", { name: names.cashier }).first().click({ timeout: 30_000 });
          await page.getByRole("button", { name: /Actions/ }).first().click({ timeout: 30_000 });
          await page.getByRole("menuitem", { name: /Modifier/ }).click();
          const photo = page.getByText("Choisir une photo").first();
          await expect(photo).toBeVisible({ timeout: 30_000 });
          await expect(page.getByPlaceholder("jj/mm/aaaa").first()).toBeVisible();
          await page.getByLabel("Date de naissance").fill("09031990");
          await shoot(page, "3-admin-modifier-personnel", MAIN, () => photo.scrollIntoViewIfNeeded());
          await page.keyboard.press("Escape").catch(() => undefined);
          await page.waitForTimeout(800);
        }
        // 1.83.1 : « Créer un personnel » sans compte — après « Créer », les cases se vident et le numéro du membre
        // créé n'est plus dans « Empreinte et carte » (formulaire vide), seulement dans le message avec son nom.
        await page.keyboard.press("Escape").catch(() => undefined);
        await page.setViewportSize({ width: 1366, height: 768 });
        const create = page.getByRole("button", { name: "Créer un personnel", exact: true }).first();
        if (await create.count()) {
          await create.click();
          const drawer = page.getByRole("dialog", { name: "Créer un personnel" });
          await drawer.getByLabel("Type de personnel").selectOption("service");
          const fields = drawer.locator("[data-person-name-fields]").first();
          await fields.locator("[data-person-name='lastName']").fill("Mbuyi");
          await fields.locator("[data-person-name='firstName']").fill("Joseph");
          await fields.locator("[data-person-name='gender']").selectOption("M");
          await drawer.getByLabel("Téléphone").fill("+243990000001");
          await shoot(page, "5-admin-creer-personnel-avant", [[320, 720], [1366, 768]]);
          await drawer.getByRole("button", { name: "Créer le personnel sans compte" }).click();
          await expect(drawer.getByRole("status")).toContainText("enregistré", { timeout: 60_000 });
          await expect(drawer.locator("[data-terminal-number]")).toHaveCount(0);
          await shoot(page, "6-admin-creer-personnel-apres", [[320, 720], [1366, 768]], () => drawer.getByRole("status").scrollIntoViewIfNeeded());
          await page.keyboard.press("Escape").catch(() => undefined);
        }
        // Version visible (menu).
        await nav(page, "Menu");
        const version = page.getByLabel("Version de l'application").first();
        if (await version.count()) { mesures.version = await version.textContent(); await shoot(page, "7-version", [[1366, 768]], () => version.scrollIntoViewIfNeeded()); }
      } finally { await context.close(); }
    }
    // 2. Caissier et Coordination : barre du haut à l'horizontale (1.80.5).
    for (const [key, prefix] of [["cashier", "caissier"], ["coordination_admin", "coordination"]] as const) {
      const { page, context } = await f.session(browser, key, {});
      try {
        await page.setViewportSize({ width: 915, height: 412 });
        await page.waitForTimeout(3000);
        if (await nav(page, "Élèves")) await shoot(page, `${prefix}-eleves`, HORIZONTAL);
        if (await nav(page, "Contrôle")) await shoot(page, `${prefix}-controle`, HORIZONTAL);
        if (key === "cashier") { await openBox(page); await shoot(page, "4-caissier-messagerie", [[320, 720], [1366, 768]]); }
      } finally { await context.close(); }
    }
    // 3. Super admin : « Créer une école » en plein écran sur ordinateur (sans la colonne de gauche).
    {
      const { page, context } = await f.session(browser, "super_admin", {});
      try {
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.waitForTimeout(3000);
        if (!page.url().includes("/platform")) await page.goto("/platform").catch(() => undefined);
        await page.getByRole("button", { name: "Menu", exact: true }).last().click({ timeout: 60_000 });
        const open = page.getByRole("button", { name: /Créer une école/ }).first();
        await open.click({ timeout: 60_000 });
        const dialog = page.getByRole("dialog", { name: "Créer une école" });
        await expect(dialog).toBeVisible({ timeout: 30_000 });
        mesures.creerEcole = await page.evaluate(() => { const o = document.querySelector("[data-drawer-overlay]"); const r = o?.getBoundingClientRect(); return { gauche: r?.left, largeur: r?.width, ecran: window.innerWidth }; });
        await shoot(page, "8-super-admin-creer-ecole", [[1366, 768], [1024, 768], [320, 720]]);
      } finally { await context.close(); }
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});

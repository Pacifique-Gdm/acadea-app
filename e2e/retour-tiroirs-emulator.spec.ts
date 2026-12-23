import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// 23/12/2026, demande de Pacifique : pour tous les rôles, le ✕, le Retour du téléphone (history.back) et « Annuler »
// reviennent d'un seul niveau. Tiroir dans un tiroir = deux niveaux. Jamais de sortie de l'application ni de l'écran.
// Captures : ACADEA_CAPTURES_DOSSIER (sinon dossier de sortie du test), 320, 390 et 1440, clair et sombre.

const handlers = { "/api/manage-school": manageSchool, "/api/provision-school-account": provision };
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const step = process.env.ACADEA_CAPTURES_ETAPE || "apres";

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.getByPlaceholder("email@ecole.com").waitFor({ timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

async function setDark(page: Page, dark: boolean) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.evaluate((value) => {
    document.documentElement.classList.toggle("dark", value);
    document.documentElement.classList.toggle("light", !value);
    document.documentElement.style.colorScheme = value ? "dark" : "light";
  }, dark);
}

async function shots(page: Page, name: string) {
  const folder = process.env.ACADEA_CAPTURES_DOSSIER;
  if (folder) mkdirSync(folder, { recursive: true });
  const size = page.viewportSize()!;
  for (const [width, height] of [[320, 700], [390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    for (const dark of [false, true]) {
      await setDark(page, dark);
      await page.waitForTimeout(250);
      const file = `${step}-${name}-${dark ? "sombre" : "clair"}-${width}.png`;
      await page.screenshot({ path: folder ? `${folder}/${file}` : test.info().outputPath(file) });
    }
  }
  await setDark(page, false);
  await page.setViewportSize(size);
}

/** Toujours dans l'application, sur le même écran : ni page de connexion, ni « Appuyez encore une fois pour quitter ». */
async function stillHere(page: Page) {
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByText("Appuyez encore une fois pour quitter Acadéa")).toHaveCount(0);
}

const cross = (page: Page, name: string | RegExp) => dialog(page, name).locator("[data-drawer-head] button").last();

test("Super admin : tiroir dans un tiroir dans un tiroir, ✕, Retour et Annuler ferment un seul niveau", async ({ browser }) => {
  test.setTimeout(420_000);
  const f = fixture();
  await f.seed(["super_admin", "cashier"]);
  const { page, context } = await f.session(browser, "super_admin", handlers);
  try {
    // Comme l'essai des mots de passe : l'école est ouverte sur ordinateur, puis tout se fait au téléphone (390 px).
    await page.getByRole("button", { name: /Écoles/ }).first().click({ timeout: 60_000 });
    await page.getByText("École recette locale", { exact: true }).first().click({ timeout: 60_000 });
    const school = dialog(page, "École recette locale");
    await expect(school).toBeVisible({ timeout: 45_000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Administrateurs", exact: true }).click();
    await page.getByRole("button", { name: "Comptes et mots de passe", exact: true }).click();
    const accounts = page.getByRole("dialog").filter({ has: page.locator(`[data-school-account="${f.accounts.cashier.uid}"]`) });
    await expect(accounts).toBeVisible({ timeout: 45_000 });
    const edit = dialog(page, "Modifier l'utilisateur");
    const openEdit = async () => {
      await accounts.locator(`[data-school-account="${f.accounts.cashier.uid}"]`).getByRole("button", { name: "Modifier", exact: true }).click();
      await expect(edit).toBeVisible({ timeout: 45_000 });
    };

    await openEdit();
    await shots(page, "trois-tiroirs");
    // Retour du téléphone : le tiroir du dessus seulement.
    const where = () => page.evaluate(() => `${JSON.stringify(history.state)} ${history.length} [${Array.from(document.querySelectorAll("[role=dialog]"), (d) => d.getAttribute("aria-label") || d.querySelector("h2")?.textContent).join(" | ")}]`);
    console.log("AVANT RETOUR :", await where());
    await page.evaluate(() => history.back());
    await page.waitForTimeout(1500);
    console.log("APRÈS RETOUR :", await where());
    await expect(edit).toHaveCount(0);
    await expect(accounts).toBeVisible();
    await expect(school).toBeVisible();
    await stillHere(page);

    // ✕ : le même niveau, sans entrée d'historique en trop (le Retour suivant ferme le niveau d'en dessous).
    await openEdit();
    await cross(page, "Modifier l'utilisateur").click();
    await expect(edit).toHaveCount(0);
    await expect(accounts).toBeVisible();

    // « Annuler » : pareil.
    await openEdit();
    await edit.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(edit).toHaveCount(0);
    await expect(accounts).toBeVisible();
    await shots(page, "deux-tiroirs-apres-retour");

    // Deux Retours : les comptes, puis la fiche de l'école ; l'écran Écoles reste.
    await page.evaluate(() => history.back());
    await expect(accounts).toHaveCount(0);
    await expect(school).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(school).toHaveCount(0);
    await expect(page.getByText("École recette locale", { exact: true }).first()).toBeVisible();
    await stillHere(page);
  } finally {
    await context.close();
    await f.cleanup();
  }
});

// Les 6 autres rôles demandés par Pacifique (le Super admin est essayé plus haut), chacun à 320 et à 390 px.
for (const role of ["school_admin", "secretary", "cashier", "discipline_director", "teacher", "parent"]) for (const width of [320, 390]) {
  test(`${role} à ${width} px : tiroir du Menu, ✕, Retour et Annuler ferment un seul niveau`, async ({ browser }) => {
    test.setTimeout(300_000);
    const f = fixture();
    if (role === "parent") {
      // Un parent se connecte seulement avec sa fiche Parent et un enfant (comme l'essai de la messagerie).
      await f.seed([]);
      const parentUid = `${f.tag}-parent`, parentId = `${f.tag}-pA`, studentId = `${f.tag}-s1`;
      f.accounts.parent = { uid: parentUid, email: `${parentUid}@example.invalid`, password: "LocalOnly-" + randomUUID() + "!" };
      await f.auth.createUser(f.accounts.parent);
      await f.auth.setCustomUserClaims(parentUid, { role: "parent", schoolId: f.school, parentId });
      await f.put(`users/${parentUid}`, { id: parentUid, role: "parent", schoolId: f.school, parentId, name: "Parent fictif", email: f.accounts.parent.email, status: "active", active: true, activeSchoolYearId: f.year });
      await f.put(`parents/${parentId}`, { id: parentId, schoolId: f.school, schoolYearId: f.year, userId: parentUid, fullName: "Parent fictif", name: "Parent fictif", lastName: "Fictif", firstName: "Parent", phone: "+243000000000", email: f.accounts.parent.email, studentIds: [studentId], active: true, createdAt: new Date().toISOString() });
      await f.put(`students/${studentId}`, { id: studentId, schoolId: f.school, schoolYearId: f.year, parentId, matricule: "E2E-001", nom: "Fictif", postnom: "Essai", prenom: "Enfant", sexe: "M", birthDate: "2012-03-04", address: "Kinshasa", phone: "+243000000000", className: "1ère Secondaire", section: "Secondaire", status: "ACTIVE", createdAt: new Date().toISOString() });
    } else {
      await f.seed([role]);
    }
    const { page, context } = await f.session(browser, role, handlers);
    try {
      await page.setViewportSize({ width, height: width === 320 ? 700 : 844 });
      await page.getByRole("button", { name: /^Menu$/ }).last().click({ timeout: 60_000 });
      // Menu en familles (14/12/2026) : « Moi » contient « Changer mon mot de passe ».
      const family = page.locator('[data-menu-family="moi"] > button');
      if (await family.getAttribute("aria-expanded") === "false") await family.click();
      const entry = page.locator('[data-menu-tool="ownPassword"]').first();
      const drawer = dialog(page, "Changer mon mot de passe");
      for (const how of ["croix", "retour", "annuler"] as const) {
        await entry.click();
        await expect(drawer).toBeVisible({ timeout: 30_000 });
        if (how === "croix") await drawer.locator("[data-drawer-head] button").last().click();
        else if (how === "retour") await page.evaluate(() => history.back());
        else await drawer.getByRole("button", { name: "Annuler", exact: true }).click();
        await expect(drawer, `${how} ferme le tiroir`).toHaveCount(0);
        await expect(entry, `${how} : l'écran Menu reste`).toBeVisible();
        await stillHere(page);
      }
    } finally {
      await context.close();
      await f.cleanup();
    }
  });
}

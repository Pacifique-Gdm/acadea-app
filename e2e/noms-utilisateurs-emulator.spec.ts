import { expect, test, type Locator, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture } from "./support/emulatorRecipe";

// 10/12/2026 (tableau validé par Pacifique) : Nom, Post-nom, Prénom, Sexe ; adresse proposée Prénom+Nom@sigle,
// chiffre ajouté si elle existe ; fiche parent modifiée = compte de connexion modifié aussi. Données fictives.
const widths = [320, 360, 1366] as const;

// PC lent : le serveur local compile les pages au premier passage ; on les charge une fois avant les essais.
test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.waitForLoadState("networkidle", { timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

async function shots(page: Page, scope: Locator, name: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 1366 ? 900 : 760 });
    await page.waitForTimeout(400);
    const overflow = await scope.evaluate((root) => {
      const box = root.getBoundingClientRect();
      const inner = [...root.querySelectorAll<HTMLElement>("*")].reduce((max, node) => Math.max(max, node.getBoundingClientRect().right), 0);
      return Math.max(box.right - window.innerWidth, inner - box.right);
    });
    expect(overflow, `rien ne déborde à ${width} px (${name})`).toBeLessThanOrEqual(1);
    await scope.locator("[data-person-name-fields]").first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`) });
  }
  await page.setViewportSize({ width: 1366, height: 900 });
}

async function fillName(scope: Locator, last: string, first: string, gender: "M" | "F") {
  const fields = scope.locator("[data-person-name-fields]").first();
  await fields.locator("[data-person-name='lastName']").fill(last);
  await fields.locator("[data-person-name='firstName']").fill(first);
  await fields.locator("[data-person-name='gender']").selectOption(gender);
}

test("Secrétariat : parent en 4 cases, adresse automatique, modification du compte de connexion", async ({ browser }) => {
  test.setTimeout(300_000);
  const f = fixture();
  await f.seed(["secretary"]);
  await f.db.doc("schools/" + f.school).update({ acronym: "ERL" });
  const { page, context } = await f.session(browser, "secretary", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
  try {
    page.setDefaultTimeout(60_000);
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    // 12/12/2026 : Menu du Secrétaire en familles ; « Parents / Tuteurs » est dans la famille « Personnes ».
    await page.getByRole("button", { name: /^Personnes/ }).click();
    await page.getByRole("button", { name: "Parents / Tuteurs" }).click();
    await page.getByRole("dialog", { name: "Parents / Tuteurs" }).getByRole("button", { name: "Créer un parent" }).click();
    const drawer = page.getByRole("dialog", { name: "Créer un parent" });
    await fillName(drawer, "Bembo", "Lyly", "F");
    await expect(drawer.getByLabel("Adresse e-mail")).toHaveValue("lylybembo@erl.com");
    await drawer.getByLabel("Téléphone").fill("+243812345678");
    await shots(page, drawer, "parent-creer");
    await drawer.getByRole("button", { name: "Enregistrer" }).click();
    await expect(drawer.getByText("Adresse de connexion : lylybembo@erl.com", { exact: false })).toBeVisible({ timeout: 45_000 });
    const created = await f.auth.getUserByEmail("lylybembo@erl.com");
    const parent = (await f.db.collection("parents").where("userId", "==", created.uid).get()).docs[0];
    expect(parent.data()).toMatchObject({ fullName: "Bembo Lyly", lastName: "Bembo", firstName: "Lyly", gender: "F" });
    expect((await f.db.doc("users/" + created.uid).get()).data()).toMatchObject({ name: "Bembo Lyly", gender: "F" });

    // Même nom : un chiffre est ajouté ; une adresse tapée à la main n'est jamais remplacée.
    await fillName(drawer, "Bembo", "Lyly", "F");
    await expect(drawer.getByLabel("Adresse e-mail")).toHaveValue("lylybembo2@erl.com");
    await drawer.getByLabel("Adresse e-mail").fill("maman.lyly@erl.com");
    await drawer.locator("[data-person-name='firstName']").fill("Lylyane");
    await expect(drawer.getByLabel("Adresse e-mail")).toHaveValue("maman.lyly@erl.com");
    await page.getByRole("button", { name: "Fermer le formulaire parent" }).click();
    const confirmClose = page.getByRole("button", { name: /Quitter|Fermer sans enregistrer|Abandonner/ });
    if (await confirmClose.count()) await confirmClose.first().click();

    // Modifier : l'adresse ne change jamais seule ; changée à la main, le compte de connexion suit (défaut corrigé).
    const directory = page.getByRole("dialog", { name: "Parents / Tuteurs" });
    await directory.getByText("Bembo Lyly", { exact: false }).first().click();
    await directory.getByRole("button", { name: "Modifier le parent" }).click();
    const edit = page.getByRole("dialog", { name: "Modifier le parent" });
    await expect(edit.locator("[data-person-name='lastName']")).toHaveValue("Bembo");
    await edit.locator("[data-person-name='middleName']").fill("Wa");
    await expect(edit.getByLabel("Adresse e-mail")).toHaveValue("lylybembo@erl.com");
    await edit.getByLabel("Adresse e-mail").fill("lyly.bembo@erl.com");
    await shots(page, edit, "parent-modifier");
    await edit.getByRole("button", { name: "Enregistrer" }).click();
    await expect(edit.getByText("Fiche parent enregistrée.")).toBeVisible({ timeout: 45_000 });
    expect((await f.auth.getUser(created.uid)).email).toBe("lyly.bembo@erl.com");
    expect((await f.db.doc("users/" + created.uid).get()).data()).toMatchObject({ name: "Bembo Wa Lyly", email: "lyly.bembo@erl.com" });
    expect((await parent.ref.get()).data()).toMatchObject({ fullName: "Bembo Wa Lyly", middleName: "Wa", email: "lyly.bembo@erl.com" });
  } finally {
    await context.close();
    await f.cleanup();
  }
});

test("Administrateur : Créer un personnel en 4 cases, adresse Prénom+Nom@sigle", async ({ browser }) => {
  test.setTimeout(240_000);
  const f = fixture();
  await f.seed(["school_admin"]);
  await f.db.doc("schools/" + f.school).update({ acronym: "ERL" });
  const { page, context } = await f.session(browser, "school_admin", { "/api/manage-school": manageSchool, "/api/provision-school-account": provision });
  try {
    page.setDefaultTimeout(60_000);
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await page.getByRole("button", { name: /^Personnes/ }).click();
    await page.getByRole("button", { name: /Personnels/ }).click();
    await page.getByRole("button", { name: "Créer un personnel", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Créer un personnel" });
    await fillName(drawer, "Kabeya", "Jean", "M");
    await expect(drawer.getByLabel("E-mail")).toHaveValue("jeankabeya@erl.com");
    await shots(page, drawer, "personnel-creer");
  } finally {
    await context.close();
    await f.cleanup();
  }
});

import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import manageSchool from "../api/manage-school.js";
import provision from "../api/provision-school-account.js";
import { fixture, invoke } from "./support/emulatorRecipe";

// 9/12/2026 (accord de Pacifique) : le Super admin change le nom (un seul nom : compte et fiche du personnel) et
// donne un nouveau mot de passe ; la personne se connecte avec, puis change elle-même son mot de passe depuis son Menu.
// Aucun montant de la fiche du personnel n'est visible ; aucun mot de passe n'est écrit dans la base ni le journal.
const widths = [1440, 390, 320] as const;
async function shots(page: Page, name: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => {
      const panel = document.querySelectorAll("[data-drawer-panel]");
      const last = panel[panel.length - 1] as HTMLElement | undefined;
      if (!last) return 0;
      const box = last.getBoundingClientRect();
      const inner = [...last.querySelectorAll<HTMLElement>("*")].reduce((max, node) => Math.max(max, node.getBoundingClientRect().right), 0);
      return Math.max(box.right - window.innerWidth, inner - box.right);
    });
    expect(overflow, `rien ne déborde à ${width} px`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

test("Super admin : nom, mot de passe donné ; la personne change ensuite le sien depuis son Menu", async ({ browser }) => {
  test.setTimeout(240_000);
  const f = fixture();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    await f.seed(["super_admin", "cashier"]);
    const cashier = f.accounts.cashier;
    await f.db.doc("users/" + cashier.uid).update({ name: "Mbuyi Kabongo" });
    await f.auth.updateUser(cashier.uid, { displayName: "Mbuyi Kabongo" });
    await f.put("personnelProfiles/" + cashier.uid, { schoolId: f.school, personnelId: cashier.uid, matricule: "CAI-001", lastName: "Mbuyi", middleName: "", firstName: "Kabongo", baseSalary: 987654 });

    // Seul le Super admin peut appeler ces actions.
    expect((await invoke(manageSchool, await f.token("cashier"), { action: "update-user-account", userId: cashier.uid, name: "X", email: cashier.email })).status).toBe(403);
    expect((await invoke(manageSchool, await f.token("super_admin"), { action: "user-account", userId: f.accounts.super_admin.uid })).status).toBe(403);

    const handlers = { "/api/manage-school": manageSchool, "/api/provision-school-account": provision };
    const platform = await f.session(browser, "super_admin", handlers); contexts.push(platform.context);
    const page = platform.page;
    await page.getByRole("button", { name: /Écoles/ }).first().click();
    await page.getByText("École recette locale", { exact: true }).first().click();
    await page.getByRole("button", { name: "Administrateurs", exact: true }).click();
    await page.getByRole("button", { name: "Comptes et mots de passe", exact: true }).click();
    const row = page.locator(`[data-school-account="${cashier.uid}"]`);
    await expect(row).toContainText("Mbuyi Kabongo");
    await row.getByRole("button", { name: "Modifier", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Modifier l'utilisateur" });
    await expect(drawer.getByLabel("Prénom", { exact: true })).toHaveValue("Kabongo");
    await expect(page.locator("body")).not.toContainText("987654");
    await drawer.getByLabel("Post-nom", { exact: true }).fill("Wa");
    await drawer.getByLabel("Sexe", { exact: true }).selectOption("M");
    await drawer.getByRole("button", { name: "Générer un mot de passe" }).click();
    const given = await drawer.getByLabel("Nouveau mot de passe", { exact: true }).inputValue();
    expect(given).toMatch(/^[A-Za-z0-9]{10}$/);
    await drawer.getByRole("button", { name: "Masquer le mot de passe" }).click();
    await shots(page, "super-admin-modifier-utilisateur");
    await drawer.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(drawer.getByText("Modification enregistrée. Donnez le nouveau mot de passe à la personne.")).toBeVisible({ timeout: 45_000 });
    await expect(drawer.locator("[data-user-account-history]")).toContainText("nom, sexe, mot de passe");

    // Un seul nom : compte Firebase, `users` et fiche du personnel ; le salaire de la fiche ne bouge pas.
    expect((await f.db.doc("users/" + cashier.uid).get()).data()).toMatchObject({ name: "Mbuyi Wa Kabongo", email: cashier.email });
    expect((await f.db.doc("personnelProfiles/" + cashier.uid).get()).data()).toMatchObject({ lastName: "Mbuyi", middleName: "Wa", firstName: "Kabongo", baseSalary: 987654 });
    expect((await f.auth.getUser(cashier.uid)).displayName).toBe("Mbuyi Wa Kabongo");
    const logs = (await f.db.collection("auditLogs").where("resourceId", "==", cashier.uid).get()).docs.map((doc) => doc.data());
    expect(logs).toEqual([expect.objectContaining({ actorId: f.accounts.super_admin.uid, schoolId: f.school, schoolYearId: f.year, metadata: expect.objectContaining({ changes: "nom, sexe, mot de passe", previousName: "Mbuyi Kabongo", newName: "Mbuyi Wa Kabongo" }) })]);
    expect(JSON.stringify(logs)).not.toContain(given);

    // La personne se connecte avec le mot de passe donné, puis change le sien depuis son Menu (rien d'obligatoire).
    cashier.password = given;
    const own = await f.session(browser, "cashier", handlers); contexts.push(own.context);
    await own.page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await own.page.locator('[data-menu-family="moi"] > button').click(); // 14/12/2026 : Menu en familles.
    await own.page.getByRole("button", { name: /Changer mon mot de passe/ }).click();
    const mine = own.page.getByRole("dialog", { name: "Changer mon mot de passe" });
    const chosen = "Local-" + randomUUID().slice(0, 12);
    await mine.getByLabel("Mot de passe actuel", { exact: true }).fill(given);
    await mine.getByLabel("Nouveau mot de passe", { exact: true }).fill(chosen);
    await mine.getByLabel("Confirmer le nouveau mot de passe", { exact: true }).fill(chosen + "x");
    await expect(mine.getByRole("button", { name: "Enregistrer", exact: true })).toBeDisabled();
    await mine.getByLabel("Confirmer le nouveau mot de passe", { exact: true }).fill(chosen);
    await shots(own.page, "changer-mon-mot-de-passe");
    await mine.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(mine.getByText("Mot de passe changé. Il servira à votre prochaine connexion.")).toBeVisible({ timeout: 45_000 });
    await own.page.screenshot({ path: test.info().outputPath("changer-mon-mot-de-passe-reussi-1440.png") });

    await expect.poll(async () => (await f.db.collection("auditLogs").where("resourceId", "==", cashier.uid).get()).docs.map((doc) => doc.data().metadata?.byOwner)).toContain(true);
    const after = JSON.stringify((await f.db.collection("auditLogs").where("resourceId", "==", cashier.uid).get()).docs.map((doc) => doc.data()));
    expect(after).not.toContain(chosen);
    cashier.password = chosen;
    await f.token("cashier");
  } finally {
    for (const context of contexts) await context.close();
    await f.cleanup();
  }
});

// Petit lot 1.72.2 (13/12/2026) : on ne supprime plus une sous-classe ni une option qui ont encore des élèves.
// Écran ET serveur, même message ; un élève archivé ne bloque pas ; le retrait d'une option passe par le serveur.
// Captures 1366 et 320 des deux refus, toujours après la fin des chargements et des fondus.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import manageSchool from "../api/manage-school.js";
import { studentForPersistence } from "../src/utils/studentYearTransition.js";
import { fixture, invoke, students } from "./support/emulatorRecipe";

const WIDE = { width: 1366, height: 900 };
const NARROW = { width: 320, height: 800 };
const SUBCLASS_MESSAGE = "Cette sous-classe contient encore des élèves. Placez d'abord ses élèves dans une autre classe.";
const OPTION_MESSAGE = "Cette option est encore utilisée par des élèves. Placez d'abord ses élèves dans une autre classe.";

async function settled(page: Page) {
  await expect(page.getByTestId("loading-skeleton")).toHaveCount(0, { timeout: 30_000 });
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined))),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]));
}

test("refus de supprimer une sous-classe ou une option qui a encore des élèves", async ({ browser }) => {
  test.setTimeout(240_000);
  const f = fixture(), sessions: BrowserContext[] = [];
  // Capture du message, à 1366 puis à 320 : le message reste entier et visible.
  const shot = async (page: Page, name: string, message: string) => {
    for (const [size, label] of [[WIDE, "1366"], [NARROW, "320"]] as const) {
      await page.setViewportSize(size);
      await settled(page);
      const notice = page.getByText(message, { exact: false }).first();
      await notice.scrollIntoViewIfNeeded();
      await expect(notice).toBeVisible();
      await settled(page);
      await page.screenshot({ path: test.info().outputPath(`${name}-${label}.png`) });
    }
    await page.setViewportSize(WIDE);
  };
  try {
    await f.seed(["school_admin", "secretary"]);
    // École CTEB et Secondaire : la 7ème CTEB doit être proposée dans la fiche élève.
    await f.db.doc("schools/" + f.school).update({ schoolOptions: ["Sciences", "Commerciale et Gestion", "Coupe et Couture"], schoolType: "CTEB et Secondaire", educationLevels: ["CTEB", "Secondaire"] });
    const scope = { schoolId: f.school, schoolYearId: f.year, active: true };
    const cteb = f.tag + "-cteb7";
    await f.put("classes/" + cteb, { ...scope, id: cteb, name: "7ème CTEB", section: "CTEB" });
    for (const letter of ["A", "B"]) {
      await f.put(`classes/${cteb}-${letter}`, { ...scope, id: `${cteb}-${letter}`, name: `7ème CTEB - ${letter}`, parentClassId: cteb, subClassLabel: letter, section: "CTEB" });
    }
    const identity = (nom: string, matricule: string) => ({ schoolId: f.school, schoolYearId: f.year, nom, postnom: "Fictif", prenom: "Un", sexe: "F", birthDate: "2013-03-01", matricule });
    // Un élève actif en 7ème CTEB - A ; un élève archivé en 7ème CTEB - B (il ne bloque pas).
    await f.put(`students/${f.tag}-a`, studentForPersistence({ id: `${f.tag}-a`, ...identity("REFUSA", "E2E-1"), status: "ACTIVE", classId: cteb, className: "7ème CTEB", subClassId: `${cteb}-A`, subClassLabel: "A", section: "CTEB" }));
    await f.put(`students/${f.tag}-b`, studentForPersistence({ id: `${f.tag}-b`, ...identity("REFUSB", "E2E-2"), status: "ARCHIVED", archivedAt: "2026-07-01", classId: cteb, className: "7ème CTEB", subClassId: `${cteb}-B`, subClassLabel: "B", section: "CTEB" }));
    // Un élève actif suit « Commerciale et Gestion » ; « Coupe et Couture » n'est suivie que par un élève archivé.
    await f.put(`students/${f.tag}-c`, studentForPersistence({ id: `${f.tag}-c`, ...identity("REFUSC", "E2E-3"), status: "ACTIVE", className: "4ème Humanité", option: "Commerciale et Gestion", section: "Secondaire" }));
    await f.put(`students/${f.tag}-d`, studentForPersistence({ id: `${f.tag}-d`, ...identity("REFUSD", "E2E-4"), status: "ARCHIVED", archivedAt: "2026-07-01", className: "4ème Humanité", option: "Coupe et Couture", section: "Secondaire" }));
    const studentsBefore = (await f.db.collection("students").where("schoolId", "==", f.school).get()).docs.map((doc) => [doc.id, doc.data()]);

    // Serveur : mêmes refus, même message, rien n'est écrit.
    const adminToken = await f.token("school_admin");
    const subclassRefused = await invoke(provision, adminToken, { action: "delete-school-subclass", schoolId: f.school, schoolYearId: f.year, subclassId: `${cteb}-A`, confirmation: "SUPPRIMER CETTE SOUS-CLASSE" });
    expect(subclassRefused.status).toBe(409);
    expect(subclassRefused.payload).toMatchObject({ error: SUBCLASS_MESSAGE, code: "subclass-not-empty" });
    const optionRefused = await invoke(provision, adminToken, { action: "remove-school-option", schoolId: f.school, option: "Commerciale et Gestion", confirmation: "SUPPRIMER CETTE OPTION" });
    expect(optionRefused.status).toBe(409);
    expect(optionRefused.payload).toMatchObject({ error: OPTION_MESSAGE, code: "option-in-use" });
    expect((await f.db.doc(`classes/${cteb}-A`).get()).data()?.active).toBe(true);
    // Le serveur retire une option que seul un élève archivé suivait.
    const optionRemoved = await invoke(provision, adminToken, { action: "remove-school-option", schoolId: f.school, option: "Coupe et Couture", confirmation: "SUPPRIMER CETTE OPTION" });
    expect(optionRemoved.status).toBe(200);
    expect((await f.db.doc("schools/" + f.school).get()).data()?.schoolOptions).toEqual(["Sciences", "Commerciale et Gestion"]);

    const handlers = { "/api/provision-school-account": provision, "/api/manage-school": manageSchool };
    const admin = await f.session(browser, "school_admin", handlers); sessions.push(admin.context);
    const page = admin.page;
    await page.setViewportSize(WIDE);

    // 1. Sous-classe : fiche d'un nouvel élève → 7ème CTEB → « Supprimer sous-classe » → A.
    await students(page);
    await page.getByRole("button", { name: "Inscrire un élève", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Inscrire un élève" });
    await drawer.getByRole("combobox", { name: "Classe", exact: true }).selectOption("7ème CTEB");
    // Les sous-classes arrivent de la base un peu après l'ouverture de la fiche : on attend qu'elles soient proposées
    // (A et B) avant de cliquer, sinon la fiche répond « Cette classe n'a pas de sous-classe ».
    const subclassChoice = drawer.getByRole("combobox", { name: /^Sous-classe/ });
    await expect(subclassChoice.locator("option")).toHaveText(["Choisir une sous-classe", "A", "B"], { timeout: 30_000 });
    await drawer.getByRole("button", { name: "Supprimer sous-classe", exact: true }).click();
    await drawer.getByRole("button", { name: "Supprimer la sous-classe A", exact: true }).click();
    const subclassDialog = drawer.getByRole("dialog", { name: "Confirmer la suppression de sous-classe" });
    await subclassDialog.getByLabel("Confirmation de la suppression").fill("SUPPRIMER CETTE SOUS-CLASSE");
    await subclassDialog.getByRole("button", { name: "Supprimer définitivement", exact: true }).click();
    await expect(subclassDialog).toContainText(SUBCLASS_MESSAGE);
    await shot(page, "1-refus-sous-classe", SUBCLASS_MESSAGE);

    // 2. Option : Menu → École et organisation → Paramètres école → retirer « Commerciale et Gestion ».
    // 23/12/2026 (demande de Pacifique, retour d'un seul niveau) : la croix ferme d'abord la suppression de
    // sous-classe ouverte, puis la fiche.
    await page.getByRole("button", { name: "Fermer le formulaire élève" }).click();
    await expect(subclassDialog).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await page.getByRole("button", { name: "Fermer le formulaire élève" }).click();
    await expect(drawer).toHaveCount(0);
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    await page.getByRole("button", { name: /^École et organisation/ }).click();
    await page.getByRole("button", { name: /^Paramètres école/ }).click();
    const settings = page.getByRole("dialog", { name: "Paramètres école" });
    await settings.getByRole("button", { name: "Retirer l'option Commerciale et Gestion", exact: true }).click();
    // Fenêtre de confirmation imbriquée : ciblée par son champ de confirmation (sa recherche par nom échoue dans la fenêtre parente).
    const optionDialog = page.locator('[role="dialog"]').filter({ has: page.getByLabel("Confirmation de suppression de l’option") }).last();
    await expect(optionDialog).toContainText("Supprimer l’option Commerciale et Gestion");
    await optionDialog.getByLabel("Confirmation de suppression de l’option").fill("SUPPRIMER CETTE OPTION");
    await optionDialog.getByRole("button", { name: "Supprimer", exact: true }).click();
    await expect(optionDialog).toContainText(OPTION_MESSAGE);
    await shot(page, "2-refus-option", OPTION_MESSAGE);

    // Rien n'a bougé : élèves identiques, sous-classe toujours active, option toujours là.
    const studentsAfter = (await f.db.collection("students").where("schoolId", "==", f.school).get()).docs.map((doc) => [doc.id, doc.data()]);
    expect(studentsAfter).toEqual(studentsBefore);
    expect((await f.db.doc(`classes/${cteb}-A`).get()).data()?.active).toBe(true);
    expect((await f.db.doc("schools/" + f.school).get()).data()?.schoolOptions).toEqual(["Sciences", "Commerciale et Gestion"]);
  } catch (error) {
    // Capture de l'écran au moment de l'échec (la configuration n'en prend pas), pour trouver la vraie cause.
    for (const session of sessions) for (const opened of session.pages()) await opened.screenshot({ path: test.info().outputPath("echec.png"), fullPage: true }).catch(() => undefined);
    throw error;
  } finally {
    for (const session of sessions) await session.close();
    await f.cleanup();
  }
});

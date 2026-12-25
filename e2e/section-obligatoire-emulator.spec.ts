import { expect, test, type Locator, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import manageSchool from "../api/manage-school.js";
import availability from "../api/_lib/teacherAvailabilityHandler.js";
import { fixture, invoke } from "./support/emulatorRecipe";

// 13/12/2026 (décision de Pacifique) : au moins une section pour les rôles à sections ; 16/12 : seulement « Sections * »
// (plus de bouton « Toutes les sections » ni de texte rouge) ;
// un ancien compte sans section (Enseignant, Directeurs, Conseillers) voit seulement un message ; Caisse et Secrétariat
// sans section : accès inchangé. Données fictives, émulateur seulement.
const ALL = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
const REQUIRED = "Choisissez au moins une section.";
const NO_SECTION = "Aucune section ne vous est attribuée. Contactez l'Administrateur de l'école.";
const ACCESS_ROLES = ["teacher", "study_director", "discipline_director", "pedagogical_advisor", "orientation_advisor"] as const;
const EXTRA: Record<string, Record<string, unknown>> = { study_director: { studyFunction: "director_of_studies" } };

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 200_000 });
  await page.waitForLoadState("networkidle", { timeout: 200_000 }).catch(() => undefined);
  await context.close();
});

async function settled(page: Page) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], [aria-busy="true"], .acadea-shimmer, .animate-pulse');
  await expect(loading).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByText(/Chargement|Ouverture du/).filter({ visible: true })).toHaveCount(0, { timeout: 90_000 });
  await page.waitForTimeout(600);
}

async function shots(page: Page, scope: Locator | null, name: string) {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await settled(page);
    if (scope) await scope.screenshot({ path: test.info().outputPath(`${name}-${width}.png`) });
    else await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 320, height: 900 });
}

async function addAccount(f: ReturnType<typeof fixture>, key: string, role: string, sections: string[] | null) {
  const uid = `${f.tag}-${key}`;
  f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
  await f.auth.createUser(f.accounts[key]);
  await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
  await f.put(`users/${uid}`, { id: uid, role, schoolId: f.school, name: `Compte fictif ${key}`, email: f.accounts[key].email, status: "active", active: true,
    activeSchoolYearId: f.year, ...(EXTRA[role] ?? {}), ...(sections ? { sectionIds: sections, section: sections[0] } : {}) });
}

test("formulaire : « Sections * », bouton Créer bloqué sans section et refus du serveur", async ({ browser }) => {
  test.setTimeout(420_000);
  const f = fixture();
  await f.seed(["school_admin"]);
  await f.db.doc(`schools/${f.school}`).update({ educationLevels: ALL, schoolType: "Mixte", acronym: "ERL" });
  try {
    // Serveur : création refusée sans section pour chaque rôle à sections, sans rien créer.
    for (const role of [...ACCESS_ROLES, "cashier", "secretary"]) {
      const result = await invoke(provision as never, await f.token("school_admin"), { role, schoolId: f.school, schoolYearId: f.year, lastName: "Kabeya", firstName: "Jean", gender: "M",
        email: `sans-${role}-${f.tag}@example.invalid`, password: "LocalOnly-123456", phone: "0990000001", sectionIds: [], ...(role === "study_director" ? { studyFunction: "director_of_studies" } : {}) });
      expect(result.status, role).toBe(400);
      expect(String((result.payload as { error?: string }).error), role).toMatch(/Choisissez au moins une section\./);
    }
    const created = await f.db.collection("users").where("schoolId", "==", f.school).get();
    expect(created.docs.filter((doc) => String(doc.data().email).startsWith("sans-"))).toHaveLength(0);

    const { page, context } = await f.session(browser, "school_admin", { "/api/provision-school-account": provision, "/api/manage-school": manageSchool });
    try {
      page.setDefaultTimeout(60_000);
      await page.getByRole("button", { name: "Menu", exact: true }).last().click();
      await page.getByRole("button", { name: /^Personnes/ }).click();
      await page.getByRole("button", { name: /Personnels/ }).click();
      await page.getByRole("button", { name: "Créer un personnel", exact: true }).click();
      const drawer = page.getByRole("dialog", { name: "Créer un personnel" });
      await drawer.locator("select").filter({ has: page.locator('option[value="teacher"]') }).selectOption("teacher");
      // 16/12/2026 (Pacifique) : seulement l'astérisque, ni texte rouge ni bouton « Toutes les sections » ; la règle reste.
      await expect(drawer.getByText("Sections *", { exact: true })).toBeVisible();
      await expect(drawer.getByText(REQUIRED)).toHaveCount(0);
      await expect(drawer.getByRole("button", { name: "Toutes les sections" })).toHaveCount(0);
      await expect(drawer.getByRole("button", { name: /Créer/ }).last()).toBeDisabled();
      await shots(page, drawer, "1-formulaire-sans-section");
      await drawer.locator('button[aria-haspopup="listbox"]').first().click();
      await page.getByRole("option", { name: "Primaire" }).click();
      await expect(drawer.getByRole("button", { name: "Retirer Primaire", exact: true })).toBeVisible();
      await shots(page, drawer, "2-formulaire-une-section");
    } finally { await context.close(); }
  } finally { await f.cleanup(); }
});

test("ancien compte sans section : message ; comptes avec sections, Caisse, Secrétariat et Administrateur : accès normal", async ({ browser }) => {
  test.setTimeout(1_500_000);
  const f = fixture();
  await f.seed(["school_admin"]);
  await f.db.doc(`schools/${f.school}`).update({ educationLevels: ALL, schoolType: "Mixte" });
  const cases: [string, string, string[] | null, boolean][] = [
    ...ACCESS_ROLES.map((role) => [`${role}-sans`, role, null, true] as [string, string, string[] | null, boolean]),
    ...ACCESS_ROLES.map((role) => [`${role}-avec`, role, ["Primaire", "CTEB"], false] as [string, string, string[] | null, boolean]),
    ["cashier-sans", "cashier", null, false], ["secretary-sans", "secretary", null, false],
    ["cashier-avec", "cashier", ALL, false], ["secretary-avec", "secretary", ALL, false],
  ];
  try {
    for (const [key, role, sections] of cases) await addAccount(f, key, role, sections);
    const outcome: Record<string, boolean> = {};
    for (const [key, , , blocked] of [...cases, ["school_admin", "school_admin", null, false] as [string, string, string[] | null, boolean]]) {
      // PC lent : une seconde tentative si la page de connexion tarde.
      const { page, context } = await f.session(browser, key, {}).catch(() => f.session(browser, key, {}));
      try {
        page.setDefaultTimeout(60_000);
        await settled(page);
        const message = page.getByText(NO_SECTION);
        if (blocked) {
          await expect(message, key).toBeVisible();
          await expect(page.getByRole("heading", { name: "Aucune section" }), key).toBeVisible();
          if (key === "teacher-sans") await shots(page, null, "3-ancien-compte-sans-section");
        } else {
          await expect(message, key).toHaveCount(0);
          await expect(page.getByRole("heading", { name: /Accès refusé|Aucune section/ }), key).toHaveCount(0);
        }
        outcome[key] = blocked;
      } finally { await context.close(); }
    }
    test.info().annotations.push({ type: "résultat", description: JSON.stringify(outcome) });
  } finally { await f.cleanup(); }
});

test("Directeur des études AVEC ses sections : voit les demandes d'indisponibilité de ses enseignants (par le serveur)", async ({ browser }) => {
  test.setTimeout(300_000);
  const f = fixture();
  try {
    await f.seed(["school_admin"]);
    await addAccount(f, "directeur", "study_director", ["Secondaire"]);
    await addAccount(f, "prof", "teacher", ["Secondaire"]);
    const prof = f.accounts.prof.uid;
    await f.put(`teachers/${prof}`, { id: prof, schoolId: f.school, schoolYearId: f.year, userId: prof, fullName: "Enseignant fictif", sectionIds: ["Secondaire"], status: "active", active: true });
    await f.put(`teacherAvailabilityRequests/${f.tag}-demande`, { id: `${f.tag}-demande`, schoolId: f.school, schoolYearId: f.year, teacherId: prof, userId: prof, createdBy: prof,
      requestedDate: "2099-08-11", requestType: "FULL_DAY", reason: "Motif fictif de la recette", status: "PENDING", createdAt: "2099-01-01T00:00:00.000Z" });
    // La liste passe par le serveur (règle de la base : pas de lecture directe).
    const list = (req: { method: string; headers: { authorization: string }; body: unknown }, res: unknown) =>
      (availability as (a: unknown, b: unknown) => Promise<void>)({ ...req, query: { view: "availability-requests", schoolYearId: f.year } }, res);
    const { page, context } = await f.session(browser, "directeur", { "/api/manage-teacher-availability-request": list });
    try {
      await page.getByRole("button", { name: "Menu", exact: true }).last().click();
      await page.locator('[data-menu-family="personnes"] > button').click(); // 14/12/2026 : Menu en familles.
      await page.getByRole("button", { name: /Demandes d’indisponibilité/ }).first().click();
      const drawer = page.getByRole("dialog", { name: "Demandes d’indisponibilité" });
      await expect(drawer.getByRole("button", { name: /Compte fictif prof Chaque semaine · le mardi/ })).toBeVisible({ timeout: 45_000 }); // 25/12/2026 : une ancienne demande est « Chaque semaine ».
      await expect(drawer.getByText("Motif fictif de la recette")).toBeVisible();
      await shots(page, null, "4-directeur-avec-sections-demandes");
    } finally { await context.close(); }
  } finally { await f.cleanup(); }
});

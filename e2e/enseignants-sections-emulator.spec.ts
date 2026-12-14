import { expect, test, type Locator, type Page } from "@playwright/test";
import provision from "../api/provision-school-account.js";
import { fixture, invoke } from "./support/emulatorRecipe";

// 14/12/2026 (oui de Pacifique) : Menu > Personnels enseignants. Directeurs et Préfet ne voient, n'archivent et ne
// réactivent que les enseignants de leurs sections ; toutes les sections = toute l'école. Données fictives, émulateur seulement.
const ALL = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
const REFUSED = "Vous pouvez archiver ou réactiver un enseignant uniquement dans vos sections.";
const DIRECTORS = [
  { key: "dir1", studyFunction: "primary_director", sections: ["Primaire"], sees: ["prof-primaire", "prof-deux"], hidden: ["prof-secondaire", "prof-maternelle"] },
  { key: "dir2", studyFunction: "nursery_director", sections: ["Maternelle", "Primaire"], sees: ["prof-primaire", "prof-deux", "prof-maternelle"], hidden: ["prof-secondaire"] },
  { key: "prefet", studyFunction: "prefect_of_studies", sections: ALL, sees: ["prof-primaire", "prof-deux", "prof-maternelle", "prof-secondaire"], hidden: [] },
] as const;
const TEACHERS: Record<string, string[]> = { "prof-primaire": ["Primaire"], "prof-secondaire": ["Secondaire"], "prof-maternelle": ["Maternelle"], "prof-deux": ["Primaire", "Secondaire"] };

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

async function shots(page: Page, scope: Locator, name: string) {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await settled(page);
    await scope.screenshot({ path: test.info().outputPath(`${name}-${width}.png`) });
  }
}

async function addAccount(f: ReturnType<typeof fixture>, key: string, role: string, sections: readonly string[], extra: Record<string, unknown> = {}) {
  const uid = `${f.tag}-${key}`;
  f.accounts[key] = { uid, email: `${uid}@example.invalid`, password: `LocalOnly-${f.tag}-${key}!` };
  await f.auth.createUser(f.accounts[key]);
  await f.auth.setCustomUserClaims(uid, { role, schoolId: f.school });
  await f.put(`users/${uid}`, { id: uid, role, schoolId: f.school, name: `Compte fictif ${key}`, email: f.accounts[key].email, phone: "0990000001", status: "active", active: true,
    activeSchoolYearId: f.year, sectionIds: [...sections], ...(sections.length ? { section: sections[0] } : {}), ...extra });
}

test("Personnels enseignants : liste, archiver et réactiver limités aux sections des Directeurs et du Préfet", async ({ browser }) => {
  test.setTimeout(900_000);
  const f = fixture();
  try {
    await f.seed(["school_admin"]);
    await f.db.doc(`schools/${f.school}`).update({ educationLevels: ALL, schoolType: "Mixte" });
    for (const director of DIRECTORS) await addAccount(f, director.key, "study_director", director.sections, { studyFunction: director.studyFunction });
    for (const [key, sections] of Object.entries(TEACHERS)) await addAccount(f, key, "teacher", sections);
    // 14/12/2026 (oui de Pacifique, « Oui, ferme-le ») : un compte de Direction sans section n'agit sur aucun enseignant.
    await addAccount(f, "dirsans", "study_director", [], { studyFunction: "director_of_studies" });
    const status = async (key: string) => (await f.db.doc(`users/${f.accounts[key].uid}`).get()).data()?.status;
    const act = async (who: string, action: "archive-personnel" | "reactivate-personnel", target: string) =>
      invoke(provision as never, await f.token(who), { action, schoolId: f.school, personnelId: f.accounts[target].uid });

    // Serveur : archiver refusé hors section (rien ne change), accepté dans la section.
    const outside = await act("dir1", "archive-personnel", "prof-secondaire");
    expect(outside.status).toBe(403);
    expect(String((outside.payload as { error?: string }).error)).toContain(REFUSED);
    expect(await status("prof-secondaire")).toBe("active");
    const twoSections = await act("dir1", "archive-personnel", "prof-deux");
    expect(twoSections.status, "enseignant aussi dans une autre section").toBe(403);
    expect((await act("dir1", "archive-personnel", "prof-primaire")).status).toBe(200);
    expect(await status("prof-primaire")).toBe("inactive");
    expect((await act("dir2", "reactivate-personnel", "prof-primaire")).status).toBe(200);
    expect(await status("prof-primaire")).toBe("active");
    // Préfet de toutes les sections : toute l'école ; réactiver hors section refusé au Directeur limité.
    expect((await act("prefet", "archive-personnel", "prof-secondaire")).status).toBe(200);
    expect((await act("dir2", "reactivate-personnel", "prof-secondaire")).status).toBe(403);
    expect(await status("prof-secondaire")).toBe("inactive");
    expect((await act("prefet", "reactivate-personnel", "prof-secondaire")).status).toBe(200);
    expect(await status("prof-secondaire")).toBe("active");

    for (const action of ["archive-personnel", "reactivate-personnel"] as const) {
      const noSection = await act("dirsans", action, "prof-primaire");
      expect(noSection.status, `sans section : ${action}`).toBe(403);
      expect(String((noSection.payload as { error?: string }).error)).toContain("Aucune section ne vous est attribuée");
    }
    expect(await status("prof-primaire")).toBe("active");

    // Écran : chaque compte ne voit que les enseignants de ses sections.
    for (const director of DIRECTORS) {
      const { page, context } = await f.session(browser, director.key, { "/api/provision-school-account": provision }).catch(() => f.session(browser, director.key, { "/api/provision-school-account": provision }));
      try {
        page.setDefaultTimeout(60_000);
        await page.getByRole("button", { name: "Menu", exact: true }).last().click();
        await page.locator('[data-menu-family="personnes"] > button').click();
        await page.getByRole("button", { name: /Personnels enseignants/ }).first().click();
        const drawer = page.getByRole("dialog", { name: "Personnels enseignants" });
        await settled(page);
        for (const key of director.sees) await expect(drawer.getByRole("button", { name: `Compte fictif ${key}`, exact: true }), `${director.key} voit ${key}`).toBeVisible();
        for (const key of director.hidden) await expect(drawer.getByText(`Compte fictif ${key}`), `${director.key} ne voit pas ${key}`).toHaveCount(0);
        await expect(drawer.getByText(f.accounts["prof-secondaire"].email)).toHaveCount(director.hidden.includes("prof-secondaire" as never) ? 0 : 1);
        await shots(page, drawer, `${director.key}-${director.sections.length === 4 ? "toute-ecole" : `${director.sections.length}-section${director.sections.length > 1 ? "s" : ""}`}`);
      } finally { await context.close(); }
    }
  } finally { await f.cleanup(); }
});

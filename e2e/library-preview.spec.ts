import { expect, test } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { APPROVED_STAGING_PREVIEW_ORIGINS, assertSafeE2EEnvironment } from "./support/environment";

const previewOrigin = assertSafeE2EEnvironment(process.env).baseUrl;
const expectedSha = process.env.ACADEA_E2E_EXPECTED_SHA;
if (!APPROVED_STAGING_PREVIEW_ORIGINS.some((origin) => origin === previewOrigin)) {
  throw new Error("Ce scénario exige un Preview Staging explicitement approuvé.");
}

async function protectedContext(browser: Browser): Promise<BrowserContext> {
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  expect(bypass, "Secret de bypass Staging requis").toBeTruthy();
  const context = await browser.newContext();
  // Only the exact Preview origin receives the secret, never Firebase or an external resource.
  await context.route(`${previewOrigin}/**`, (route) => route.continue({
    headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass! },
  }));
  const preflight = await context.newPage();
  try {
    const versionResponse = await preflight.goto(`${previewOrigin}/version.json`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    expect(versionResponse?.status()).toBe(200);
    expect((await versionResponse?.json() as { version: string }).version).toBe(expectedSha);
    const loginResponse = await preflight.goto(`${previewOrigin}/login`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    expect(loginResponse?.status()).toBe(200);
    const assetPath = await preflight.locator('script[type="module"][src]').first().getAttribute("src");
    expect(assetPath).toMatch(/^\/assets\/[^?#]+\.js$/);
    const firebaseConfig = await preflight.evaluate(async (path) => {
      const response = await fetch(path!);
      const source = await response.text();
      return {
        status: response.status,
        staging: /projectId[=:]\s*["']acadea-staging["']/.test(source),
        production: /projectId[=:]\s*["']acadea-production["']/.test(source),
      };
    }, assetPath);
    expect(firebaseConfig).toEqual({ status: 200, staging: true, production: false });
  } finally {
    await preflight.close();
  }
  return context;
}

async function login(page: Page, prefix: string, expectedPath: RegExp) {
  const email = process.env[`E2E_${prefix}_EMAIL`];
  const password = process.env[`E2E_${prefix}_PASSWORD`];
  expect(email, `Compte E2E ${prefix} requis`).toBeTruthy();
  expect(password, `Mot de passe E2E ${prefix} requis`).toBeTruthy();
  await page.goto(`${previewOrigin}/login`, { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder("email@ecole.com").fill(email!);
  await page.getByPlaceholder("Votre mot de passe").fill(password!);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(expectedPath, { timeout: 60_000 });
}

test("Preview Bibliothèque : accès protégé, SHA et page de connexion", async ({ browser }) => {
  const context = await protectedContext(browser);
  const page = await context.newPage();
  const response = await page.goto(`${previewOrigin}/version.json`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  expect(response?.status()).toBe(200);
  expect((await response?.json() as { version: string }).version).toBe(expectedSha);
  const login = await page.goto(`${previewOrigin}/login`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  expect(login?.status()).toBe(200);
  await expect(page.getByPlaceholder("email@ecole.com")).toBeVisible();
  await context.close();
});

for (const role of [
  { name: "Directeur des études", prefix: "STUDY_DIRECTOR", path: /\/studies/, count: 9 },
  { name: "Enseignant", prefix: "TEACHER", path: /\/teacher/, count: 9 },
  { name: "Parent", prefix: "PARENT", path: /\/dashboard/, count: 7 },
] as const) {
  test(`Bibliothèque ${role.name} : catalogue, filtres, liens et responsive`, async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await protectedContext(browser);
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const httpErrors: number[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.name));
    page.on("response", (response) => {
      if ([401, 403].includes(response.status()) || response.status() >= 500) httpErrors.push(response.status());
    });
    await login(page, role.prefix, role.path);
    if (role.prefix === "TEACHER") {
      await expect(page.getByRole("heading", { name: "Dashboard Enseignant" })).toBeVisible({ timeout: 30_000 });
    }
    await page.getByRole("button", { name: "Menu", exact: true }).last().click();
    const libraryButton = page.getByRole("button", { name: /Bibliothèque/ });
    if (role.prefix === "TEACHER") {
      const missingProfile = page.getByRole("alert").filter({ hasText: /Aucun profil pédagogique/ });
      await expect(libraryButton.or(missingProfile).first()).toBeVisible({ timeout: 30_000 });
      expect(await missingProfile.count(), "Le compte Enseignant E2E n'a pas de profil pédagogique associé.").toBe(0);
    }
    await libraryButton.click();
    const drawer = page.getByRole("dialog", { name: "Bibliothèque" });
    await expect(drawer).toBeVisible();
    await expect(drawer.locator("article")).toHaveCount(role.count);
    await expect(drawer.getByRole("status")).toHaveText(`${role.count} ressources`);
    for (const link of await drawer.getByRole("link", { name: /Visiter le site/ }).all()) {
      expect(await link.getAttribute("href")).toMatch(/^https:\/\//);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noopener noreferrer/);
    }
    const [externalPage] = await Promise.all([
      page.waitForEvent("popup"),
      drawer.getByRole("link", { name: /Visiter le site/ }).first().click(),
    ]);
    expect(externalPage.url()).toMatch(/^https:\/\//);
    await externalPage.close();
    const search = drawer.getByRole("searchbox", { name: "Rechercher une ressource" });
    await search.fill("Khan Academy");
    await expect(drawer.locator("article")).toHaveCount(1);
    await search.fill("aucune-ressource-e2e");
    await expect(drawer.getByText("Aucune ressource ne correspond à vos critères.")).toBeVisible();
    await search.fill("");
    await drawer.getByText("Filtres", { exact: true }).click();
    await drawer.getByLabel("Langue").selectOption("Anglais");
    await expect(drawer.locator("article")).toHaveCount(1);
    await drawer.getByRole("button", { name: "Effacer la recherche et les filtres" }).click();
    await expect(drawer.locator("article")).toHaveCount(role.count);
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 850 });
      const bounds = await drawer.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
      expect(await drawer.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    }
    await drawer.getByRole("button", { name: "Fermer la bibliothèque" }).click();
    await expect(drawer).toBeHidden();
    await libraryButton.click();
    await expect(drawer.locator("article")).toHaveCount(role.count);
    await drawer.getByRole("button", { name: "Fermer la bibliothèque" }).click();
    expect(pageErrors).toHaveLength(0);
    expect(httpErrors).toHaveLength(0);
    await context.close();
  });
}

test("Bibliothèque : rôle Administrateur non concerné", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await protectedContext(browser);
  const page = await context.newPage();
  await login(page, "SCHOOL_ADMIN", /\/dashboard/);
  await page.getByRole("button", { name: "Menu", exact: true }).last().click();
  await expect(page.getByRole("button", { name: /Bibliothèque/ })).toHaveCount(0);
  await context.close();
});

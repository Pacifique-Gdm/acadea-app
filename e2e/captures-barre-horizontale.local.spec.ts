import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./support/emulatorRecipe";

// 18/12/2026 (petit lot de Pacifique) : à l'horizontale, la barre du haut (boutons et filtres) tient sur UNE ligne ;
// un matricule ne se coupe jamais. Captures 640×360, 800×360, 915×412, 1024×768 (horizontale), 320×720 (verticale,
// inchangée) et 1366×768 (ordinateur, inchangé), pour l'Administrateur, le Caissier, le Préfet et la Coordination.
// Émulateur local seulement, données fictives. Images dans captures/barre-horizontale/<ACADEA_CAPTURES_ETAPE>/
// (jamais enregistrées dans Git). Mesures : nombre de lignes de chaque barre et textes coupés, dans mesures.json.
const OUT = `captures/barre-horizontale/${process.env.ACADEA_CAPTURES_ETAPE || "apres"}`;
const SIZES = [[640, 360], [800, 360], [915, 412], [1024, 768], [320, 720], [1366, 768]] as const;
const now = "2026-12-18T07:00:00.000Z";
const mesures: Record<string, unknown> = {};

/** Barres du haut visibles : nombre de lignes, éléments coupés sans « … », débordement de la page. */
function measure(page: Page) {
  return page.evaluate(() => {
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
    const bars = new Set<Element>();
    document.querySelectorAll("[data-page-line], [data-barre-haut], [data-drawer-toolbar] > *").forEach((el) => bars.add(el));
    document.querySelectorAll(".pdf-export-button").forEach((el) => { if (el.parentElement && el.parentElement.children.length >= 3) bars.add(el.parentElement); });
    const out = [...bars].filter(visible).map((bar) => {
      const kids = [...bar.children].filter(visible);
      const tops = [...new Set(kids.map((kid) => Math.round(kid.getBoundingClientRect().top / 6)))];
      const coupes = kids.filter((kid) => (kid instanceof HTMLButtonElement) && kid.scrollWidth > kid.clientWidth + 1).map((kid) => kid.textContent?.trim());
      return { barre: (bar.getAttribute("data-page-line") ?? bar.className.toString().slice(0, 50)) || "barre", elements: kids.length, lignes: tops.length, coupes };
    });
    const matricules = [...document.querySelectorAll("[data-matricule]")].filter(visible).filter((el) => el.getClientRects().length > 1).map((el) => el.textContent);
    return { barres: out, matriculesCoupes: matricules, debordement: document.documentElement.scrollWidth - window.innerWidth };
  });
}

async function shoot(page: Page, name: string) {
  const loading = page.locator('[data-testid="acadea-splash"], [data-testid="loading-skeleton"], [data-testid="block-skeleton"], .acadea-shimmer, .animate-pulse');
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await expect(loading.first()).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${name}-${width}x${height}.png` });
    mesures[`${name}-${width}x${height}`] = await measure(page);
  }
  await page.setViewportSize({ width: 915, height: 412 });
}

async function nav(page: Page, label: string) {
  const button = page.getByRole("navigation").getByRole("button", { name: label, exact: true }).first();
  if (!(await button.count())) return false;
  await button.click();
  await page.waitForTimeout(1500);
  return true;
}

async function openTool(page: Page, family: RegExp, key: string) {
  await nav(page, "Menu");
  const familyButton = page.getByRole("button", { name: family }).first();
  if (await familyButton.count() && await familyButton.getAttribute("aria-expanded") === "false") await familyButton.click();
  const tool = page.locator(`[data-menu-tool="${key}"]`).first();
  if (!(await tool.count())) return false;
  await tool.click();
  await page.waitForTimeout(2000);
  return true;
}

async function closeDrawer(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: process.env.ACADEA_E2E_BASE_URL || "http://127.0.0.1:4173", serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 280_000 });
  await page.waitForLoadState("networkidle", { timeout: 280_000 }).catch(() => undefined);
  await context.close();
});

test("barre du haut sur une ligne à l'horizontale, matricule jamais coupé (captures)", async ({ browser }) => {
  test.setTimeout(1_800_000);
  await mkdir(OUT, { recursive: true });
  const f = fixture();
  await f.seed(["school_admin", "cashier", "coordination_admin"]);
  try {
    const base = { schoolId: f.school, schoolYearId: f.year };
    const classId = `c-${f.tag}`;
    await f.put(`classes/${classId}`, { ...base, id: classId, name: "1ère Humanité Scientifique", section: "Secondaire", option: "Sciences", active: true, createdAt: now });
    const names = [["Kalombo", "Mukendi", "Grâce", "F"], ["Ilunga", "Mbayo", "Patrick", "M"], ["Tshala", "Ngoie", "Albertine", "F"], ["Mwamba", "Kabongo", "Jean-Pierre", "M"]];
    for (const [index, [nom, postnom, prenom, sexe]] of names.entries()) {
      const id = `e-${index}-${f.tag}`;
      await f.put(`students/${id}`, { ...base, id, matricule: `ACD-27-016${index + 2}`, nom, postnom, prenom, sexe, className: "1ère Humanité Scientifique", classId, section: "Secondaire", option: "Sciences", status: "ACTIVE", birthDate: "2010-01-01", address: "", phone: "", createdAt: now });
    }
    // Préfet des études (Direction).
    const prefet = `${f.tag}-prefet`;
    f.accounts.prefet = { uid: prefet, email: `${prefet}@example.invalid`, password: `LocalOnly-${f.tag}-prefet!` };
    await f.auth.createUser(f.accounts.prefet);
    await f.auth.setCustomUserClaims(prefet, { role: "study_director", schoolId: f.school });
    await f.put(`users/${prefet}`, { id: prefet, role: "study_director", studyFunction: "prefect_of_studies", name: "Ilunga Mbayo Patrick", schoolId: f.school, email: f.accounts.prefet.email, status: "active", active: true, activeSchoolYearId: f.year, sectionIds: ["Secondaire"], section: "Secondaire" });
    // Coordination.
    const coordinationId = `${f.tag}-coord`;
    await f.put(`coordinations/${coordinationId}`, { id: coordinationId, name: "Coordination fictive", status: "active" });
    await f.put(`coordinationSchools/${coordinationId}__${f.school}`, { coordinationId, schoolId: f.school, active: true });
    await f.auth.setCustomUserClaims(`${f.tag}-coordination_admin`, { role: "coordination_admin", schoolId: f.school, coordinationId });
    await f.db.doc(`users/${f.tag}-coordination_admin`).update({ coordinationId });

    for (const [key, prefix] of [["school_admin", "admin"], ["cashier", "caissier"], ["prefet", "prefet"], ["coordination_admin", "coordination"]] as const) {
      const { page, context } = await f.session(browser, key, {});
      try {
        await page.setViewportSize({ width: 915, height: 412 });
        await page.waitForTimeout(3000);
        await page.screenshot({ path: `${OUT}/${prefix}-depart.png` });
        if (await nav(page, "Élèves")) await shoot(page, `${prefix}-eleves`);
        if (await nav(page, "Contrôle")) {
          await shoot(page, `${prefix}-controle`);
          const history = page.getByRole("button", { name: "Historique", exact: true }).first();
          if (key !== "coordination_admin" && await history.count()) {
            await history.click();
            await page.waitForTimeout(1500);
            await shoot(page, `${prefix}-paiements`);
            const kind = page.getByLabel("Type d'historique");
            if (await kind.count()) {
              await kind.selectOption("expenses");
              await page.waitForTimeout(1200);
              await shoot(page, `${prefix}-depenses`);
              await kind.selectOption("payroll");
              await page.waitForTimeout(1200);
              await shoot(page, `${prefix}-salaires`);
            }
            await closeDrawer(page);
          } else if (await history.count()) {
            await history.click();
            await page.waitForTimeout(1500);
            await shoot(page, `${prefix}-controle-historique`);
            await page.getByRole("button", { name: /Retour|Fermer/ }).first().click().catch(() => undefined);
          }
        }
        if (key === "school_admin") {
          if (await openTool(page, /Personnes/, "personnel")) { await shoot(page, `${prefix}-personnel`); await closeDrawer(page); }
          if (await openTool(page, /Argent/, "feeAllocation")) { await shoot(page, `${prefix}-repartition`); await closeDrawer(page); }
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await writeFile(`${OUT}/mesures.json`, JSON.stringify(mesures, null, 1));
    await f.cleanup();
  }
});

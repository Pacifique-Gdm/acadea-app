import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { parentNotice, teacherNotice } from "../api/_lib/timetableChangeNotices.js";

// F1 (Pacifique, 26/12/2026) : modifier un horaire déjà publié, à 320, 390 et sur ordinateur. Écrans réels, données fictives ;
// les messages viennent du VRAI code du serveur.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = process.env.ACADEA_CAPTURES_DIR || "captures/horaire-publie";
// Une étape bloquée échoue vite, sans attendre la fin du délai général.
test.use({ actionTimeout: 15_000 });
const TAILLES = [[320, 720], [390, 844], [1440, 900]] as const;

/** Les vrais fichiers sont gardés ; seuls le jeton de connexion et les réponses du serveur sont remplacés. */
async function connect(page: Page) {
  const patch = (file: string, change: (body: string) => string) => page.route((url) => url.pathname.endsWith(file), async (route) => { const response = await route.fetch(); await route.fulfill({ response, body: change(await response.text()) }); });
  const token = (body: string) => body.replace(/await getCurrentFirebaseIdToken\(\)/g, '"essai"');
  for (const file of ["/src/modules/studies/hourBlocksClient.ts", "/src/services/provisioning.ts", "/src/services/staffLabels.ts", "/src/modules/studies/timetableChangeClient.ts"]) await patch(file, token);
  await patch("/src/modules/leave/useSchoolLeave.ts", (body) => body.replace(/!canUseFirestoreData\(\)/g, "false"));
  const sent: Record<string, unknown>[] = [];
  await page.route(/\/api\/[a-z-]+(\?.*)?$/, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    if (body.action === "school-leave") return route.fulfill({ json: { today: "2027-01-06", canEdit: false, pauses: [], leaves: [{ id: "l1", personId: "u-ntu", personName: "Samuel NTUMBA", kind: "leave", from: "2027-01-12", to: "2027-01-12" }] } });
    if (body.action === "hour-blocks-list") return route.fulfill({ json: { blocks: [] } });
    if (body.action === "staff-labels") return route.fulfill({ json: { labels: { d: { name: "Marie Kasongo", functionLabel: "Directrice des études" } } } });
    if (String(body.action).startsWith("timetable-change")) { sent.push(body); return route.fulfill({ json: { ok: true, changeId: "ch", version: 5, notices: { teachers: 1, parents: 23 } } }); }
    return route.fulfill({ json: {} });
  });
  return sent;
}
async function shot(page: Page, name: string) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  const seen = await page.evaluate(() => {
    const top = [...document.querySelectorAll<HTMLElement>("[role=dialog]")].at(-1) ?? document.body;
    const outside = [...top.querySelectorAll<HTMLElement>("*")].filter((el) => el.offsetParent && !el.closest("[data-button-bar], table") && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.outerHTML.slice(0, 120));
    return { page: document.documentElement.scrollWidth - innerWidth, outside, text: document.body.innerText };
  });
  expect(seen.page, name).toBeLessThanOrEqual(0);
  expect(seen.outside, name).toEqual([]);
  expect(seen.text, `${name} : aucun code technique`).not.toMatch(/undefined|\bnull\b|NaN|PUBLISHED|VALID\b|scheduled|study_director|\d{4}-\d{2}-\d{2}|monday/);
}
/** Correction demandée par Pacifique : l'onglet de l'étape en cours se voit toujours en entier. */
async function etapeVisible(page: Page, name: string) {
  const box = await page.evaluate(() => { const tab = document.querySelector<HTMLElement>("[data-drawer-panel] [data-button-bar] .horaire-choisi")!, bar = tab.closest("[data-button-bar]")!.getBoundingClientRect(), own = tab.getBoundingClientRect(); return { left: own.left - bar.left, right: bar.right - own.right }; });
  expect(box.left, `${name} : onglet coupé à gauche`).toBeGreaterThanOrEqual(-1);
  expect(box.right, `${name} : onglet coupé à droite`).toBeGreaterThanOrEqual(-1);
}
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true });

for (const [width, height] of TAILLES) for (const theme of ["clair", "sombre"] as const) for (const compte of theme === "clair" ? ["etudes", "prefet"] : ["etudes"]) {
  const nom = (step: string) => `horaire-${compte}-${theme}-${width}-${step}`;
  const open = (page: Page, etat: string) => page.goto(`/e2e/fixtures/horaire-publie-changement.html?ecran=horaire&compte=${compte}&etat=${etat}&theme=${theme}`);

  test(`modifier l'horaire publié, ${compte}, ${theme}, ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
    const sent = await connect(page);
    await open(page, "libre");
    await page.getByRole("tab", { name: "En préparation" }).click({ timeout: 45_000 });
    await expect(button(page, "Modifier l’horaire en cours")).toBeEnabled({ timeout: 45_000 });
    await shot(page, nom("0-page"));
    await button(page, "Modifier l’horaire en cours").click();
    // Réponse 1 : le lundi suivant est déjà écrit.
    await expect(page.getByText(/Le nouvel horaire commence le lundi 11\/01\/2027/)).toBeVisible();
    await shot(page, nom("1-changer"));
    await button(page, /^Déplacer Mathématiques, lundi/i).first().click();
    await expect(page.getByRole("heading", { name: "Places avec un conflit" })).toBeVisible();
    await shot(page, nom("1b-deplacer"));
    await page.locator("[role=dialog]").last().getByRole("button", { name: /lundi.*08.h.20/i }).click();
    await button(page, "Déplacer ici").click();
    await page.getByRole("heading", { name: "Vos changements (1)" }).scrollIntoViewIfNeeded();
    await shot(page, nom("1c-change"));
    await button(page, "Voir les conflits").click();
    await expect(page.getByText(/1 conflit à régler avant de publier/)).toBeVisible();
    await shot(page, nom("2-conflits")); await etapeVisible(page, nom("2"));
    await page.getByRole("heading", { name: /À savoir/ }).scrollIntoViewIfNeeded();
    // Réponse 3 : le congé d'un seul jour est dit, sans bloquer.
    await expect(page.getByText(/Samuel NTUMBA est en congé/)).toBeVisible();
    // Réponse 2 : avec un cours à replacer, « Continuer » et « Publier » attendent.
    await button(page, "À replacer").click();
    await button(page, "Continuer").click();
    await expect(page.getByText(/1 heure de cours n’a pas encore de place/)).toBeVisible();
    await expect(button(page, "Continuer")).toBeDisabled();
    await shot(page, nom("3-replacer")); await etapeVisible(page, nom("3"));
    await button(page, "4. Résumé").click();
    await expect(button(page, "Publier").last()).toBeDisabled();
    await button(page, /^3\. À replacer/).click();
    // « Tout placer » rend d'abord la place d'avant : ici on choisit la deuxième proposition, pour changer vraiment.
    await expect(button(page, "Tout placer")).toBeEnabled();
    await page.locator("[role=dialog] article").first().getByRole("button", { name: /^(Lundi|Mardi|Mercredi|Jeudi|Vendredi)/i }).nth(1).click();
    await expect(page.getByText("Tous les cours ont une place.")).toBeVisible();
    await button(page, "Continuer").click();
    await expect(page.getByText("Aucun conflit. Tous les cours ont une place.")).toBeVisible();
    await expect(page.getByText(/1 enseignant.*Jean KABEYA/)).toBeVisible();
    await shot(page, nom("4-resume")); await etapeVisible(page, nom("4"));
    await page.locator("[role=dialog] article").last().scrollIntoViewIfNeeded();
    await shot(page, nom("4b-resume-bas"));
    await page.locator("[role=dialog]").last().getByRole("button", { name: "Publier", exact: true }).click();
    await expect(page.getByText(/Changement publié.*1 enseignant et 23 parents ont reçu un message/)).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ action: "timetable-change-publish", effectiveFrom: "2027-01-11", baseIds: ["v4-c", "v4-s"] });
  });

  test(`changement prévu, ${compte}, ${theme}, ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
    const sent = await connect(page);
    await open(page, "prevu");
    await expect(page.getByText(/Nouvel horaire à partir du lundi 11\/01\/2027/)).toBeVisible({ timeout: 45_000 });
    await shot(page, nom("5-prevu-page"));
    await button(page, "Annuler ce changement").click();
    await expect(page.getByText(/1 enseignant et 23 parents ont reçu le message/)).toBeVisible();
    await expect(page.getByText(/1 cours change/)).toBeVisible();
    await shot(page, nom("6-prevu"));
    await button(page, "Annuler le changement").click();
    await shot(page, nom("7-annuler"));
    await page.getByRole("dialog", { name: /Annuler ce changement/ }).getByRole("button", { name: "Annuler le changement", exact: true }).click();
    await expect(page.getByText(/Changement annulé\. L’horaire publié reste en place/)).toBeVisible();
    expect(sent).toMatchObject([{ action: "timetable-change-cancel", changeId: "ch" }]);
  });
}

const moment = (startTime: string, endTime: string) => ({ day: "monday", startTime, endTime });
const change = { classId: "c7", subjectId: "math", teacherBefore: "kab", teacherAfter: "kab", before: moment("07:30", "08:20"), after: moment("11:10", "12:00") };
const subjects = new Map([["math", { name: "Mathématiques" }]]), classes = new Map([["c7", { id: "c7", name: "7ème CTEB" }]]);
const messages = {
  enseignant: teacherNotice({ changes: [change], teacherIds: ["kab"], effectiveFrom: "2027-01-11", subjects, classes } as never),
  parent: parentNotice({ children: [{ name: "Grâce ILUNGA", className: "7ème CTEB", changes: [change] }], effectiveFrom: "2027-01-11", subjects } as never),
};
for (const [width, height] of TAILLES) for (const theme of ["clair", "sombre"] as const) for (const compte of ["enseignant", "parent"] as const) test(`message, ${compte}, ${theme}, ${width}`, async ({ page }) => {
  test.setTimeout(120_000);
  await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
  const { title, body, blocks, closing, signature } = messages[compte] as unknown as Record<string, unknown>;
  const base = { schoolId: "s", schoolYearId: "y", recipientUserId: compte, type: "timetable_change", createdAt: "2027-01-06T09:00:00.000Z", read: false };
  const rows = [{ ...base, id: "n1", event: "timetable_changed", title, body, timetableChange: { blocks, closing, signature } }, { ...base, id: "n2", event: "timetable_change_cancelled", createdAt: "2027-01-05T09:00:00.000Z", read: true, title: "Changement d’horaire annulé", body: "Le changement d’horaire prévu le 11/01/2027 est annulé. L’horaire actuel reste le même." }];
  await page.addInitScript((items) => { (window as unknown as { __messages: unknown }).__messages = items; }, rows);
  await page.goto(`/e2e/fixtures/horaire-publie-changement.html?ecran=message&compte=${compte}&theme=${theme}`);
  await expect(page.getByText(String(title), { exact: true })).toBeVisible({ timeout: 45_000 });
  // Réponse 4 : le parent ne lit jamais le nom d'un enseignant.
  if (compte === "parent") { expect(await page.locator("body").innerText()).not.toMatch(/KABEYA/); await expect(button(page, "Ouvrir mon horaire")).toHaveCount(0); }
  else await expect(button(page, "Ouvrir mon horaire").first()).toBeVisible();
  await shot(page, `message-${compte}-${theme}-${width}`);
});

// Pacifique, 31/12/2026 : plus de 5 cours changés = message court ; dans Acadéa, ce qui change se lit tout de suite.
const nombreux = (count: number) => Array.from({ length: count }, (_, index) => ({ ...change, before: { day: ["monday", "tuesday", "wednesday", "thursday", "friday"][index % 5], startTime: index < 5 ? "07:30" : "08:20", endTime: index < 5 ? "08:20" : "09:10" }, after: { day: ["monday", "tuesday", "wednesday", "thursday", "friday"][index % 5], startTime: index < 5 ? "11:10" : "12:00", endTime: index < 5 ? "12:00" : "12:50" } }));
for (const [width, height] of TAILLES) for (const compte of ["enseignant", "parent"] as const) test(`message de 5, 6 et 9 cours, ${compte}, ${width}`, async ({ page }) => {
  test.setTimeout(180_000);
  await mkdir(OUT, { recursive: true }); await page.setViewportSize({ width, height });
  for (const count of [5, 6, 9]) {
    const common = { effectiveFrom: "2027-01-11", subjects };
    const notice = (compte === "enseignant" ? teacherNotice({ ...common, changes: nombreux(count), teacherIds: ["kab"], classes } as never) : parentNotice({ ...common, children: [{ name: "Grâce ILUNGA", className: "7ème CTEB", changes: nombreux(count) }] } as never)) as unknown as Record<string, unknown>;
    expect(notice.body === "Un nouvel horaire commence le lundi 11/01/2027. Ouvrez Acadéa pour le voir.").toBe(count > 5);
    const rows = [{ schoolId: "s", schoolYearId: "y", recipientUserId: compte, type: "timetable_change", createdAt: "2027-01-06T09:00:00.000Z", read: false, id: "n1", event: "timetable_changed", title: notice.title, body: notice.body, timetableChange: { blocks: notice.blocks, closing: notice.closing, signature: notice.signature } }];
    await page.addInitScript((items) => { (window as unknown as { __messages: unknown }).__messages = items; }, rows);
    await page.goto(`/e2e/fixtures/horaire-publie-changement.html?ecran=message&compte=${compte}&nombre=${count}`);
    await expect(page.getByText("Avant :")).toHaveCount(5, { timeout: 45_000 });
    await shot(page, `message-${count}-cours-${compte}-${width}`);
    const autres = page.getByRole("button", { name: /^Voir l/ });
    await expect(autres).toHaveCount(count > 5 ? 1 : 0);
    if (count > 5) { await autres.click(); await expect(page.getByText("Avant :")).toHaveCount(count); await shot(page, `message-${count}-cours-${compte}-${width}-tout`); }
    if (compte === "parent") expect(await page.locator("body").innerText()).not.toMatch(/KABEYA/);
  }
});

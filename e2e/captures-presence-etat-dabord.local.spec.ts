import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// 25/12/2026 (Pacifique, 23 h 31) : la présence par terminal est vérifiée D'ABORD ; jamais de recherche, de boutons ni de cartes
// grises avant le message « pas encore active ». Écrans réels, réponse du serveur fictive et RETARDÉE.
// ACADEA_CAPTURES_ETAPE=avant : photographie seulement l'ancien code, sans vérification.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const AVANT = process.env.ACADEA_CAPTURES_ETAPE === "avant";
const OUT = join(process.env.ACADEA_CAPTURES_DIR || "captures", "presence-etat-dabord");
const MESSAGE = "La présence par terminal n'est pas encore active dans votre école. Elle s'activera automatiquement dès que votre terminal enverra son premier passage.";
const people = Array.from({ length: 128 }, (_, index) => ({ personType: "teacher", personId: `p${index}`, name: `Enseignant Fictif ${index + 1}`, role: "teacher", gender: "M", terminalNumber: `PER${String(index + 1).padStart(6, "0")}` }));
const states = people.map((person) => ({ personId: person.personId, state: "not_arrived", time: null, passageId: null, lateAfter: null, hours: { start: "07:30", end: "17:00" } }));
type Reponse = "non-connectee" | "connectee" | "panne";
const SIZES = [[320, 720], [390, 844], [1440, 900]] as const;

async function open(page: Page, ecran: "personnel" | "eleves", reponse: Reponse, width: number, height: number, delai: number) {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date("2026-12-24T09:00:00Z"));
  const connection = reponse === "connectee" ? { connected: true, since: "2026-12-22" } : { connected: false, since: null };
  const overview = { scope: "teachers", numbers: [], teachers: [], people, passages: [], pending: [], terminals: [], timeZone: "Africa/Kinshasa", connection, presence: reponse === "connectee" ? { states, terminal: null } : undefined };
  await page.unrouteAll();
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/export (async )?function requestBiometricOverview\b/, "$1function requestBiometricOverviewServeur")
      .replace(/export (async )?function requestBiometricConnection\b/, "$1function requestBiometricConnectionServeur");
    const answer = (value: unknown) => `async () => { await new Promise((done) => setTimeout(done, ${delai})); ${reponse === "panne" ? 'throw new TypeError("Failed to fetch");' : `return ${JSON.stringify(value)};`} }`;
    await route.fulfill({ response, body: `${body}\nexport const requestBiometricConnection = ${answer(connection)}; export const requestBiometricOverview = ${answer(overview)};` });
  });
  // Tout ce qui paraît, même un instant, est noté.
  await page.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { vus: Set<string> }).vus = seen;
    const look = () => {
      if (document.querySelector('input[placeholder^="Rechercher un membre"]')) seen.add("recherche");
      if ([...document.querySelectorAll("button")].some((item) => item.textContent?.includes("Présence manuelle"))) seen.add("bouton Présence manuelle");
      if (document.querySelector('select[aria-label="Fonction"]')) seen.add("liste des fonctions");
      if (document.querySelector('[data-testid*="skeleton"]')) seen.add("cartes grises");
      if (document.body?.innerText.includes("pas encore active")) seen.add("message");
    };
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.goto(`/e2e/fixtures/presence-sans-terminal.html?ecran=${ecran}&theme=clair${ecran === "personnel" ? "&tiroir=1" : ""}`);
}
const seen = (page: Page) => page.evaluate(() => [...(window as unknown as { vus: Set<string> }).vus]);
// Le serveur GitHub n'a qu'une police très large ; celle-ci a la largeur des polices de téléphone (Roboto, Arial).
const FONT = "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }";
const shot = async (page: Page, name: string) => { await page.addStyleTag({ content: FONT }); await page.waitForTimeout(250); await page.screenshot({ path: join(OUT, `${AVANT ? "avant" : "apres"}-${name}.png`) }); };

for (const [width, height] of SIZES) {
  test(`personnel, école non active, ${width}`, async ({ page }) => {
    await open(page, "personnel", "non-connectee", width, height, 2500);
    if (AVANT) await page.getByRole("dialog").waitFor({ timeout: 60_000 });
    else await expect(page.getByText("Vérification de la présence par terminal…")).toBeVisible({ timeout: 60_000 });
    await shot(page, `personnel-non-active-${width}-1-ouverture`);
    await expect(page.getByText(/pas encore active/)).toBeVisible({ timeout: 10_000 });
    await shot(page, `personnel-non-active-${width}-2-reponse`);
    if (AVANT) return;
    await expect(page.getByText(MESSAGE)).toBeVisible();
    await expect(page.getByText(MESSAGE), "message justifié par la règle commune").toHaveCSS("text-align", "justify");
    expect(await seen(page), "rien d'autre n'a paru").toEqual(["message"]);
    // Deuxième ouverture : l'état gardé s'affiche tout de suite, sans attendre le serveur.
    await open(page, "personnel", "non-connectee", width, height, 5000);
    await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 4000 });
    expect(await seen(page)).toEqual(["message"]);
    // Panne : l'état n'a pas pu être lu ; jamais « pas encore active ».
    await open(page, "personnel", "panne", width, height, 300);
    await expect(page.getByText(/L'état de la présence par terminal n'a pas pu être lu/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/pas encore active/)).toHaveCount(0);
    await shot(page, `personnel-panne-${width}`);
  });
  test(`personnel, école active, ${width}`, async ({ page }) => {
    await open(page, "personnel", "connectee", width, height, 200);
    await expect(page.locator("[data-sheet-totals]")).toBeVisible({ timeout: 60_000 });
    await shot(page, `personnel-active-${width}`);
    if (AVANT) return;
    const measure = await page.evaluate(() => {
      const select = document.querySelector<HTMLSelectElement>('select[aria-label="Fonction"]')!, style = getComputedStyle(select), pen = document.createElement("canvas").getContext("2d")!;
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const button = [...document.querySelectorAll("button")].find((item) => item.textContent?.includes("Présence manuelle"))!, date = document.querySelector('input[aria-label="Jour"]')!;
      const box = (element: Element) => element.getBoundingClientRect(), panel = box(document.querySelector("[data-drawer-body]")!);
      return { room: select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 16 - pen.measureText(select.selectedOptions[0].text).width, text: select.selectedOptions[0].text,
        right: Math.max(box(select).right, box(button).right, box(date).right) - panel.right, cut: button.scrollWidth - button.clientWidth, row: Math.abs(box(button).top - box(date).top), half: Math.abs(box(button).width - box(date).width),
        disabled: (button as HTMLButtonElement).disabled, opacity: getComputedStyle(button).opacity, page: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(measure.text).toBe("Toutes les fonctions (128)");
    expect(measure.room, "le mot entier et le nombre tiennent").toBeGreaterThanOrEqual(0);
    expect(measure).toMatchObject({ disabled: false, opacity: "1" });
    for (const value of [measure.right, measure.cut, measure.page]) expect(value).toBeLessThanOrEqual(1);
    if (width === 390) { expect(measure.row).toBeLessThanOrEqual(1); expect(measure.half).toBeLessThanOrEqual(2); }
  });
  test(`élèves, école non active, ${width}`, async ({ page }) => {
    await open(page, "eleves", "non-connectee", width, height, 2500);
    await page.waitForSelector("[data-attendance-class]", { timeout: 60_000 });
    await shot(page, `eleves-non-active-${width}-1-ouverture`);
    await expect(page.getByText(/pas encore active/)).toBeVisible({ timeout: 10_000 });
    await shot(page, `eleves-non-active-${width}-2-reponse`);
    if (AVANT) return;
    await expect(page.getByText(MESSAGE)).toBeVisible();
    await expect(page.getByText(MESSAGE), "message justifié par la règle commune").toHaveCSS("text-align", "justify");
    // La présence manuelle des élèves reste permise sans terminal.
    await expect(page.getByLabel("Choisir une classe")).toBeEnabled();
    await open(page, "eleves", "non-connectee", width, height, 5000);
    await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 4000 });
    await open(page, "eleves", "panne", width, height, 300);
    await expect(page.getByText(/n'a pas pu être vérifiée/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/pas encore active/)).toHaveCount(0);
  });
}

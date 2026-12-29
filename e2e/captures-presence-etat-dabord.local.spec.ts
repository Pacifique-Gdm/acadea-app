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
type Ecran = "personnel" | "eleves" | "empreintes-personnel" | "empreintes-eleves";
type Reponse = "non-connectee" | "connectee" | "panne";
const SIZES = [[320, 720], [390, 844], [1440, 900]] as const;

async function open(page: Page, ecran: Ecran, reponse: Reponse, width: number, height: number, delai: number, suite = "") {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date("2026-12-24T09:00:00Z"));
  const connection = reponse === "connectee" ? { connected: true, since: "2026-12-22" } : { connected: false, since: null };
  const shownPeople = ecran === "empreintes-eleves" ? people.map((person) => ({ ...person, personType: "student", role: "student", name: person.name.replace("Enseignant", "Élève"), className: "1ère année primaire", terminalNumber: person.terminalNumber.replace("PER", "ACD27") })) : people;
  const overview = { scope: ecran === "empreintes-eleves" ? "students" : "teachers", numbers: [], teachers: [], people: shownPeople, passages: [], pending: [], terminals: [], timeZone: "Africa/Kinshasa", connection, presence: reponse === "connectee" ? { states, terminal: null } : undefined };
  await page.unrouteAll();
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch({ maxRetries: 3 });
    const body = (await response.text())
      .replace(/export (async )?function requestBiometricOverview\b/, "$1function requestBiometricOverviewServeur")
      .replace(/export (async )?function requestBiometricConnection\b/, "$1function requestBiometricConnectionServeur");
    // Un autre jour que le 24/12 répond en 3 secondes : tous absents le 23, panne le 22.
    const answer = (value: unknown) => `async (demande) => { const jour = demande?.withStates ? demande.date : "2026-12-24"; await new Promise((done) => setTimeout(done, jour === "2026-12-24" ? ${delai} : 3000));
      if (jour === "2026-12-22") throw new TypeError("Failed to fetch");
      if (jour === "2026-12-23") { const autre = ${JSON.stringify(value)}; autre.presence.states.forEach((etat) => { etat.state = "absent"; }); return autre; } ${reponse === "panne" ? 'throw new TypeError("Failed to fetch");' : `return ${JSON.stringify(value)};`} }`;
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
  await page.goto(`/e2e/fixtures/presence-sans-terminal.html?ecran=${ecran}&theme=clair${ecran === "personnel" ? "&tiroir=1" : ""}${suite}`);
}
const seen = (page: Page) => page.evaluate(() => [...(window as unknown as { vus: Set<string> }).vus]);
// Le serveur GitHub n'a qu'une police très large ; celle-ci a la largeur des polices de téléphone (Roboto, Arial).
const FONT = "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }";
const shot = async (page: Page, name: string) => { await page.addStyleTag({ content: FONT }); await page.waitForTimeout(250); await page.screenshot({ path: join(OUT, `${AVANT ? "avant" : "apres"}-${name}.png`) }); };

for (const [width, height] of SIZES) {
  test(`personnel, école non active, ${width}`, async ({ page }) => {
    await open(page, "personnel", "non-connectee", width, height, 2500);
    if (AVANT) await page.getByRole("dialog").waitFor({ timeout: 60_000 });
    else await expect(page.getByText("Vérification du terminal…")).toBeVisible({ timeout: 60_000 });
    await shot(page, `personnel-non-active-${width}-1-ouverture`);
    await expect(page.getByText(/pas encore active/)).toBeVisible({ timeout: 10_000 });
    await shot(page, `personnel-non-active-${width}-2-reponse`);
    if (AVANT) return;
    await expect(page.getByText(MESSAGE)).toBeVisible();
    await expect(page.getByText(MESSAGE), "message à gauche (exception de Pacifique, 29/12/2026)").not.toHaveCSS("text-align", "justify");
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
    await expect(page.getByText(MESSAGE), "message à gauche (exception de Pacifique, 29/12/2026)").not.toHaveCSS("text-align", "justify");
    // La présence manuelle des élèves reste permise sans terminal.
    await expect(page.getByLabel("Choisir une classe")).toBeEnabled();
    await open(page, "eleves", "non-connectee", width, height, 5000);
    await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 4000 });
    await open(page, "eleves", "panne", width, height, 300);
    await expect(page.getByText(/n'a pas pu être vérifiée/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/pas encore active/)).toHaveCount(0);
  });
  // 26/12/2026 (Pacifique) : même vérification dans « Empreintes et Cartes » (Administrateur et Secrétaire ; Directeur de discipline).
  for (const ecran of ["empreintes-personnel", "empreintes-eleves"] as const) test(`${ecran}, l'état d'abord, ${width}`, async ({ page }) => {
    const waiting = page.getByText("Vérification du terminal…");
    await open(page, ecran, "non-connectee", width, height, 2500);
    if (AVANT) await page.getByRole("dialog").waitFor({ timeout: 60_000 });
    else { await expect(waiting).toBeVisible({ timeout: 60_000 }); expect(await seen(page), "rien avant de savoir").toEqual([]); }
    await shot(page, `${ecran}-non-active-${width}-1-ouverture`);
    await expect(page.locator("[data-presence-tabs]")).toBeVisible({ timeout: 10_000 });
    await shot(page, `${ecran}-non-active-${width}-2-reponse`);
    if (AVANT) return;
    await expect(page.getByText(MESSAGE)).toBeVisible();
    await expect(page.getByText(MESSAGE), "message à gauche (exception de Pacifique, 29/12/2026)").not.toHaveCSS("text-align", "justify");
    expect(await seen(page), "jamais de cartes grises").not.toContain("cartes grises");
    const list = await page.evaluate(() => {
      const select = document.querySelector<HTMLSelectElement>('[data-tab-panel="numbers"] select')!, style = getComputedStyle(select), pen = document.createElement("canvas").getContext("2d")!;
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const arrow = style.appearance === "none" ? 0 : 16;
      return { room: select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - arrow - pen.measureText(select.selectedOptions[0].text).width,
        scroll: (() => { const bar = select.closest("[data-button-bar]"); return bar ? bar.scrollWidth - bar.clientWidth : 0; })(),
        right: select.getBoundingClientRect().right - document.querySelector("[data-drawer-body]")!.getBoundingClientRect().right, page: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(list.room, "« Toutes les fonctions (…) » ou « Toutes mes classes (…) » en entier").toBeGreaterThanOrEqual(-0.5);
    expect(list.scroll, "la liste ne défile pas et ne s'efface pas au bord").toBeLessThanOrEqual(1);
    expect(list.right).toBeLessThanOrEqual(1);
    expect(list.page).toBeLessThanOrEqual(0);
    // Deuxième ouverture, serveur lent : le message tout de suite, toujours sans cartes grises.
    await open(page, ecran, "non-connectee", width, height, 5000);
    await expect(page.getByText(MESSAGE)).toBeVisible({ timeout: 4000 });
    await shot(page, `${ecran}-non-active-${width}-3-deuxieme-ouverture`);
    expect(await seen(page)).not.toContain("cartes grises");
    await open(page, ecran, "panne", width, height, 300);
    await expect(page.getByText(/n'ont pas pu être chargés/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/pas encore active/)).toHaveCount(0);
    await open(page, ecran, "connectee", width, height, 300);
    await expect(page.locator("[data-presence-tabs]")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/pas encore active/)).toHaveCount(0);
    await shot(page, `${ecran}-active-${width}`);
  });
  test(`élèves, présence manuelle, connexion lente, ${width}`, async ({ page }) => {
    await open(page, "eleves", "non-connectee", width, height, 200, "&semaine=lente");
    await page.getByLabel("Choisir une classe").selectOption({ index: 1 });
    await expect(page.getByText("Chargement des présences du jour…")).toBeVisible();
    await shot(page, `eleves-manuelle-${width}-1-lecture`);
    if (AVANT) return;
    await expect(page.locator("[data-presence-manuelle-eleve]"), "les élèves restent affichés").toHaveCount(4);
    const heights = () => page.evaluate(() => [...document.querySelectorAll("[data-presence-manuelle-champs] select")].map((field) => Math.round(field.getBoundingClientRect().height)));
    const during = await heights();
    await expect(page.getByText("Chargement des présences du jour…")).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator("[data-presence-manuelle-eleve]")).toHaveCount(4);
    await shot(page, `eleves-manuelle-${width}-2-lue`);
    expect(during, "les champs ne changent pas de taille").toEqual(await heights());
  });
  // 26/12/2026 (Pacifique) : jamais les états d'un jour sous la date d'un autre ; les noms restent.
  test(`personnel, changement de jour, ${width}`, async ({ page }) => {
    await open(page, "personnel", "connectee", width, height, 200);
    const sheet = page.locator("[data-staff-attendance-sheet]"), day = page.getByLabel("Jour", { exact: true });
    const states = (text: string) => sheet.getByText(text, { exact: true }).filter({ visible: true });
    await expect(states("Pas encore arrivé")).toHaveCount(128, { timeout: 60_000 });
    await day.fill("2026-12-23");
    await expect(states("Chargement…")).toHaveCount(128);
    await expect(states("Pas encore arrivé")).toHaveCount(0);
    await expect(states("Enseignant Fictif 1")).toHaveCount(1);
    await expect(page.locator("[data-pdf-du-jour]")).toBeDisabled();
    await expect(page.locator("[data-sheet-totals]")).toContainText("…");
    await shot(page, `personnel-jour-${width}-1-lecture`);
    await expect(states("Absent")).toHaveCount(128, { timeout: 10_000 });
    await expect(states("Chargement…")).toHaveCount(0);
    await shot(page, `personnel-jour-${width}-2-lu`);
    // Panne : ni les états de l'autre jour, ni une attente sans fin.
    await day.fill("2026-12-22");
    await expect(page.getByText(/La fiche de présence n'a pas pu être chargée/)).toBeVisible({ timeout: 25_000 });
    for (const text of ["Absent", "Pas encore arrivé", "Chargement…"]) await expect(states(text)).toHaveCount(0);
    await expect(states("Enseignant Fictif 1")).toHaveCount(1);
    await shot(page, `personnel-jour-${width}-3-panne`);
    // Retour rapide au 24 : la réponse tardive du 23 est laissée de côté.
    await day.fill("2026-12-23");
    await day.fill("2026-12-24");
    await expect(states("Pas encore arrivé")).toHaveCount(128, { timeout: 2500 });
    await page.waitForTimeout(3500);
    await expect(states("Pas encore arrivé")).toHaveCount(128);
    await expect(states("Absent")).toHaveCount(0);
    // Présence manuelle : même attente, « Enregistrer » bloqué tant que le jour n'est pas lu.
    await page.getByRole("button", { name: "Présence manuelle" }).click();
    await page.getByLabel("Jour concerné").fill("2026-12-23");
    await expect(page.locator("[data-staff-manual]").getByText("Chargement…")).toBeVisible();
    await expect(page.locator("[data-staff-manual]").getByText(/Déjà marqué/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
    await expect(page.locator("[data-staff-manual]").getByText(/Déjà marqué : Absent/)).toHaveCount(128, { timeout: 10_000 });
  });
}

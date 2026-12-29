import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// 29/12/2026 (Pacifique) : « l'écran doit LIRE d'abord et n'afficher RIEN d'alarmant avant la fin de la lecture », et passages du
// plus récent au plus ancien. Écrans réels, réponses du serveur fictives : lecture en cours, échec court, vrai échec, lecture bonne.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = join(process.env.ACADEA_CAPTURES_DIR || "captures", "bandeau-terminal-et-passages");
const SIZES = [[320, 720], [1440, 900]] as const;
const READING = "Vérification du terminal…";
type Mode = "lente" | "court" | "panne" | "bonne";

const person = (index: number, student: boolean) => ({ personType: student ? "student" : "teacher", personId: `p${index}`, name: `${student ? "Élève" : "Enseignant"} Fictif ${index}`, role: student ? "student" : "teacher", gender: "M", className: student ? "1ère année primaire" : undefined, terminalNumber: `${student ? "ACD27" : "PER"}${String(index).padStart(6, "0")}` });
const passage = (index: number, student: boolean, time: string) => ({ id: `pa${index}`, personNumber: person(index, student).terminalNumber, personType: person(index, student).personType, personId: `p${index}`, localDate: "2026-12-29", localTime: time.slice(0, 5), occurredAt: new Date(Date.parse(`2026-12-29T${time}Z`) - 3_600_000).toISOString(), verification: index % 2 ? "card" : "fingerprint", outcome: "present", flags: [], lateAfter: null, terminalId: "t1", terminalTime: null, clockDriftSeconds: 0, correctedLocalTime: null, resolution: null, countedLater: null, deletedTerminalSerial: null });
// Ordre d'arrivée du serveur : p3 et p4 à la même seconde, p4 arrivé après.
const deskPassages = (student: boolean) => [passage(1, student, "07:02:41"), passage(2, student, "07:10:05"), passage(3, student, "07:10:25"), passage(4, student, "07:10:25"), passage(5, student, "07:31:09")];
const DESK_ORDER = ["07:31:09 5", "07:10:25 4", "07:10:25 3", "07:10:05 2", "07:02:41 1"];
const platformRow = (school: "A" | "B", number: string, localTime: string, occurredAt: string, result = "received") => ({ schoolId: `ecole-${school.toLowerCase()}`, schoolName: `École Fictive ${school}`, number, localDate: "2026-12-29", localTime, occurredAt, verification: "card", result });
// Réponse déjà triée par le serveur (essai provision-school-account.platform-passages) : heure réelle, écoles mélangées.
const platformRows = [platformRow("B", "PER000009", "08:45", "2026-12-29T06:45:12.000Z"), platformRow("A", "CS1A0002", "07:40", "2026-12-29T06:40:58.000Z"), platformRow("A", "999", "07:40", "2026-12-29T06:40:07.000Z", "unknown_number"), platformRow("B", "PER000003", "08:39", "2026-12-29T06:39:59.000Z"), platformRow("A", "CS1A0001", "07:10", "2026-12-29T06:10:03.000Z", "to_check")];

const answers = (student: boolean) => {
  const connection = { connected: true, since: "2026-12-22" }, people = [1, 2, 3, 4, 5].map((index) => person(index, student));
  const states = people.map(({ personId }) => ({ personId, state: "present", time: "07:10", passageId: null, lateAfter: null, hours: { start: "07:30", end: "17:00" } }));
  return {
    requestBiometricConnection: { connected: false, since: null },
    requestBiometricOverview: { scope: student ? "students" : "teachers", numbers: [], teachers: [], people, passages: deskPassages(student), pending: [], terminals: [], timeZone: "Africa/Kinshasa", connection, presence: { states, terminal: null } },
    requestPlatformPassages: { date: "2026-12-29", schoolId: null, limit: 500, truncated: false, readAt: "2026-12-29T09:00:00.000Z", outOfServicePassages: 0, passages: platformRows },
    requestPlatformTerminals: { checkedAt: "2026-12-29T09:00:00.000Z", rows: [{ schoolId: "ecole-a", schoolName: "École Fictive A", terminalId: "t1", terminalName: "Entrée", deviceId: "pc", deviceName: "PC", lastReceivedAt: "2026-12-29T08:50:00.000Z", passagesToday: 3, clockOffsetSeconds: 4, timeZone: "Africa/Kinshasa", lastKeyRefusedAt: null, syncVersion: "1.4.2", status: "green", reasons: [] }] },
  };
};

async function open(page: Page, ecran: string, mode: Mode, width: number, height: number) {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.clock.setFixedTime(new Date("2026-12-29T09:00:00Z"));
  await page.unrouteAll();
  await page.route((url) => url.pathname.endsWith("/src/services/provisioning.ts"), async (route) => {
    const response = await route.fetch({ maxRetries: 3 });
    let body = await response.text();
    const fakes = Object.entries(answers(ecran.includes("eleves"))).map(([name, value]) => {
      body = body.replace(new RegExp(`export (async )?function ${name}\\b`), `$1function ${name}Serveur`);
      return `export const ${name} = async () => { window.lectures = (window.lectures ?? 0) + 1; const tour = window.lectures;
        await new Promise((done) => setTimeout(done, ${mode === "lente" ? 600_000 : 400}));
        if (${mode === "panne"} || (${mode === "court"} && tour === 1)) throw new TypeError("Failed to fetch"); return ${JSON.stringify(value)}; };`;
    });
    await route.fulfill({ response, body: `${body}\n${fakes.join("\n")}` });
  });
  // Tout message d'erreur qui paraît, même un instant, est noté avec le nombre de lectures déjà faites.
  await page.addInitScript(() => {
    localStorage.clear(); // jamais l'état gardé par l'ouverture d'avant : l'écran doit vraiment lire
    const seen: number[] = [];
    Object.assign(window, { alertes: seen });
    new MutationObserver(() => { if (document.querySelector('[data-tone="error"], [role="alert"]')) seen.push((window as unknown as { lectures?: number }).lectures ?? 0); }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`/e2e/fixtures/presence-sans-terminal.html?ecran=${ecran}&theme=clair${ecran === "personnel" ? "&tiroir=1" : ""}`);
}
const alerts = (page: Page) => page.evaluate(() => (window as unknown as { alertes: number[] }).alertes);
const FONT = "*, ::before, ::after { font-family: 'Liberation Sans', Arial, sans-serif !important; }";
const shot = async (page: Page, name: string) => { await page.addStyleTag({ content: FONT }); await page.waitForTimeout(250); await page.screenshot({ path: join(OUT, `${name}.png`) }); };
/** Texte à gauche, aucun mot coupé par un tiret. */
async function left(page: Page, text: string | RegExp) {
  const style = await page.getByText(text).first().evaluate((element) => { const value = getComputedStyle(element); return { align: value.textAlign, hyphens: value.hyphens }; });
  expect(["left", "start"], String(text)).toContain(style.align);
  expect(style.hyphens, String(text)).not.toBe("auto");
}

const SCREENS = [
  { ecran: "eleves", reading: READING, failure: /La connexion du terminal n'a pas pu être vérifiée/, good: /pas encore active/, banner: true },
  { ecran: "personnel", reading: READING, failure: /L'état de la présence par terminal n'a pas pu être lu/, good: /Liste du jour/, banner: true },
  { ecran: "empreintes-eleves", reading: READING, failure: /Les passages du terminal n'ont pas pu être chargés/, good: /Numéros/, banner: true },
  { ecran: "empreintes-personnel", reading: READING, failure: /Les passages du terminal n'ont pas pu être chargés/, good: /Numéros/, banner: true },
  { ecran: "passages-super-admin", reading: "Chargement des passages…", failure: /Les passages des terminaux n'ont pas pu être chargés/, good: /5 passages/, banner: false },
  { ecran: "terminaux-super-admin", reading: "Chargement des terminaux…", failure: /Les terminaux n'ont pas pu être chargés/, good: /1 en vert/, banner: false },
] as const;

for (const [width, height] of SIZES) for (const { ecran, reading, failure, good, banner } of SCREENS) {
  test(`${ecran}, lire d'abord, ${width}`, async ({ page, context }) => {
    test.setTimeout(180_000);
    await open(page, ecran, "lente", width, height);
    await expect(page.getByText(reading).first()).toBeAttached({ timeout: 60_000 });
    if (ecran === "eleves") await page.getByText(reading).scrollIntoViewIfNeeded();
    await shot(page, `${ecran}-${width}-1-lecture`);
    expect(await alerts(page), "rien d'alarmant pendant la lecture").toEqual([]);
    if (reading === READING) await left(page, READING);

    await open(page, ecran, "court", width, height);
    await expect(page.getByText(good).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    expect(await alerts(page), "un échec court n'affiche rien").toEqual([]);

    await open(page, ecran, "bonne", width, height);
    await expect(page.getByText(good).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    expect(await alerts(page)).toEqual([]);
    if (ecran === "eleves") { await left(page, good); await left(page, /Source enregistrée : manuel/); await page.getByText(good).scrollIntoViewIfNeeded(); }
    await shot(page, `${ecran}-${width}-2-lecture-bonne`);

    // Vrai échec, appareil connecté : dit après les nouvelles tentatives, sans jamais parler d'Internet.
    await open(page, ecran, "panne", width, height);
    await expect(page.getByText(failure)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/Impossible de joindre Acadéa depuis cet appareil/)).toBeVisible();
    await expect(page.getByText(/Pas d'Internet/)).toHaveCount(0);
    expect(Math.min(...await alerts(page)), "au moins une nouvelle tentative avant l'alerte").toBeGreaterThanOrEqual(2);
    if (banner) await left(page, failure);
    await page.getByText(failure).scrollIntoViewIfNeeded();
    await shot(page, `${ecran}-${width}-3-vrai-echec-avec-internet`);

    // Vrai échec, appareil sans Internet.
    await open(page, ecran, "panne", width, height);
    await expect(page.getByText(reading).first()).toBeAttached({ timeout: 60_000 });
    await context.setOffline(true);
    await expect(page.getByText(/Pas d'Internet/)).toBeVisible({ timeout: 60_000 });
    expect(await page.getByText("Wi-Fi", { exact: true }).evaluate((element) => element.getClientRects().length), "« Wi-Fi » sur une seule ligne").toBe(1);
    await page.getByText(/Pas d'Internet/).scrollIntoViewIfNeeded();
    await shot(page, `${ecran}-${width}-4-vrai-echec-sans-internet`);
    await context.setOffline(false);
  });
}

for (const [width, height] of SIZES) {
  test(`passages, Super admin, deux écoles mélangées, ${width}`, async ({ page }) => {
    await open(page, "passages-super-admin", "bonne", width, height);
    const list = page.locator(width < 900 ? "[data-platform-passages-list] > div" : "[data-platform-passages-table] tbody tr");
    await expect(list).toHaveCount(5, { timeout: 60_000 });
    await expect(page.locator("[data-platform-passages-school]")).toHaveValue("");
    const texts = await list.allInnerTexts();
    ["08:45:12", "07:40:58", "07:40:07", "08:39:59", "07:10:03"].forEach((time, index) => expect(texts[index]).toContain(time));
    ["B", "A", "A", "B", "A"].forEach((school, index) => expect(texts[index]).toContain(`École Fictive ${school}`));
    await expect(page.locator("[data-platform-passages-zones]")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await list.last().scrollIntoViewIfNeeded();
    await shot(page, `passages-super-admin-${width}-liste-triee`);
  });
  for (const ecran of ["empreintes-eleves", "empreintes-personnel"] as const) test(`passages, ${ecran}, ${width}`, async ({ page }) => {
    await open(page, ecran, "bonne", width, height);
    await page.locator('[data-tab="passages"]').click({ timeout: 60_000 });
    const list = page.locator(width < 900 ? "[data-passages-list] > div" : "[data-passages-table] tbody tr");
    await expect(list).toHaveCount(5);
    const texts = await list.allInnerTexts();
    DESK_ORDER.forEach((line, index) => { const [time, number] = line.split(" "); expect(texts[index]).toContain(time); expect(texts[index]).toContain(`Fictif ${number}`); });
    await shot(page, `${ecran}-${width}-liste-triee`);
  });
}
